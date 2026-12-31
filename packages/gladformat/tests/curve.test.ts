// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { applyCurve, curveAt, curvePart, volumeCurveGain } from '../src/curve'

const points = [
  { at: 10, value: 0 },
  { at: 20, value: 10 },
  { at: 30, value: -10 },
]

it('a curve moves in a straight line and holds its ends', () => {
  expect([0, 10, 15, 20, 25, 30, 99].map((at) => curveAt(points, at))).toEqual([
    0, 0, 5, 10, 0, -10, -10,
  ])
})

it('a part of a curve has the values of the whole', () => {
  const part = curvePart(points, 15, 27)
  expect(part).toEqual([
    { at: 0, value: 5 },
    { at: 5, value: 10 },
    { at: 12, value: -4 },
  ])
  for (let at = 0; at <= 12; at++) expect(curveAt(part, at)).toBeCloseTo(curveAt(points, 15 + at))
})

it('applied to samples in blocks it gives what each place says', () => {
  const samples = new Float32Array(40).fill(1)
  for (const [a, b] of [
    [0, 13],
    [13, 40],
  ] as const)
    applyCurve(samples.subarray(a, b), points, a, (v) => v)
  samples.forEach((x, at) => expect(x).toBeCloseTo(curveAt(points, at), 5))
})

it('the lowest volume is silence', () => {
  expect(volumeCurveGain(-60)).toBe(0)
  expect(volumeCurveGain(0)).toBe(1)
  expect(volumeCurveGain(-20)).toBeCloseTo(0.1)
})
