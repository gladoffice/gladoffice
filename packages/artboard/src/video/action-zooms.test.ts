// SPDX-License-Identifier: Apache-2.0
// Where things happen in a screen recording (docs/spec/video.md, 15).
import { expect, it } from 'vitest'
import { WATCH, changeBetween, moved, zoomStops, type ActionMark } from './action-zooms'
import { ZOOM_MOVE } from './zoom-path'

const mark = (at: number, x: number, y: number, size = 0.02): ActionMark => ({
  at,
  box: [x, y, x + size, y + size],
})
const every = (from: number, to: number, step: number, of: (ms: number) => ActionMark) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => of(from + i * step))

it('typing in one place is one zoom, from its first change to a moment after the last', () => {
  const typing = every(3000, 8000, 500, (ms) => mark(ms, 0.2 + (ms - 3000) / 50_000, 0.4))
  expect(zoomStops(typing, 20_000)).toEqual([{ at: 3000, until: 9500, x: 26, y: 41, scale: 2 }])
  // it ends with the recording
  expect(zoomStops(typing, 9000)[0]!.until).toBe(9000)
})

it('a pointer that only passes gives no zoom', () => {
  const across = every(1000, 1500, 100, (ms) => mark(ms, (ms - 1000) / 600, 0.5))
  const there = every(1600, 4000, 100, (ms) => mark(ms, 0.95, 0.5, 0))
  const stops = zoomStops([...across, ...there], 20_000)
  expect(stops).toHaveLength(1)
  expect(stops[0]!.x).toBeGreaterThan(70)
})

it('one change by itself gives no zoom', () => {
  expect(zoomStops([mark(3000, 0.2, 0.2)], 20_000)).toEqual([])
  expect(zoomStops([mark(3000, 0.2, 0.2), mark(3500, 0.2, 0.2)], 20_000)).toEqual([])
})

it('a change of view ends the zoom', () => {
  const typing = every(1000, 4000, 500, (ms) => mark(ms, 0.2, 0.2))
  expect(zoomStops([...typing, { at: 4500 }], 20_000)).toMatchObject([{ at: 1000, until: 4500 }])
  // at once: there was no place yet
  expect(zoomStops([mark(1000, 0.2, 0.2), { at: 1500 }], 20_000)).toEqual([])
})

it('two places far apart are two stops the camera has time to reach', () => {
  const left = every(1000, 4000, 500, (ms) => mark(ms, 0.1, 0.1))
  const right = every(4500, 8000, 500, (ms) => mark(ms, 0.8, 0.8))
  const [a, b] = zoomStops([...left, ...right], 20_000)
  expect(b!.at - a!.until).toBeGreaterThanOrEqual(ZOOM_MOVE)
  expect(b).toMatchObject({ at: 4500, x: 81, y: 81 })
})

/** a grey frame with a white box, in px of the size compared at */
function frame(...boxes: [x: number, y: number, width: number, height: number][]) {
  const data = new Uint8ClampedArray(WATCH.width * WATCH.height * 4).fill(100)
  for (const [x, y, width, height] of boxes)
    for (let row = y; row < y + height; row++)
      data.fill(255, (row * WATCH.width + x) * 4, (row * WATCH.width + x + width) * 4)
  return data
}

it('a caret and a clock are nothing, a turned page is a change of view', () => {
  expect(changeBetween(frame(), frame(), 500)).toBeNull()
  expect(changeBetween(frame(), frame([50, 50, 1, 5]), 500)).toBeNull()
  expect(changeBetween(frame(), frame([0, 0, 320, 90]), 500)).toEqual({ at: 500 })
})

it('a page of thin text that scrolls is a change of view', () => {
  const lines = Array.from({ length: 17 }, (_, k): [number, number, number, number] => [
    20,
    5 + k * 10,
    280,
    1,
  ])
  expect(changeBetween(frame(), frame(...lines), 500)).toEqual({ at: 500 })
})

it('a screen with typing and a caret stands still, a film moves all over', () => {
  expect(moved(frame(), frame([80, 90, 16, 4], [200, 50, 1, 5]))).toBe(false)
  // a camera's picture: nearly every pixel is a little different each time
  const film = frame().map((v, i) => v + ((i >> 2) % 3) * 2)
  expect(moved(frame(), film)).toBe(true)
  expect(changeBetween(frame(), film, 500)).toBeNull()
})

it('the place of a change is where most of it is', () => {
  // typing, while a clock far away moves on
  const after = frame([80, 90, 16, 4], [310, 2, 2, 3])
  expect(changeBetween(frame(), after, 500)).toEqual({
    at: 500,
    box: [80 / 320, 90 / 180, 96 / 320, 94 / 180],
  })
})
