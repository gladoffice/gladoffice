// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { SYNTHS } from '../../src/synth/instruments/synths'
import { biquad, mtof, type Params, type Voice } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rms, rmsAt } from './family'

const SR = 44_100
const pitchParams: Record<string, Params> = {
  sawLead: { vibratoDepth: 0 },
  sub808: { glide: 0 },
  choir: { vibratoDepth: 0 },
}

checkFamily('synths', SYNTHS, {
  budget: 40,
  sustained: ['sawLead', 'supersaw', 'choir'],
  pitchParams,
})

/** Hann-windowed energy at a frequency, using a rotation recurrence. */
function energy(x: Float64Array, frequency: number): number {
  const w = (2 * Math.PI * frequency) / SR
  const cw = Math.cos(w)
  const sw = Math.sin(w)
  let c = 1
  let s = 0
  let re = 0
  let im = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (x.length - 1)))
    re += v * c
    im += v * s
    const next = c * cw - s * sw
    s = s * cw + c * sw
    c = next
  }
  return re * re + im * im
}

function spread(x: Float64Array, f: number): number {
  const window = x.subarray(SR / 2, SR * 2)
  let total = 0
  let moment = 0
  for (let delta = -20; delta <= 20; delta += 0.5) {
    const e = energy(window, f + delta)
    total += e
    moment += e * delta * delta
  }
  return Math.sqrt(moment / total)
}

it('supersaw has a wider beating spectrum than sawLead', () => {
  const lead = render(SYNTHS.sawLead, 69, 2.5, 1, { vibratoDepth: 0 })
  const wide = render(SYNTHS.supersaw, 69, 2.5)
  const narrow = render(SYNTHS.supersaw, 69, 2.5, 1, { detune: 0 })
  expect(spread(wide, 440)).toBeGreaterThan(3 * spread(lead, 440))
  expect(spread(wide, 440)).toBeGreaterThan(3 * spread(narrow, 440))
})

it('sub808 starts higher than it ends and settles on the played note', () => {
  const x = render(SYNTHS.sub808, 48, 2, 1, { glideTime: 0.08 })
  const early = pitchOf(x.subarray(Math.round(0.012 * SR)), mtof(48) * 1.5)
  const late = pitchOf(x.subarray(Math.round(0.6 * SR)), mtof(48))
  expect(early).toBeGreaterThan(late * 1.15)
  expect(Math.abs(cents(late, mtof(48)))).toBeLessThan(5)
})

it('choir concentrates ah vowel energy near 700 Hz and 1.2 kHz', () => {
  const x = render(SYNTHS.choir, 48, 2, 1, { detune: 0, vibratoDepth: 0, breath: 0 })
  const band = (f: number) => {
    const filtered = x.slice()
    biquad(filtered, 'bandpass', f, 5, SR)
    return rmsAt(filtered, 0.5, 1.5)
  }
  expect(band(700)).toBeGreaterThan(1.3 * band(950))
  expect(band(1220)).toBeGreaterThan(1.3 * band(1700))
})

it('sawLead closes its resonant filter after the attack', () => {
  const x = render(SYNTHS.sawLead, 48, 2, 1, { cutoff: 900, decay: 0.2, vibratoDepth: 0 })
  const high = x.slice()
  biquad(high, 'highpass', 2500, 0.707, SR)
  expect(rmsAt(high, 0.02, 0.12) / rmsAt(x, 0.02, 0.12)).toBeGreaterThan(
    1.5 * (rmsAt(high, 1, 1.2) / rmsAt(x, 1, 1.2)),
  )
})

it('fmBass loses its bright attack as the modulation index decays', () => {
  const x = render(SYNTHS.fmBass, 48, 2)
  const high = x.slice()
  biquad(high, 'highpass', 500, 0.707, SR)
  expect(rmsAt(high, 0.01, 0.1) / rmsAt(x, 0.01, 0.1)).toBeGreaterThan(
    2 * (rmsAt(high, 0.7, 0.9) / rmsAt(x, 0.7, 0.9)),
  )
})

it('synth envelopes release short notes and retire decaying notes after sixty decibels', () => {
  for (const voice of Object.values(SYNTHS) as Voice[]) {
    const x = render(voice, voice.range[0], 0.03)
    expect(x.every(Number.isFinite)).toBe(true)
    expect(peak(x.subarray(x.length - 88))).toBeLessThan(0.03)
  }
  for (const voice of [SYNTHS.sub808, SYNTHS.fmBass]) {
    const x = render(voice, 48, 20)
    expect(x.length / SR).toBeLessThan(10)
    expect(rms(x.subarray(x.length - 4410))).toBeLessThan(0.002)
  }
})

it('reports the worst tuning error across each synth range', () => {
  for (const [name, voice] of Object.entries(SYNTHS)) {
    const [low, high] = voice.range
    const mid = Math.round((low + high) / 2)
    let worst = 0
    for (const note of [low, Math.round((low + mid) / 2), mid, high]) {
      const x = render(voice, note, 1.5, 1, pitchParams[name])
      const from = name === 'sub808' || name === 'fmBass' ? 0.06 : 0.3
      worst = Math.max(
        worst,
        Math.abs(cents(pitchOf(x.subarray(Math.round(from * SR)), mtof(note)), mtof(note))),
      )
    }
    console.log(`${name}: worst pitch error ${worst.toFixed(2)} cents`)
    expect(worst).toBeLessThan(10)
  }
})
