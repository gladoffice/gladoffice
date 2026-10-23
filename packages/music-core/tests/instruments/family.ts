// SPDX-License-Identifier: Apache-2.0
/**
 * Objective checks every instrument family runs (docs/spec/music.md, Synthesizer), since
 * nobody listens while the tests run: determinism, tuning over the range, level, DC,
 * clicks, decay or sustain, and render time per second of note.
 */
import { describe, expect, it } from 'vitest'
import { defaultParams, type InstrumentPreset } from '../../src'
import { renderVoice } from '../../src/synth/instruments'
import { mtof, type Params, type Voice } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'

const SR = 44_100

export function render(
  preset: string,
  midi: number,
  hold = 1,
  vel = 1,
  overrides: Params = {},
  seed = 1,
): Float64Array {
  const p = { ...defaultParams(preset as InstrumentPreset), ...overrides }
  return renderVoice(preset as InstrumentPreset, p, [midi], hold, vel, SR, mulberry32(seed))
}

const slice = (x: Float64Array, from: number, to: number) =>
  x.subarray(Math.round(from * SR), Math.min(x.length, Math.round(to * SR)))

export const peak = (x: Float64Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
export const rms = (x: Float64Array) =>
  x.length ? Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length) : 0
export const rmsAt = (x: Float64Array, from: number, to: number) => rms(slice(x, from, to))

/**
 * The fundamental of `x` near `expected` Hz by the normalized square difference function
 * (McLeod): the first key maximum within 0.9 of the highest, refined by a parabola.
 */
export function pitchOf(x: Float64Array, expected: number): number {
  const period = SR / expected
  const maxLag = Math.ceil(period * 2.5)
  const w = Math.min(x.length - maxLag - 1, Math.max(4096, Math.ceil(period * 12)))
  const nsdf = new Float64Array(maxLag + 2)
  for (let tau = 1; tau <= maxLag + 1; tau++) {
    let r = 0
    let m = 0
    for (let i = 0; i < w; i++) {
      const a = x[i]!
      const b = x[i + tau]!
      r += a * b
      m += a * a + b * b
    }
    nsdf[tau] = m > 0 ? (2 * r) / m : 0
  }
  const maxima: number[] = []
  let tau = 1
  while (tau <= maxLag && nsdf[tau]! > 0) tau++
  let best = -1
  for (; tau <= maxLag; tau++) {
    if (nsdf[tau]! > 0 && nsdf[tau]! >= nsdf[tau - 1]! && nsdf[tau]! >= nsdf[tau + 1]!) {
      if (best < 0 || nsdf[tau]! > nsdf[best]!) best = tau
    }
    if (best > 0 && (nsdf[tau]! <= 0 || tau === maxLag)) {
      maxima.push(best)
      best = -1
    }
  }
  if (!maxima.length) return 0
  const top = Math.max(...maxima.map((t) => nsdf[t]!))
  const t = maxima.find((m) => nsdf[m]! >= 0.9 * top)!
  const a = nsdf[t - 1]!
  const b = nsdf[t]!
  const c = nsdf[t + 1]!
  const shift = a - 2 * b + c === 0 ? 0 : (0.5 * (a - c)) / (a - 2 * b + c)
  return SR / (t + shift)
}

export const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref)

export interface FamilyOptions {
  /** ms of CPU per second of rendered note (best of three runs) */
  budget: number
  /** presets that keep sounding while held; the others decay */
  sustained?: string[]
  /** parameter overrides for the tuning check only (vibrato off, for example) */
  pitchParams?: Record<string, Params>
  /** pitches to check instead of the range's low, middle and high notes */
  pitchNotes?: Record<string, number[]>
}

/** The objective tests of one family. */
export function checkFamily(family: string, voices: Record<string, Voice>, options: FamilyOptions) {
  describe(`${family} instruments`, () => {
    it(`${family} family is not empty`, () => {
      expect(Object.keys(voices).length).toBeGreaterThan(0)
    })
    for (const [name, voice] of Object.entries(voices)) {
      const [low, high] = voice.range
      const mid = voice.drum ? 60 : Math.round((low + high) / 2)
      const sustained = options.sustained?.includes(name) ?? false

      it(`${name} has defaults inside its parameter ranges`, () => {
        for (const [param, spec] of Object.entries(voice.params)) {
          expect(spec.min, param).toBeLessThan(spec.max)
          expect(spec.default, param).toBeGreaterThanOrEqual(spec.min)
          expect(spec.default, param).toBeLessThanOrEqual(spec.max)
          expect(spec.step, param).toBeGreaterThan(0)
        }
        expect(low).toBeLessThanOrEqual(high)
      })

      it(`${name} renders deterministically`, () => {
        const a = render(name, mid)
        const b = render(name, mid)
        expect(a.length).toBe(b.length)
        expect(a.every((v, i) => v === b[i])).toBe(true)
        expect(a.every(Number.isFinite)).toBe(true)
      })

      if (!voice.drum)
        it(`${name} is in tune within 10 cents over its range`, () => {
          const notes = options.pitchNotes?.[name] ?? [low, Math.round((low + mid) / 2), mid, high]
          const from = sustained ? 0.3 : 0.06
          for (const m of notes) {
            const x = render(name, m, 1.5, 1, options.pitchParams?.[name])
            const f = pitchOf(x.subarray(Math.round(from * SR)), mtof(m))
            expect(Math.abs(cents(f, mtof(m))), `MIDI ${m}: ${f.toFixed(2)} Hz`).toBeLessThan(10)
          }
        })

      it(`${name} has a common level at velocity 1`, () => {
        const x = render(name, mid)
        expect(peak(x)).toBeGreaterThan(0.2)
        expect(peak(x)).toBeLessThanOrEqual(1)
        const level = voice.drum ? rmsAt(x, 0, 0.2) : rmsAt(x, 0, 0.5)
        expect(level).toBeGreaterThan(voice.drum ? 0.02 : 0.04)
        expect(level).toBeLessThan(0.5)
      })

      it(`${name} has no DC offset`, () => {
        for (const m of voice.drum ? [mid] : [low, mid, high]) {
          const x = render(name, m)
          const mean = x.reduce((s, v) => s + v, 0) / x.length
          expect(Math.abs(mean), `MIDI ${m}`).toBeLessThan(0.01)
        }
      })

      it(`${name} starts and ends without a click`, () => {
        for (const m of voice.drum ? [mid] : [low, mid, high]) {
          const x = render(name, m, 0.5)
          expect(Math.abs(x[0]!), `MIDI ${m} start`).toBeLessThan(0.02)
          const tail = x.subarray(Math.max(0, x.length - Math.round(0.002 * SR)))
          expect(peak(tail), `MIDI ${m} end`).toBeLessThan(0.002)
        }
      })

      if (voice.drum)
        it(`${name} dies away`, () => {
          const x = render(name, mid)
          expect(x.length / SR).toBeLessThan(10)
          expect(rms(x.subarray(Math.round(x.length * 0.9)))).toBeLessThan(0.2 * rmsAt(x, 0, 0.05))
        })
      else if (sustained)
        it(`${name} sustains while held`, () => {
          const x = render(name, mid, 2)
          expect(rmsAt(x, 1, 1.2)).toBeGreaterThan(0.5 * rmsAt(x, 0.3, 0.5))
        })
      else
        it(`${name} decays after the attack`, () => {
          const x = render(name, mid, 2)
          expect(rmsAt(x, 1, 1.2)).toBeLessThan(0.7 * rmsAt(x, 0.05, 0.25))
        })

      it(`${name} renders within ${options.budget} ms per note-second`, () => {
        let best = Infinity
        let seconds = 1
        for (let run = 0; run < 3; run++) {
          const began = performance.now()
          const x = render(name, mid, 1, 1, {}, run + 2)
          best = Math.min(best, performance.now() - began)
          seconds = x.length / SR
        }
        console.log(`${name}: ${(best / seconds).toFixed(1)} ms per note-second`)
        expect(best / seconds).toBeLessThan(options.budget)
      })
    }
  })
}
