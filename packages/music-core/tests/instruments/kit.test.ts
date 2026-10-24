// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { bandModel } from '../../src/synth/instruments/bands'
import { KIT } from '../../src/synth/instruments/kit'
import { mulberry32 } from '../../src/synth/prng'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { checkFamily, render, rms, rmsAt } from './family'

loadDataFromDisk()
checkFamily('kit', KIT, { budget: 30 })

/** The share of `x`'s energy above `hz` (fourth-order highpass). */
function above(x: Float64Array, hz: number) {
  const y = x.slice()
  biquad(y, 'highpass', hz, Math.SQRT1_2, 44_100)
  biquad(y, 'highpass', hz, Math.SQRT1_2, 44_100)
  return (rms(y) / rms(x)) ** 2
}

/**
 * Cents from `f` of the strongest frequency within a semitone and a half of it over
 * 0.5-1 s (a drum head's modes are not harmonic, so no periodicity measure).
 */
function strongest(x: Float64Array, f: number) {
  let best = 0
  let at = 0
  for (let c = -150; c <= 150; c += 2) {
    const hz = f * 2 ** (c / 1200)
    let re = 0
    let im = 0
    for (let i = 22_050; i < 44_100; i++) {
      re += x[i]! * Math.cos((2 * Math.PI * hz * i) / 44_100)
      im += x[i]! * Math.sin((2 * Math.PI * hz * i) / 44_100)
    }
    if (Math.hypot(re, im) > best) [best, at] = [Math.hypot(re, im), c]
  }
  return at
}

it('toms sound at the note, their head settled after the stroke', () => {
  let worst = 0
  for (const midi of [33, 38, 43, 48, 52]) {
    const x = render(KIT.toms, midi)
    const error = Math.abs(strongest(x, mtof(midi)))
    worst = Math.max(worst, error)
    expect(error, `MIDI ${midi}`).toBeLessThan(25)
  }
  console.log(`toms: worst pitch error ${worst.toFixed(2)} cents`)
})

it('the hi-hat stroke follows the note: closed F♯, foot G♯, open A♯', () => {
  const closed = render(KIT.hiHat, 42)
  const foot = render(KIT.hiHat, 44)
  const open = render(KIT.hiHat, 46)
  expect(rmsAt(open, 0.3, 0.5)).toBeGreaterThan(10 * rmsAt(closed, 0.3, 0.5))
  expect(rmsAt(foot, 0.3, 0.5)).toBeLessThan(0.3 * rmsAt(open, 0.3, 0.5))
})

it('the kick drum is lower than the snare drum, the snare lower than the crash', () => {
  const kick = above(render(KIT.kickDrum, 60), 300)
  const snare = above(render(KIT.snareDrum, 60), 300)
  const crash = above(render(KIT.crash, 60), 300)
  expect(kick).toBeLessThan(snare)
  expect(snare).toBeLessThan(crash)
})

it('a harder stroke is brighter', () => {
  expect(above(render(KIT.crash, 60, 1, 1), 3000)).toBeGreaterThan(
    above(render(KIT.crash, 60, 1, 0.3), 3000),
  )
  expect(above(render(KIT.snareDrum, 60, 1, 1), 3000)).toBeGreaterThan(
    above(render(KIT.snareDrum, 60, 1, 0.3), 3000),
  )
})

it('crash rings longer than clap', () => {
  const crash = render(KIT.crash, 60)
  const clap = render(KIT.clap, 60)
  expect(crash.length).toBeGreaterThan(4 * clap.length)
  expect(rmsAt(crash, 0.4, 0.6)).toBeGreaterThan(0.01)
  expect(rmsAt(clap, 0.4, 0.6)).toBeLessThan(0.001)
})

it('triangle rings longer than woodblock', () => {
  const triangle = render(KIT.triangle, 60)
  const woodblock = render(KIT.woodblock, 60)
  expect(triangle.length).toBeGreaterThan(5 * woodblock.length)
  expect(rmsAt(triangle, 0.5, 0.7)).toBeGreaterThan(0.02)
  expect(rmsAt(woodblock, 0.5, 0.7)).toBeLessThan(0.001)
})

it('a larger woodblock sounds lower', () => {
  expect(above(render(KIT.woodblock, 60, 1, 1, { size: 10 }), 1500)).toBeLessThan(
    above(render(KIT.woodblock, 60, 1, 1, { size: 5.5 }), 1500),
  )
})

it('every kit strike finishes independently of the score note length', () => {
  for (const voice of Object.values(KIT)) {
    const short = render(voice, 60, 0.01)
    const long = render(voice, 60, 8)
    expect(short.length).toBe(long.length)
    expect(short.every((value, i) => value === long[i])).toBe(true)
  }
})

/** Samples of the fitted strokes before the filter-loop optimization, with seed 1. */
const fittedStrokes: Record<keyof typeof KIT, number[]> = {
  clap: [
    -0.03313195468159494, -0.5665739732764211, -0.056435641459714934, -0.000898394202980192,
    0.0004818953395227953, 0.00011328130264561992,
  ],
  shaker: [
    -0.011209910079400405, -0.24053875578158865, 0.05156409989619488, 0.06592969633881338,
    -0.008265631195558938, 0.0023166780815252197,
  ],
  tambourine: [
    -0.07273916753569712, -0.4972365587184923, -0.09993961559325427, -0.050160121016079966,
    0.02637839805183992, 0.006538192823088961,
  ],
  toms: [
    0.27788955124111103, 0.2997544267436402, 0.1862922610507277, -0.0248427381080617,
    -0.05274314034116893, -0.0022050614083485936,
  ],
  kickDrum: [
    -0.09114935804304479, -0.6511435197585488, 0.4055271969432254, -0.0086238642065313,
    -0.03563984958104522, 0.0003835098073728859,
  ],
  snareDrum: [
    0.12340076269628757, 0.42962040404963153, 0.2769099136365465, 0.039686095100436455,
    -0.015769647451065606, -0.000601864478523547,
  ],
  crash: [
    0.00470373722113562, -0.14518744352035604, 0.08716683701963282, 0.07184805154446615,
    -0.13014801053332922, 0.055142448781426684,
  ],
  ride: [
    -0.004622867274534908, 0.017725443461419996, 0.032117973119247925, 0.0999775707964225,
    -0.06949000056702871, -0.003999908549494753,
  ],
  hiHat: [
    -0.016609828694969027, -0.3064985234290361, 0.002651755489728147, 0.03316597798011688,
    0.003093125085654438, 0.00041011118853088877,
  ],
  cowbell: [
    -0.14470158198638158, 0.3468400734040365, -0.09914967833733446, 0.0013560584807899444,
    0.00789371115549236, -0.0008547577158030348,
  ],
  woodblock: [
    0.04757464926022366, -0.3132604083388335, -0.0369700860826402, 1.6693470736737165e-5,
    -1.9952939597715637e-5, -1.9430698234383074e-5,
  ],
  triangle: [
    0.02793705681993739, -0.20827524657542462, 0.09423619924268471, 0.2074944487382799,
    0.06531701067596618, -0.024753826452337875,
  ],
}

for (const [name, voice] of Object.entries(KIT)) {
  it(`${name} preserves the fitted stroke waveform`, () => {
    const model = bandModel(voice.data[0]!)
    expect(model.bands.length).toBeGreaterThan(0)
    expect(model.times.length).toBeGreaterThan(1)
    const x = render(voice, 60)
    const expected = fittedStrokes[name as keyof typeof KIT]
    for (const [i, t] of [0.001, 0.005, 0.02, 0.08, 0.16, 0.3].entries()) {
      expect(x[Math.min(x.length - 1, Math.round(t * 44_100))], `${t} s`).toBeCloseTo(
        expected[i]!,
        10,
      )
    }
  })
}

it('rendering another kit stroke keeps previously rendered audio unchanged', () => {
  const strike = (name: keyof typeof KIT, sr: number) => {
    const voice = KIT[name]
    const p = Object.fromEntries(
      Object.entries(voice.params).map(([key, spec]) => [key, spec.default]),
    )
    const n = Math.ceil(voice.seconds(p) * sr)
    return voice.render({ f: mtof(60), midi: 60, hold: 1, vel: 1, p, n, sr, rng: mulberry32(1) })
  }
  const first = strike('clap', 22_050)
  const copy = first.slice()
  strike('triangle', 48_000)
  strike('woodblock', 44_100)
  expect(first.every((value, i) => value === copy[i])).toBe(true)
})

it('repeated kit strokes use the current event noise', () => {
  const first = render(KIT.clap, 60, 1, 1, {}, 1)
  const next = render(KIT.clap, 60, 1, 1, {}, 2)
  const difference = Float64Array.from(first, (value, i) => value - next[i]!)
  expect(rms(difference)).toBeGreaterThan(0.01)
})
