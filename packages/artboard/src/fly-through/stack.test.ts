// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it } from 'vitest'
import type { FlyThrough } from '../types-fly-through'
import { moveDuration, moveT } from './driver'
import { loadFlyThroughStack } from './load-art'
import { canvasOf } from './slides'
import { flyThroughTrack, jumpTrack } from './track'

const refs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const frame = { width: 800, height: 450, mode: 'show', reduced: false, light: false } as const

it("the stack draws the world and the canvas at one t, the canvas in front, and lays the slides out by the canvas's planes", async () => {
  const ft: FlyThrough = { kind: 'strip', theme: 'meadow', slides: 'canvas' }
  const track = flyThroughTrack(ft, refs, frame)
  const host = document.createElement('div')
  const stack = await loadFlyThroughStack('strip', 'canvas')
  const layer = stack.mount(host, ft, track, frame)
  await layer.ready
  const [world, canvas] = Array.from(host.children)
  expect(world?.querySelector('svg')).not.toBeNull()
  const card = canvas!.querySelector<HTMLElement>('[data-board="0"]')!
  const worldAtRest = world!.innerHTML
  const canvasAtRest = card.style.transform
  const jump = jumpTrack(track, 0, 2)
  layer.draw(0.5, true, jump)
  expect(world!.innerHTML).not.toBe(worldAtRest)
  expect(card.style.transform).not.toBe(canvasAtRest)
  expect(stack.planes(jump, 0.5).map(({ index }) => index)).toEqual(expect.arrayContaining([0, 1]))
  expect(stack.planeTrack!(jump).jump).toBeUndefined()
  layer.destroy()
  expect(host.children).toHaveLength(0)
})

it("the canvas's track times its moves as the world's", () => {
  const ft: FlyThrough = {
    kind: 'strip',
    theme: 'meadow',
    slides: 'canvas',
    stops: { b: { duration: 300 }, c: { duration: 700 } },
  }
  const world = flyThroughTrack(ft, refs, frame)
  const canvas = flyThroughTrack(canvasOf(ft)!, refs, frame)
  expect(canvas.stops.map(({ at }) => at)).toEqual([0, 1, 2])
  expect(canvas.timing).toBe('strip')
  expect(moveDuration(canvas, 0, 2)).toBe(moveDuration(world, 0, 2))
  expect(moveT(canvas, 2, 0, 400)).toBe(moveT(world, 2, 0, 400))
  const model: FlyThrough = {
    kind: 'model',
    src: '',
    bounds: { center: [0, 0, 0], radius: 1 },
    slides: 'canvas',
  }
  const front = flyThroughTrack(canvasOf(model)!, refs, frame)
  expect(front.stops[1]).toMatchObject({ duration: 1400, ease: 'settle' })
})
