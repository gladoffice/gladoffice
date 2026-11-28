// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { distance } from '../scripts/sfx-models/score'
import { distance as scoreNote } from '../tools/analyze/score'
import { distance as diagnoseNote } from '../tools/analyze/spectral-distance'
import { fft } from '../tools/analyze/dsp'

it('transforms a complex impulse in place', () => {
  const re = Float64Array.of(0, 1, 0, 0)
  const im = Float64Array.of(0, 1, 0, 0)
  fft(re, im)
  for (const [i, value] of [1, 1, -1, -1].entries()) expect(re[i]).toBeCloseTo(value, 14)
  for (const [i, value] of [1, -1, -1, 1].entries()) expect(im[i]).toBeCloseTo(value, 14)
})

it('scores two sound effects at different pitches', () => {
  const tone = (bin: number) =>
    Float64Array.from({ length: 1024 }, (_, i) => Math.cos((i * Math.PI * bin) / 512))
  const score = distance(tone(12), tone(5), 8000)
  expect(score.envelope).toBeCloseTo(5.586451262369411, 10)
  expect(score.mfcc).toBeCloseTo(22.728017589410666, 10)
  expect(score.texture).toBeCloseTo(5.527470278692818, 10)
})

it('scores a short render against the full reference with optional diagnostic padding', () => {
  const reference = Float64Array.from({ length: 4096 }, (_, i) => Math.sin(i / 24) * (1 - i / 4096))
  const render = reference.slice(0, 2048).map((v, i) => v + Math.cos(i / 10) * 0.2)
  for (const score of [scoreNote(render, reference), diagnoseNote(render, reference)]) {
    expect(score.envelope).toBeCloseTo(12.0366427134492, 10)
    expect(score.mfcc).toBeCloseTo(47.3008933189055, 10)
  }
  const padded = diagnoseNote(render, reference, 3, true)
  expect(padded.envelope).toBeCloseTo(12.9605091410331, 10)
  expect(padded.mfcc).toBeCloseTo(48.8003440881888, 10)
})
