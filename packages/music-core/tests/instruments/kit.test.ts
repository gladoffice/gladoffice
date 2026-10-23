// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { KIT } from '../../src/synth/instruments/kit'
import { cents, checkFamily, pitchOf, render, rmsAt } from './family'

checkFamily('kit', KIT, { budget: 20 })

it('toms pitch sets the measured pitch within 25 cents with bend disabled', () => {
  let worst = 0
  for (const pitch of [55, 80, 110, 180, 260]) {
    const x = render(KIT.toms, 60, 1, 1, { pitch, bend: 0 })
    const error = Math.abs(cents(pitchOf(x.subarray(4410), pitch), pitch))
    worst = Math.max(worst, error)
    expect(error, `${pitch} Hz`).toBeLessThan(25)
  }
  console.log(`toms: worst pitch error ${worst.toFixed(2)} cents`)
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
