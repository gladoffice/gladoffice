// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { KIT } from '../../src/synth/instruments/kit'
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

it('clap spread separates the individual hand contacts', () => {
  const x = render(KIT.clap, 60, 1, 1, { spread: 0.02 })
  expect(rmsAt(x, 0.02, 0.024)).toBeGreaterThan(3 * rmsAt(x, 0.014, 0.018))
  expect(rmsAt(x, 0.04, 0.044)).toBeGreaterThan(3 * rmsAt(x, 0.034, 0.038))
})

it('shaker grains swell before they fall', () => {
  const x = render(KIT.shaker, 60, 1, 1, { attack: 0.08 })
  expect(rmsAt(x, 0.06, 0.08)).toBeGreaterThan(3 * rmsAt(x, 0.005, 0.02))
  expect(rmsAt(x, 0.06, 0.08)).toBeGreaterThan(3 * rmsAt(x, 0.16, 0.18))
})

it('tambourine stroke adds audible jingle contacts', () => {
  const two = render(KIT.tambourine, 60, 1, 1, { stroke: 2, spread: 0.04 })
  const five = render(KIT.tambourine, 60, 1, 1, { stroke: 5, spread: 0.04 })
  expect(rmsAt(five, 0.12, 0.124)).toBeGreaterThan(1.3 * rmsAt(two, 0.12, 0.124))
})

it('every kit strike finishes independently of the score note length', () => {
  for (const voice of Object.values(KIT)) {
    const short = render(voice, 60, 0.01)
    const long = render(voice, 60, 8)
    expect(short.length).toBe(long.length)
    expect(short.every((value, i) => value === long[i])).toBe(true)
  }
})
