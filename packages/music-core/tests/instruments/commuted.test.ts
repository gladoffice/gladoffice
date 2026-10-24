// SPDX-License-Identifier: Apache-2.0
/** The commuted waveguide engine (docs/spec/music.md, Realism). */
import { expect, it } from 'vitest'
import {
  excitation,
  loopLoss,
  minimumPhase,
  pluck,
  stringLoop,
  type ExcitationModel,
} from '../../src/synth/instruments/commuted'
import { rmsAt } from './family'

const SR = 44_100

/** A smooth 1 ms pulse through a string loop. */
function ring(f: number, t60: number, a: number, b: number, seconds = 2) {
  const out = new Float64Array(Math.round(seconds * SR))
  const pulse = Float64Array.from({ length: 44 }, (_, i) => Math.sin((Math.PI * i) / 44) ** 2)
  pluck(out, stringLoop(f, SR, t60, a, b), pulse)
  return out
}

/** Amplitude of `x` at `hz` over [from, to) seconds (Hann-windowed projection). */
function partial(x: Float64Array, hz: number, from: number, to: number) {
  let re = 0
  let im = 0
  const start = Math.round(from * SR)
  const end = Math.round(to * SR)
  for (let i = start; i < end; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - start)) / (end - start))
    re += w * x[i]! * Math.cos((2 * Math.PI * hz * i) / SR)
    im += w * x[i]! * Math.sin((2 * Math.PI * hz * i) / SR)
  }
  return Math.hypot(re, im)
}

/** |DFT| of a short response at `hz`. */
function magnitude(h: Float64Array, hz: number) {
  let re = 0
  let im = 0
  for (let i = 0; i < h.length; i++) {
    re += h[i]! * Math.cos((2 * Math.PI * hz * i) / SR)
    im -= h[i]! * Math.sin((2 * Math.PI * hz * i) / SR)
  }
  return Math.hypot(re, im)
}

/** Cents from `f` of the strongest frequency within ±5 cents of it, 0.1 s to 1.1 s. */
function detune(x: Float64Array, f: number) {
  let best = 0
  let at = 0
  for (let c = -5; c <= 5; c += 0.05) {
    const m = partial(x, f * 2 ** (c / 1200), 0.1, 1.1)
    if (m > best) [best, at] = [m, c]
  }
  return at
}

it('a string loop with a loop filter is tuned within a tenth of a cent', () => {
  for (const f of [82.4, 196, 440, 987.8]) {
    for (const [a, b] of [
      [0, 0],
      [0.6, -0.5],
      [0.3, 0.6],
    ] as const) {
      const x = ring(f, 3, a, b)
      expect(Math.abs(detune(x, f)), `${f} Hz a ${a} b ${b}`).toBeLessThan(0.1)
    }
  }
})

it('the fundamental decays by 60 dB in t60 and upper partials lose more per pass', () => {
  const f = 196
  const x = ring(f, 1.5, 0.6, -0.5, 2)
  const drop = 20 * Math.log10(partial(x, f, 0.1, 0.4) / partial(x, f, 1.1, 1.4))
  expect(drop).toBeGreaterThan(36)
  expect(drop).toBeLessThan(44)
  const w = (2 * Math.PI * f) / SR
  expect(loopLoss(0.6, -0.5, 10 * w)).toBeGreaterThan(loopLoss(0.6, -0.5, w))
  expect(loopLoss(0.5, -0.5, 10 * w)).toBeCloseTo(0, 12)
})

it('a minimum-phase response has the requested magnitude and starts at once', () => {
  const size = 4096
  const log = Float64Array.from({ length: size / 2 + 1 }, (_, k) => {
    const hz = (k * SR) / size
    return Math.log(1 + 4 / (1 + ((hz - 200) / 20) ** 2)) - hz / 8000
  })
  const h = minimumPhase(log, size / 2)
  // most of the energy in the first few milliseconds, none of it before
  expect(rmsAt(h, 0, 0.01)).toBeGreaterThan(5 * rmsAt(h, 0.02, 0.04))
  for (const hz of [100, 200, 1000, 4000]) {
    const db = 20 * Math.log10(magnitude(h, hz) / Math.exp(log[Math.round((hz * size) / SR)]!))
    expect(Math.abs(db), `${hz} Hz`).toBeLessThan(1.5)
  }
})

it('the excitation follows the model between registers and dynamics', () => {
  const flat = Array.from({ length: 26 }, () => 0)
  const bright = flat.map((_, i) => (i >= 18 ? 12 : 0))
  const model: ExcitationModel = {
    anchors: [40, 80],
    bands: [
      [flat, flat, bright],
      [flat, flat, flat],
    ],
    detail: [0],
  }
  const treble = (x: Float64Array) => magnitude(x, 8000)
  const length = 2048
  const ff = excitation(model, 40, 1, SR, length)
  const mf = excitation(model, 40, 0.6, SR, length)
  const between = excitation(model, 40, 0.8, SR, length)
  const high = excitation(model, 80, 1, SR, length)
  expect(20 * Math.log10(treble(ff) / treble(mf))).toBeCloseTo(12, 0)
  expect(20 * Math.log10(treble(between) / treble(mf))).toBeCloseTo(6, 0)
  expect(20 * Math.log10(treble(high) / treble(mf))).toBeCloseTo(0, 0)
})
