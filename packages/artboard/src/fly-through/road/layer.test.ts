// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RoadFlyThrough } from '../../types-fly-through'
import type { FlyThroughFrame } from '../kind'
import { flyThroughTrack } from '../track'
import { setFlyThroughFaces } from '../faces'
import { kind } from './index'
import * as props from './landscape-props'
// every theme, as the app's kind loader gives the editor (../load)
import './themes'

/** the light field's drawings (the scenery's cameras), recorded instead of drawn */
const drawn = vi.hoisted(() => [] as { z: number; layers: number; w: number; h: number }[])
vi.mock('../../lightfield/draw', () => ({
  drawField: (
    _ctx: unknown,
    field: { camera: { z: number }; layers: unknown[] },
    _ms: number,
    w: number,
    h: number,
  ) => drawn.push({ z: field.camera.z, layers: field.layers.length, w, h }),
}))

/** a 2D context that takes every call and remembers the pictures drawn */
let images: unknown[] = []
const ctx = new Proxy(
  {},
  {
    get: (_t, key) =>
      key === 'drawImage'
        ? (img: unknown) => images.push(img)
        : key === 'createLinearGradient' || key === 'createRadialGradient'
          ? () => ({ addColorStop() {} })
          : () => {},
    set: () => true,
  },
)

const flyThrough: RoadFlyThrough = { kind: 'road', theme: 'night' }
const refs = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))
const frame = (over: Partial<FlyThroughFrame> = {}): FlyThroughFrame => ({
  width: 1600,
  height: 900,
  mode: 'show',
  reduced: false,
  light: false,
  ...over,
})

beforeEach(() => {
  drawn.length = 0
  images = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  )
  // pictures load at once
  vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function (
    this: HTMLImageElement,
  ) {
    queueMicrotask(() => this.onload?.(new Event('load')))
  })
})
afterEach(() => vi.restoreAllMocks())

describe('depth road layer', () => {
  it('draws one canvas the frame’s size, at most 2048 a side, with the road’s camera', async () => {
    const host = document.createElement('div')
    const track = flyThroughTrack(flyThrough, refs, { width: 1600, height: 900 })
    vi.stubGlobal('devicePixelRatio', 2)
    const layer = kind.mount(host, flyThrough, track, frame())
    await layer.ready
    const canvas = host.querySelector('canvas')!
    expect(canvas.style.pointerEvents).toBe('none')
    expect([canvas.width, canvas.height]).toEqual([2048, 1152])
    layer.draw(0)
    layer.draw(1)
    expect(drawn.map((d) => Math.round(d.z))).toEqual([1407, 1407 - 3000])
    layer.destroy()
    expect(host.querySelector('canvas')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('in edit mode draws the next three slides ahead as pictures, the light mode only the next', async () => {
    const track = flyThroughTrack(flyThrough, refs, { width: 1600, height: 900 })
    for (const light of [false, true]) {
      images = []
      const host = document.createElement('div')
      const layer = kind.mount(host, flyThrough, track, frame({ mode: 'edit', light }))
      const asked: number[] = []
      setFlyThroughFaces(layer, async (i) => (asked.push(i), `data:image/png;base64,${i}`))
      await layer.ready
      layer.draw(1)
      await vi.waitFor(() => expect(images.length).toBeGreaterThan(0))
      expect(asked).toEqual(light ? [2] : [2, 3, 4])
      layer.destroy()
    }
    // show mode draws no billboards: the host lays the slides out by planes
    const host = document.createElement('div')
    const layer = kind.mount(host, flyThrough, track, frame())
    const asked: number[] = []
    setFlyThroughFaces(layer, async (i) => (asked.push(i), null))
    await layer.ready
    layer.draw(1)
    expect(asked).toEqual([])
  })

  it('a still is a PNG of the canvas, cached for the same fly-through, t and size', async () => {
    const track = flyThroughTrack(flyThrough, refs, { width: 1600, height: 900 })
    const toDataURL = vi
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,AAAA')
    const a = await kind.still(flyThrough, track, 1.5, { width: 320, height: 180 })
    const b = await kind.still({ ...flyThrough }, track, 1.5, { width: 320, height: 180 })
    expect(a).toBe('data:image/png;base64,AAAA')
    expect(b).toBe(a)
    expect(toDataURL).toHaveBeenCalledTimes(1)
    // drawn at the still's size
    expect(drawn.at(-1)).toMatchObject({ w: 320, h: 180 })
  })
})

it('a scenery road draws no billboards, posts or faces', async () => {
  const host = document.createElement('div')
  const callbacks = vi.fn(async () => 'data:image/png;base64,AA')
  const scene = { ...flyThrough, theme: 'circuit' }
  const scenery = { ...scene, slides: 'flat' }
  const posts = vi.spyOn(props, 'drawPosts')
  const start = vi.spyOn(props, 'drawStartLights')
  const finish = vi.spyOn(props, 'drawFinish')
  const layer = kind.mount(
    host,
    scenery,
    flyThroughTrack(scenery, refs, frame()),
    frame({ mode: 'edit' }),
  )
  setFlyThroughFaces(layer, callbacks)
  await layer.ready
  layer.draw(0)
  layer.draw(1)
  expect(drawn.map(({ z }) => Math.round(z))).toEqual([1407, 1407 - 3000])
  expect(callbacks).not.toHaveBeenCalled()
  expect(images).toEqual([])
  expect(posts).not.toHaveBeenCalled()
  expect(start).not.toHaveBeenCalled()
  expect(finish).not.toHaveBeenCalled()
  layer.update(scene, flyThroughTrack(scene, refs, frame()))
  expect(posts).toHaveBeenCalled()
  expect(start).toHaveBeenCalled()
  expect(finish).toHaveBeenCalled()
  const track = flyThroughTrack(scenery, refs, frame())
  expect(kind.planes(track, 0.5)).toEqual([])
  layer.destroy()
})
