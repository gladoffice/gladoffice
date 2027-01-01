// SPDX-License-Identifier: Apache-2.0
// Zooms for a clip that was recorded elsewhere (docs/spec/video.md, 15, A clip recorded elsewhere).
import { expect, it } from 'vitest'
import { effectsOf } from '../animation/effects'
import { parseKeyframes } from '../animation/effects/keyframes'
import { createMedia } from '../media/media'
import type { MediaElement } from '../types'
import { createPage } from '../utils/factory'
import type { ActionMark } from './action-zooms'
import { zoomClip } from './clip-zooms'

function scene(over: Partial<MediaElement> = {}) {
  const el = {
    ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
    width: 1600,
    height: 900,
    duration: 60_000,
    ...over,
  } as MediaElement
  const page = Object.assign(createPage(), { elements: [el], advanceAfter: 20_000 })
  return { el, page }
}
/** typing for 4 s from `from` in the source, in the middle of the picture's top left quarter */
const typing = (from: number): ActionMark[] =>
  Array.from({ length: 9 }, (_, k) => ({ at: from + k * 500, box: [0.24, 0.24, 0.26, 0.26] }))
const first = (el: MediaElement) => {
  const step = effectsOf(el).at(-1)!
  return { at: step.at, duration: step.duration, kf: parseKeyframes(step.params!.kf)! }
}

it('the zooms of a trimmed, faster clip come when its picture is shown', () => {
  const { el, page } = scene({
    clip: { offset: 10_000, rate: 2 },
    time: { start: 3000, end: 15_000 },
  })
  // 4 s into the clip's own 10 s on: at twice the speed, 2 s after it starts
  expect(zoomClip(el, page, { marks: typing(14_000), aspect: 16 / 9 })).toBe(true)
  expect(first(el)).toMatchObject({ at: 3000 + 2000 - 800, duration: 800 + 2000 + 1500 + 800 })
})

it('what the clip does not show gives no zoom, and its zooms stay as they were', () => {
  const { el, page } = scene({ clip: { offset: 10_000 }, time: { start: 0, end: 5000 } })
  expect(zoomClip(el, page, { marks: typing(11_000), aspect: 16 / 9 })).toBe(true)
  const before = JSON.stringify(effectsOf(el))
  for (const marks of [typing(1000), typing(16_000), []])
    expect(zoomClip(el, page, { marks, aspect: 16 / 9 })).toBe(false)
  expect(JSON.stringify(effectsOf(el))).toBe(before)
})

it('a second time replaces the zooms and keeps the other effects', () => {
  const fade = { effect: 'fade', trigger: 'auto', duration: 300, delay: 0, order: 0 } as const
  const { el, page } = scene({ animations: [fade] })
  for (const from of [2000, 6000]) zoomClip(el, page, { marks: typing(from), aspect: 16 / 9 })
  expect(effectsOf(el).map(({ effect, at }) => [effect, at])).toEqual([
    ['fade', undefined],
    ['keyframes', 5200],
  ])
})

it('a place is where the picture lies in its box: with bars, filled or cropped', () => {
  const way = (over: Partial<MediaElement>, aspect: number) => {
    const { el, page } = scene(over)
    zoomClip(el, page, { marks: typing(2000), aspect })
    const { x, y } = first(el).kf[1]!
    // a place is kept to a tenth of a per cent
    return [x!, y!].map((px) => Math.round(px / 10) * 10 + 0)
  }
  // 25 % of the picture to the middle of the box, at twice its size
  expect(way({}, 16 / 9)).toEqual([800, 450])
  // a square picture, 900 px wide in the middle of its box: 25 % of it is at 35.9 %
  expect(way({}, 1)).toEqual([450, 450])
  // it fills the box, 1600 px high: 25 % is 6 % down
  expect(way({ fit: 'cover' }, 1)).toEqual([800, 450])
  // zoomed to its top left quarter, whose middle that is
  expect(way({ cropScale: 2, cropX: 0, cropY: 0 }, 16 / 9)).toEqual([0, 0])
})
