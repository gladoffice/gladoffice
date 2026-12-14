// SPDX-License-Identifier: Apache-2.0
/**
 * Objective checks every instrument family runs (docs/spec/music.md, Synthesizer), since
 * nobody listens while the tests run: determinism, tuning over the range, level, DC,
 * clicks, decay or sustain, and render time per second of note.
 */
import { describe, expect, it } from 'vitest'
import { expectBudget } from '../../../../tools/testing/perf-gate.mjs'
import { mtof, type Params, type Voice } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'

const SR = 44_100

/**
 * One note of `voice` with its default parameters and `overrides`, scaled by `vel` as
 * renderVoice does. It imports only the voice's own file, so a family's tests do not
 * depend on the other families (tests/presets.test.ts checks it matches renderVoice).
 */
export function render(
  voice: Voice,
  midi: number,
  hold = 1,
  vel = 1,
  overrides: Params = {},
  seed = 1,
): Float64Array {
  const defaults = Object.fromEntries(Object.entries(voice.params).map(([k, s]) => [k, s.default]))
  const p = { ...defaults, ...overrides }
  const n = Math.max(1, Math.ceil(voice.seconds(p, hold) * SR))
  const one = voice.render({ f: mtof(midi), midi, hold, vel, p, sr: SR, n, rng: mulberry32(seed) })
  const out = new Float64Array(n)
  for (let i = 0; i < Math.min(n, one.length); i++) out[i] = one[i]! * vel
  return out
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
  // each key maximum refined by a parabola through it and its neighbours
  const refined = maxima.map((t) => {
    const a = nsdf[t - 1]!
    const b = nsdf[t]!
    const c = nsdf[t + 1]!
    const den = a - 2 * b + c
    const shift = den === 0 ? 0 : (0.5 * (a - c)) / den
    return { lag: t + shift, height: b - 0.25 * (a - c) * shift }
  })
  const top = Math.max(...refined.map((r) => r.height))
  const lag = refined.find((r) => r.height >= 0.9 * top)!.lag
  // short periods: refine at the peak a whole number of periods away (~64 samples)
  const times = Math.floor(64 / lag)
  if (times < 2) return SR / lag
  const near = Math.round(lag * times)
  const at = (tau: number) => {
    let r = 0
    let m = 0
    for (let i = 0; i < w; i++) {
      r += x[i]! * x[i + tau]!
      m += x[i]! * x[i]! + x[i + tau]! * x[i + tau]!
    }
    return m > 0 ? (2 * r) / m : 0
  }
  let t = near
  while (at(t + 1) > at(t)) t++
  while (at(t - 1) > at(t)) t--
  const a = at(t - 1)
  const b = at(t)
  const c = at(t + 1)
  const den = a - 2 * b + c
  return SR / ((t + (den === 0 ? 0 : (0.5 * (a - c)) / den)) / times)
}

export const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref)

interface FamilyOptions {
  /** ms of CPU per second of rendered note (best of five runs: a busy machine rarely fails it) */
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
        const a = render(voice, mid)
        const b = render(voice, mid)
        expect(a.length).toBe(b.length)
        expect(a.every((v, i) => v === b[i])).toBe(true)
        expect(a.every(Number.isFinite)).toBe(true)
      })

      if (!voice.drum)
        it(`${name} is in tune within 10 cents over its range`, () => {
          const notes = options.pitchNotes?.[name] ?? [low, Math.round((low + mid) / 2), mid, high]
          const from = sustained ? 0.3 : 0.06
          for (const m of notes) {
            const x = render(voice, m, 1.5, 1, options.pitchParams?.[name])
            const f = pitchOf(x.subarray(Math.round(from * SR)), mtof(m))
            expect(Math.abs(cents(f, mtof(m))), `MIDI ${m}: ${f.toFixed(2)} Hz`).toBeLessThan(10)
          }
        })

      it(`${name} has a common level at velocity 1`, () => {
        const x = render(voice, mid)
        expect(peak(x)).toBeGreaterThan(0.2)
        expect(peak(x)).toBeLessThanOrEqual(1)
        const level = voice.drum ? rmsAt(x, 0, 0.2) : rmsAt(x, 0, 0.5)
        expect(level).toBeGreaterThan(voice.drum ? 0.02 : 0.04)
        expect(level).toBeLessThan(0.5)
      })

      it(`${name} has no DC offset`, () => {
        for (const m of voice.drum ? [mid] : [low, mid, high]) {
          const x = render(voice, m)
          const mean = x.reduce((s, v) => s + v, 0) / x.length
          expect(Math.abs(mean), `MIDI ${m}`).toBeLessThan(0.01)
        }
      })

      it(`${name} starts and ends without a click`, () => {
        for (const m of voice.drum ? [mid] : [low, mid, high]) {
          const x = render(voice, m, 0.5)
          expect(Math.abs(x[0]!), `MIDI ${m} start`).toBeLessThan(0.02)
          // faded out: the last sample is silent and the last 2 ms are below −30 dB
          const tail = x.subarray(Math.max(0, x.length - Math.round(0.002 * SR)))
          expect(Math.abs(x[x.length - 1]!), `MIDI ${m} last sample`).toBeLessThan(0.002)
          expect(peak(tail), `MIDI ${m} end`).toBeLessThan(0.03)
        }
      })

      if (voice.drum)
        it(`${name} dies away`, () => {
          const x = render(voice, mid)
          expect(x.length / SR).toBeLessThan(10)
          expect(rms(x.subarray(Math.round(x.length * 0.9)))).toBeLessThan(0.2 * rmsAt(x, 0, 0.05))
        })
      else if (sustained)
        it(`${name} sustains while held`, () => {
          const x = render(voice, mid, 2)
          expect(rmsAt(x, 1, 1.2)).toBeGreaterThan(0.5 * rmsAt(x, 0.3, 0.5))
        })
      else
        it(`${name} decays after the attack`, () => {
          const x = render(voice, mid, 2)
          expect(rmsAt(x, 1, 1.2)).toBeLessThan(0.7 * rmsAt(x, 0.05, 0.25))
        })

      it(`${name} renders within ${options.budget} ms per note-second`, () => {
        let best = Infinity
        let seconds = 1
        for (let run = 0; run < 5; run++) {
          const began = performance.now()
          const x = render(voice, mid, 1, 1, {}, run + 2)
          best = Math.min(best, performance.now() - began)
          seconds = x.length / SR
        }
        // a real-time budget: nine voices went over it at load 17 (docs/testing/e2e.md, Timing
        // in tests)
        expectBudget(expect, `${name}, ms per note-second`, best / seconds, options.budget)
      })
    }
  })
}
