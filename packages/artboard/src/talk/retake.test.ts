// SPDX-License-Identifier: Apache-2.0
// A slide of a talk recorded again (docs/spec/editors/design-slide-tools.md, Record a talk).
import { expect, it } from 'vitest'
import type { TalkRecording } from '../types-show'
import { shownAt, withRetake } from './retake'

const clip = (name: string, at: number, duration: number) => ({ src: `data:${name}`, at, duration })
const talk = (): TalkRecording => ({
  duration: 9000,
  voice: [clip('a', 0, 2030), clip('b', 2030, 3000), clip('c', 5030, 3970)],
  camera: {
    corner: 'top-left',
    clips: [clip('A', 40, 2000), clip('B', 2040, 3000), clip('C', 5040, 3960)],
  },
  slides: [
    { page: 'a', at: 0, clicks: [1000] },
    { page: 'b', at: 2000, clicks: [3000] },
    { page: 'c', at: 5000, on: [{ at: 6000, id: 'x' }], clicks: [7000] },
  ],
  screens: [{ at: 1500, end: 6000, color: 'black' }],
  ink: [
    { page: 'a', at: 500, end: 600, d: 'M0 0' },
    { page: 'b', at: 2500, end: 2600, d: 'M1 1' },
    { page: 'c', at: 5500, end: 5600, gone: 7000, d: 'M2 2' },
  ],
  laser: [
    [
      [1900, 1, 1],
      [2100, 2, 2],
      [5100, 3, 3],
    ],
  ],
})
const again: TalkRecording = {
  duration: 1000,
  voice: [clip('new', 20, 980)],
  camera: { clips: [clip('New', 30, 970)] },
  slides: [{ page: 'b', at: 0, clicks: [400] }],
  ink: [{ page: 'b', at: 100, end: 200, gone: 300, d: 'M3 3' }],
}

it('a slide recorded again replaces its first time on show and moves what follows', () => {
  const old = talk()
  const made = withRetake(old, 1, again)
  expect(made).toEqual({
    duration: 7000,
    voice: [clip('a', 0, 2000), clip('new', 2020, 980), clip('c', 3030, 3970)],
    camera: {
      corner: 'top-left',
      clips: [clip('A', 40, 1960), clip('New', 2030, 970), clip('C', 3040, 3960)],
    },
    slides: [
      { page: 'a', at: 0, clicks: [1000] },
      { page: 'b', at: 2000, clicks: [2400] },
      { page: 'c', at: 3000, on: [{ at: 4000, id: 'x' }], clicks: [5000] },
    ],
    screens: [
      { at: 1500, end: 2000, color: 'black' },
      { at: 3000, end: 4000, color: 'black' },
    ],
    ink: [
      { page: 'a', at: 500, end: 600, d: 'M0 0' },
      { page: 'c', at: 3500, end: 3600, gone: 5000, d: 'M2 2' },
      { page: 'b', at: 2100, end: 2200, gone: 2300, d: 'M3 3' },
    ],
    laser: [[[1900, 1, 1]], [[3100, 3, 3]]],
  })
  expect(old).toEqual(talk())
})

it('nothing of the replaced clips is kept', () => {
  const old = talk()
  // the slide before was passed over, so its clip holds this slide's sound
  old.slides[1]!.at = 100
  old.voice = [clip('ab', 0, 5030), clip('c', 5030, 3970)]
  const { camera: _none, ...silent } = again
  const made = withRetake(old, 1, silent)
  expect(made.voice!.map((c) => c.src)).toEqual(['data:new', 'data:c'])
  // recorded without the camera, the slide has no picture
  expect(withRetake(talk(), 1, silent).camera!.clips.map((c) => c.src)).toEqual([
    'data:A',
    'data:C',
  ])
})

it('the time a slide was on show for a scene is the one recorded again', () => {
  const slides = [
    { page: 'a', at: 0 },
    { page: 'b', at: 300 },
    { page: 'a', at: 2000 },
  ]
  const recording = { duration: 5000, slides }
  expect([shownAt(recording, 'a'), shownAt(recording, 'b'), shownAt(recording, 'c')]).toEqual([
    2, 1, -1,
  ])
})
