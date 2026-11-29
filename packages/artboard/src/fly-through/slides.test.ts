// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import type { FlyThrough } from '../types-fly-through'
import { kind } from './canvas/index'
import { flyThroughStill } from './still'
import { canvasOf, sceneryOnly, slidesOf } from './slides'
import { flyThroughTrack } from './track'

const frame = { width: 320, height: 180 }
const refs = [{ id: 'a' }, { id: 'b' }]

it('a fly-through without slides draws exactly as before', async () => {
  const flyThrough: FlyThrough = { kind: 'canvas', plane: '#ffcc00' }
  const track = flyThroughTrack(flyThrough, refs, frame)
  const before = await kind.still(flyThrough, track, 0.5, frame)
  expect(await flyThroughStill({ flyThrough, stops: refs, t: 0.5, mode: 'still' }, frame)).toBe(
    before,
  )
  expect(track.scenery).toBeUndefined()
})

it("slidesOf reads the canvas kind's canvas as the scene and keeps an unknown name as the scene", () => {
  const canvas: FlyThrough = { kind: 'canvas', slides: 'canvas' }
  const future: FlyThrough = { kind: 'road', theme: 'night', slides: 'future' }
  expect(slidesOf(canvas)).toBe('scene')
  expect(canvasOf(canvas)).toBe(canvas)
  expect(slidesOf(future)).toBe('scene')
  expect(future.slides).toBe('future')
  expect(sceneryOnly(future)).toBe(false)
  expect(sceneryOnly({ ...canvas, slides: 'flat' })).toBe(true)
})

it('canvasOf sees the fly-through as a transparent canvas sharing its stops', () => {
  const road: FlyThrough = {
    kind: 'road',
    theme: 'night',
    slides: 'canvas',
    stops: { b: { reveal: true } },
    boards: { b: { x: 800, y: 400 } },
    layers: [{ colors: ['red'] }],
    assets: { sun: '<svg/>' },
  }
  const foreground = canvasOf(road)!
  expect(foreground).toEqual({
    kind: 'canvas',
    plane: 'transparent',
    stops: road.stops,
    boards: road.boards,
  })
  expect(foreground.stops).toBe(road.stops)
  road.boards = { a: { x: 60, y: 40 } }
  expect(foreground.boards).toBe(road.boards)
  expect(canvasOf(road)).toBe(foreground)
  expect(sceneryOnly(road)).toBe(true)
  expect(sceneryOnly(foreground)).toBe(false)
})
