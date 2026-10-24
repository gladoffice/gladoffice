// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { dataOf } from '../../src/synth/data'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { HAND_DRUMS } from '../../src/synth/instruments/hand-drums'
import type { BandModel } from '../../src/synth/instruments/bands'
import { biquad, type Voice } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rms, rmsAt } from './family'

const SR = 44_100

loadDataFromDisk()

it('congas decode their measured modes and render deterministically', () => {
  const voice: Voice = HAND_DRUMS.congas
  expect(voice.data).toEqual(['modes-congas.json'])
  const bytes = dataOf('modes-congas.json')
  expect(bytes.length).toBeLessThan(50_000)
  const model = JSON.parse(new TextDecoder().decode(bytes)) as BandModel
  for (const midi of [60, 64, 69]) {
    const stroke = ['open', 'slap', 'muted'][Math.floor((midi % 12) / 4)]!
    expect(model.modes![stroke]![0]!.length).toBeGreaterThanOrEqual(2)
    expect(model.modes![stroke]!.flat(2).every(Number.isFinite)).toBe(true)
    expect(model.variants[stroke]!.flat(2).every(Number.isFinite)).toBe(true)
    const first = render(voice, midi)
    expect(first).toEqual(render(voice, midi))
    expect(rmsAt(first, 0.01, 0.1)).toBeGreaterThan(0.02)
  }
})

it('congas open strokes ring at the measured head modes', () => {
  const x = render(HAND_DRUMS.congas, 60, 1, 1, { noise: 0, body: 0 })
  const band = (hz: number) => {
    const y = x.slice()
    biquad(y, 'bandpass', hz, 18, SR)
    return rmsAt(y, 0.03, 0.2)
  }
  const pitch = HAND_DRUMS.congas.params.pitch.default
  expect(band(pitch)).toBeGreaterThan(3 * band(pitch * 1.25))
})

checkFamily('hand-drums', HAND_DRUMS, { budget: 20 })

/** Power-weighted centroid of the attack, using a Hann-windowed radix-two FFT. */
function centroid(x: Float64Array) {
  const n = 4096
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  for (let i = 0; i < n; i++)
    re[i] = (x[i + 88] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)))
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) [re[i], re[j]] = [re[j]!, re[i]!]
  }
  for (let len = 2; len <= n; len *= 2) {
    const angle = (-2 * Math.PI) / len
    const wc = Math.cos(angle)
    const ws = Math.sin(angle)
    for (let start = 0; start < n; start += len) {
      let c = 1
      let s = 0
      for (let j = 0; j < len / 2; j++) {
        const a = start + j
        const b = a + len / 2
        const r = re[b]! * c - im[b]! * s
        const v = re[b]! * s + im[b]! * c
        re[b] = re[a]! - r
        im[b] = im[a]! - v
        re[a] = re[a]! + r
        im[a] = im[a]! + v
        const next = c * wc - s * ws
        s = s * wc + c * ws
        c = next
      }
    }
  }
  let weighted = 0
  let total = 0
  for (let k = 1; k < n / 2; k++) {
    const power = re[k]! ** 2 + im[k]! ** 2
    weighted += ((k * SR) / n) * power
    total += power
  }
  return weighted / total
}

it.each([
  ['congas', 60, 64],
  ['djembe', 60, 69],
  ['cajon', 60, 67],
] as const)('%s slap strokes are brighter than open or bass strokes', (name, low, slap) => {
  expect(centroid(render(HAND_DRUMS[name], slap))).toBeGreaterThan(
    1.4 * centroid(render(HAND_DRUMS[name], low)),
  )
})

it('bongos choose a brighter macho or a lower hembra with the MIDI pitch', () => {
  expect(centroid(render(HAND_DRUMS.bongos, 67))).toBeGreaterThan(
    1.2 * centroid(render(HAND_DRUMS.bongos, 60)),
  )
})

it('congas mute the ringing head when the MIDI pitch selects a muted stroke', () => {
  const open = render(HAND_DRUMS.congas, 60)
  const muted = render(HAND_DRUMS.congas, 69)
  expect(rmsAt(muted, 0.15, 0.3)).toBeLessThan(0.2 * rmsAt(open, 0.15, 0.3))
})

it('cajon slap strokes add snare-wire rattle controlled by buzz', () => {
  const dry = render(HAND_DRUMS.cajon, 67, 1, 1, { buzz: 0 })
  const snared = render(HAND_DRUMS.cajon, 67, 1, 1, { buzz: 1 })
  biquad(dry, 'highpass', 2000, 0.7, SR)
  biquad(snared, 'highpass', 2000, 0.7, SR)
  expect(rmsAt(snared, 0.005, 0.1)).toBeGreaterThan(3 * rmsAt(dry, 0.005, 0.1))
})

it('tabla chooses a tuned dayan, a bass bayan, a dry ke or both drums with MIDI pitch', () => {
  const na = render(HAND_DRUMS.tabla, 60)
  const tin = render(HAND_DRUMS.tabla, 62)
  const ge = render(HAND_DRUMS.tabla, 64)
  const ke = render(HAND_DRUMS.tabla, 65)
  const dha = render(HAND_DRUMS.tabla, 67)
  expect(centroid(na)).toBeGreaterThan(1.5 * centroid(ge))
  expect(centroid(na)).toBeGreaterThan(1.1 * centroid(tin))
  expect(rmsAt(ke, 0.2, 0.35)).toBeLessThan(0.1 * rmsAt(ge, 0.2, 0.35))
  expect(rmsAt(dha, 0, 0.2)).toBeGreaterThan(0.04)
  expect(dha).not.toEqual(na)
  expect(dha).not.toEqual(ge)
})

it('tabla bayan bends its pitch in either direction over the first 200 ms', () => {
  for (const bend of [-600, 600]) {
    const x = render(HAND_DRUMS.tabla, 64, 1, 1, { bend, brightness: 0, noise: 0 })
    biquad(x, 'lowpass', 100, 0.7, SR)
    const early = pitchOf(x.subarray(Math.round(0.015 * SR), Math.round(0.12 * SR)), 75)
    const later = pitchOf(x.subarray(Math.round(0.14 * SR), Math.round(0.25 * SR)), 75)
    const movement = cents(early, later)
    expect(Math.sign(movement)).toBe(Math.sign(bend))
    expect(Math.abs(movement)).toBeGreaterThan(100)
  }
})

it('tabla dayan follows its tuning parameter with harmonic syahi modes', () => {
  for (const pitch of [180, 260, 360]) {
    const x = render(HAND_DRUMS.tabla, 62, 1, 1, { pitch, noise: 0 })
    const error = cents(pitchOf(x.subarray(Math.round(0.04 * SR)), pitch), pitch)
    console.log(`tabla dayan ${pitch} Hz: ${error.toFixed(2)} cents`)
    expect(Math.abs(error)).toBeLessThan(10)
  }
})

it('every hand-drum stroke ignores hold, repeats by octave and dies away cleanly', () => {
  for (const [name, voice] of Object.entries(HAND_DRUMS) as [string, Voice][]) {
    for (let midi = 60; midi < 72; midi++) {
      const x = render(voice, midi, 0.01)
      const held = render(voice, midi, 4)
      const octave = render(voice, midi + 12)
      expect(held.length, `${name} ${midi} hold length`).toBe(x.length)
      expect(octave.length, `${name} ${midi} octave length`).toBe(x.length)
      expect(
        x.every((v, i) => v === held[i]),
        `${name} ${midi} hold`,
      ).toBe(true)
      expect(
        x.every((v, i) => v === octave[i]),
        `${name} ${midi} octave`,
      ).toBe(true)
      expect(peak(x), `${name} ${midi} peak`).toBeGreaterThan(0.2)
      expect(peak(x), `${name} ${midi} peak`).toBeLessThanOrEqual(1)
      expect(rmsAt(x, 0, 0.2), `${name} ${midi} level`).toBeGreaterThan(0.02)
      expect(x[0], `${name} ${midi} start`).toBe(0)
      expect(x[x.length - 1], `${name} ${midi} end`).toBe(0)
      expect(rms(x.subarray(Math.floor(x.length * 0.9))), `${name} ${midi} tail`).toBeLessThan(
        0.01 * rmsAt(x, 0, 0.05),
      )
    }
  }
})

it.each(Object.entries(HAND_DRUMS))(
  '%s stays finite and below full scale at parameter limits',
  (name, voice) => {
    for (const limit of ['min', 'max'] as const) {
      const p = Object.fromEntries(
        Object.entries(voice.params).map(([key, spec]) => [key, spec[limit]]),
      )
      for (const midi of [60, 62, 64, 65, 67, 69]) {
        const x = render(voice, midi, 1, 1, p)
        expect(x.length / SR, `${name} ${limit} duration`).toBeLessThan(10)
        expect(x.every(Number.isFinite), `${name} ${limit} samples`).toBe(true)
        expect(peak(x), `${name} ${midi} ${limit} peak`).toBeLessThanOrEqual(1)
        expect(x[0], `${name} ${limit} start`).toBe(0)
        expect(x[x.length - 1], `${name} ${limit} end`).toBe(0)
      }
    }
  },
)

it('tabla na rings on its third mode, tin on its first, as the recordings do', () => {
  const pitch = HAND_DRUMS.tabla.params.pitch!.default
  const band = (x: Float64Array, hz: number) => {
    const y = x.slice()
    biquad(y, 'bandpass', hz, 12, SR)
    return rmsAt(y, 0.01, 0.1)
  }
  const na = render(HAND_DRUMS.tabla, 60, 1, 1, { noise: 0 })
  const tin = render(HAND_DRUMS.tabla, 62, 1, 1, { noise: 0 })
  expect(band(na, pitch * 2.679)).toBeGreaterThan(3 * band(na, pitch))
  expect(band(tin, pitch)).toBeGreaterThan(3 * band(tin, pitch * 2.679))
})
