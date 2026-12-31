// SPDX-License-Identifier: Apache-2.0
// The join of a loop (docs/spec/sound-effects.md, Loops): a beat may fall on it, a click may not.
import { expect, it } from 'vitest'
import { checkSound } from './measure'
import type { Sfx1Module } from './types'

const SECONDS = 4

/** what the check says of the join of a loop whose sample at `t` seconds is `at(t)` */
function seamErrors(at: (t: number) => number): string[] {
  const loop: Sfx1Module = {
    info: {
      id: 'test-loop',
      category: 'music',
      label: 'Test',
      file: 'test.wav',
      seconds: SECONDS,
      loop: true,
      tags: ['test', 'beat', 'loop'],
      author: 'Test',
    },
    recipe: (sr) => Float64Array.from({ length: SECONDS * sr }, (_, i) => at(i / sr)),
  }
  return checkSound(loop).errors.filter((error) => error.startsWith('loop seam'))
}

const tone = (t: number) => Math.sin(2 * Math.PI * 200 * t)
/** a stroke every half second, the first on the join, every other one louder */
const beat = (t: number) =>
  tone(t) * Math.exp(-(t % 0.5) / 0.25) * (Math.floor(t / 0.5) % 2 ? 1 : 0.8)

it('a beat loop whose first stroke falls on the join is seamless', () => {
  expect(seamErrors(beat)).toEqual([])
  // strokes all alike: the join is as loud a jump as every other
  expect(seamErrors((t) => tone(t) * Math.exp(-(t % 0.5) / 0.25))).toEqual([])
})

it('a level that jumps only at the join is refused', () => {
  // it swells by 10 dB, then starts again
  expect(seamErrors((t) => tone(t) * 10 ** ((t / SECONDS - 1) / 2))).toEqual(
    expect.arrayContaining([expect.stringContaining('the level jumps')]),
  )
})

it('a step in the waveform at the join is refused in a beat loop too', () => {
  expect(seamErrors((t) => beat(t) + (0.5 * t) / SECONDS)).toEqual([
    expect.stringContaining('(a click)'),
  ])
})
