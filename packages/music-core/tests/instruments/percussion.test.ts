// SPDX-License-Identifier: Apache-2.0
/** Audible character and parameter controls of the orchestral percussion family. */
import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dataOf } from '../../src/synth/data'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { PERCUSSION } from '../../src/synth/instruments/percussion'
import { bandModel } from '../../src/synth/instruments/bands'
import { percussionModel } from '../../src/synth/instruments/percussion-modal'
import { biquad, mtof, type Voice } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rms, rmsAt } from './family'

const SR = 44_100

loadDataFromDisk()
checkFamily('percussion', PERCUSSION, { budget: 25 })

for (const name of ['taiko', 'timpani', 'steelpan'] as const) {
  it(`${name} data decodes and renders deterministically`, () => {
    const voice: Voice = PERCUSSION[name]
    expect(voice.author).toBe('GPT 6.1 Sol xhigh')
    expect(voice.source).toBeTruthy()
    expect(voice.data?.length).toBe(1)
    for (const file of voice.data!) {
      const bytes = dataOf(file)
      expect(bytes.length).toBeLessThanOrEqual(50_000)
      expect(
        Buffer.from(bytes).equals(readFileSync(new URL(`../../models/${file}`, import.meta.url))),
      ).toBe(true)
      if (name === 'taiko') {
        const model = bandModel(file)
        expect(model.variants.taiko![0]!.length).toBe(model.bands.length)
        expect(model.modes!.taiko![0]!.length).toBeGreaterThan(0)
        continue
      }
      const model = percussionModel(file)
      expect(model.notes.length).toBeGreaterThan(0)
      expect(model.notes[0]!.modes.length).toBeGreaterThan(0)
      for (const note of model.notes) {
        expect(
          note.modes.every(
            (mode) => mode.length === model.times.length + 1 && mode.every(Number.isFinite),
          ),
        ).toBe(true)
        expect(
          note.noise.every(
            (row) => row.length === model.noiseTimes.length && row.every(Number.isFinite),
          ),
        ).toBe(true)
      }
    }
    const a = render(voice, name === 'timpani' ? 49 : 72, 1.5, 0.6)
    const b = render(voice, name === 'timpani' ? 49 : 72, 1.5, 0.6)
    expect(a.every((v, i) => v === b[i])).toBe(true)
  })
}

it('timpani strike position changes the centre thud into a pitched edge stroke', () => {
  const f = mtof(49)
  const centre = render(PERCUSSION.timpani, 49, 2, 0.6, { strike: 0 })
  const edge = render(PERCUSSION.timpani, 49, 2, 0.6)
  const colour = (x: Float64Array) => partial(x, f) / partial(x, f * 2.1083)
  expect(colour(edge)).toBeGreaterThan(1.2 * colour(centre))
})

it('timpani renders finite sound at every strike position, including halfway to the edge', () => {
  for (const strike of [0, 0.27, 0.4, 0.5, 0.51, 0.6, 0.73, 0.75, 0.9]) {
    const x = render(PERCUSSION.timpani, 45, 1, 0.6, { strike })
    expect(
      x.every((s) => Number.isFinite(s)),
      `strike ${strike}`,
    ).toBe(true)
    expect(peak(x), `strike ${strike}`).toBeGreaterThan(0.1)
  }
})

/** A fourth-order frequency split, measured after the filter's startup transient. */
function filtered(x: Float64Array, kind: 'lowpass' | 'highpass', cutoff: number) {
  const band = x.slice()
  for (const q of [0.5411961, 1.306563]) biquad(band, kind, cutoff, q, SR)
  return band
}

/** Hann-windowed sinusoidal projection, so neighbouring modes do not leak into a bin. */
function partial(x: Float64Array, f: number) {
  const start = Math.round(0.06 * SR)
  const length = Math.round(0.3 * SR)
  let re = 0
  let im = 0
  for (let i = 0; i < length; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (length - 1))
    const phase = (2 * Math.PI * f * i) / SR
    re += x[start + i]! * window * Math.cos(phase)
    im += x[start + i]! * window * Math.sin(phase)
  }
  return (4 * Math.hypot(re, im)) / length
}

it('gong blooms with twice the energy above 2 kHz at 0.5 seconds as at 0.05 seconds', () => {
  const high = filtered(render(PERCUSSION.gong, 60), 'highpass', 2000)
  const early = rmsAt(high, 0.025, 0.075)
  const bloom = rmsAt(high, 0.475, 0.525)
  console.log(
    `gong high-frequency bloom: ${(bloom ** 2 / early ** 2).toFixed(2)} times the early energy`,
  )
  expect(bloom ** 2).toBeGreaterThan(2 * early ** 2)
})

it('taiko pitch control moves its measured head modes without changing the stroke duration', () => {
  const low = render(PERCUSSION.taiko, 60, 1, 1, { pitch: 50 })
  const high = render(PERCUSSION.taiko, 60, 1, 1, { pitch: 80 })
  expect(low.length).toBe(high.length)
  const ratio = (x: Float64Array) => rms(filtered(x, 'lowpass', 70)) / rms(x)
  expect(ratio(low)).toBeGreaterThan(1.3 * ratio(high))
  expect(rmsAt(low, 0.5, 0.7)).toBeLessThan(rmsAt(low, 0.03, 0.15) * 0.3)
})

it('timpani has its five tuned membrane modes', () => {
  const f = mtof(50)
  const x = render(PERCUSSION.timpani, 50)
  const principal = partial(x, f)
  for (const ratio of [1.5, 1.98, 2.44, 2.94]) {
    const mode = partial(x, ratio * f)
    expect(mode, `mode ${ratio}`).toBeGreaterThan(0.004 * principal)
    expect(mode, `mode ${ratio}`).toBeLessThan(principal)
    expect(partial(x, ratio * f * 1.08), `off mode ${ratio}`).toBeLessThan(mode * 0.4)
  }
})

it('steelpan rings with tuned octave and twelfth partials', () => {
  const f = mtof(72)
  const x = render(PERCUSSION.steelpan, 72)
  const principal = partial(x, f)
  expect(partial(x, 2 * f)).toBeGreaterThan(0.25 * principal)
  expect(partial(x, 3 * f)).toBeGreaterThan(0.15 * principal)
  expect(partial(x, 1.5 * f)).toBeLessThan(0.02 * principal)
})

it.each(['timpani', 'steelpan'] as const)(
  '%s stays in tune across every semitone and soft strikes',
  (name) => {
    const voice = PERCUSSION[name]
    let worst = 0
    for (let midi = voice.range[0]; midi <= voice.range[1]; midi++) {
      for (const vel of [0.3, 1]) {
        const x = render(voice, midi, 1.5, vel)
        const error = Math.abs(
          cents(pitchOf(x.subarray(Math.round(0.06 * SR)), mtof(midi)), mtof(midi)),
        )
        worst = Math.max(worst, error)
        expect(error, `MIDI ${midi}, velocity ${vel}`).toBeLessThan(10)
      }
    }
    console.log(
      `${name}: worst pitch error ${worst.toFixed(2)} cents across its range at velocities 0.3 and 1`,
    )
  },
)

it.each(['timpani', 'steelpan'] as const)(
  '%s stops ringing when released and its decay control extends the ring',
  (name) => {
    const voice = PERCUSSION[name]
    const short = render(voice, 60, 0.1)
    const held = render(voice, 60, 20)
    const end = short.length / SR
    expect(short.length).toBeLessThan(held.length)
    expect(rmsAt(short, end - 0.02, end)).toBeLessThan(0.2 * rmsAt(held, end - 0.02, end))
    const damped = render(voice, 60, 20, 1, { decay: voice.params.decay.min })
    expect(rmsAt(damped, 0.7, 0.8)).toBeLessThan(0.2 * rmsAt(held, 0.7, 0.8))
    expect(held.length / SR).toBeLessThan(10)
  },
)

it.each(['taiko', 'gong'] as const)('%s rings independently of the score note duration', (name) => {
  const short = render(PERCUSSION[name], 60, 0.01)
  const held = render(PERCUSSION[name], 60, 20)
  expect(short.length).toBe(held.length)
  expect(short.every((v, i) => v === held[i])).toBe(true)
})

it('percussion controls remain finite and end silently at both ends of their ranges', () => {
  for (const [name, voice] of Object.entries(PERCUSSION) as [string, Voice][]) {
    for (const edge of ['min', 'max'] as const) {
      const p = Object.fromEntries(
        Object.entries(voice.params).map(([key, spec]) => [key, spec[edge]]),
      )
      const x = render(voice, Math.round((voice.range[0] + voice.range[1]) / 2), 20, 1, p)
      expect(x.every(Number.isFinite), `${name} ${edge}`).toBe(true)
      expect(peak(x), `${name} ${edge}`).toBeLessThanOrEqual(1)
      expect(
        peak(x.subarray(x.length - Math.round(0.002 * SR))),
        `${name} ${edge} tail`,
      ).toBeLessThan(0.03)
      expect(x.length / SR, `${name} ${edge} duration`).toBeLessThanOrEqual(
        name === 'gong' ? 9 : 10,
      )
    }
  }
})
