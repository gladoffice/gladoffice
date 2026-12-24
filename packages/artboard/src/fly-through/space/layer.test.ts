// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SpaceFlyThrough } from '../../types-fly-through'
import type { FlyThroughFrame } from '../kind'
import { flyThroughTrack } from '../track'
import { setFlyThroughFaces } from '../faces'
import { kind } from './index'
// every theme, as the app's kind loader gives the editor (../load)
import '../road/themes'

/** the light field's drawings (their cameras), recorded instead of drawn */
const drawn = vi.hoisted(() => [] as { z: number; w: number; h: number }[])
vi.mock('../../lightfield/draw', () => ({
  drawField: (_ctx: unknown, field: { camera: { z: number } }, _ms: number, w: number, h: number) =>
    drawn.push({ z: field.camera.z, w, h }),
}))

const ctx = new Proxy(
  {},
  {
    get: (_t, key) => (key === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}),
    set: () => true,
  },
)

const flyThrough: SpaceFlyThrough = { kind: 'space', environment: { theme: 'night' } }
const refs = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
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
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  )
})
afterEach(() => vi.restoreAllMocks())

describe('space layer', () => {
  it('a space of boards and a light field draws without three.js, with the space camera', async () => {
    const host = document.createElement('div')
    const track = flyThroughTrack(flyThrough, refs, { width: 1600, height: 900 })
    const layer = kind.mount(host, flyThrough, track, frame())
    await layer.ready
    layer.draw(0)
    layer.draw(1)
    // the camera frames each board in turn: 3000 units apart along −z
    expect(drawn.map((d) => Math.round(d.z))).toEqual([1407, 1407 - 3000])
    // no WebGL canvas, and nothing of three.js was asked for
    expect(host.querySelectorAll('canvas')).toHaveLength(1)
    layer.destroy()
    expect(host.children).toHaveLength(0)
  })

  it('without an environment it draws nothing but stays transparent', async () => {
    const bare: SpaceFlyThrough = { kind: 'space' }
    const host = document.createElement('div')
    const layer = kind.mount(host, bare, flyThroughTrack(bare, refs, frame()), frame())
    await layer.ready
    layer.draw(0)
    expect(drawn).toEqual([])
  })

  it('in edit mode shows the other boards in view as pictures, the light mode at most two', async () => {
    const track = flyThroughTrack(flyThrough, refs, { width: 1600, height: 900 })
    for (const light of [false, true]) {
      const host = document.createElement('div')
      const layer = kind.mount(host, flyThrough, track, frame({ mode: 'edit', light }))
      const asked: number[] = []
      setFlyThroughFaces(layer, async (i) => (asked.push(i), `data:image/png;base64,${i}`))
      await layer.ready
      layer.draw(0)
      const shown = () => host.querySelectorAll('img')
      await vi.waitFor(() => expect(shown().length).toBe(light ? 2 : 3))
      // the farther behind, the nearer in front
      expect(shown()[0]!.style.transform).toMatch(/^perspective\(/)
      expect(asked).not.toContain(0)
      layer.destroy()
    }
    // show mode draws no boards: the host lays the slides out by planes
    const host = document.createElement('div')
    const layer = kind.mount(host, flyThrough, track, frame())
    const asked: number[] = []
    setFlyThroughFaces(layer, async (i) => (asked.push(i), null))
    await layer.ready
    layer.draw(0)
    expect(asked).toEqual([])
  })

  it('a space board draws a card only when its stop sets a shape', async () => {
    const shaped: SpaceFlyThrough = {
      ...flyThrough,
      stops: { a: { shape: 'circle' }, b: { shape: 'none' }, c: { shape: 'rect' } },
    }
    const track = flyThroughTrack(shaped, refs, { width: 1600, height: 900 })
    const host = document.createElement('div')
    const layer = kind.mount(host, shaped, track, frame())
    await layer.ready
    const cards = (root = host) => [...root.querySelectorAll<HTMLElement>('[data-board-card]')]
    layer.draw(0)
    // at the first stop: its circle through the frame's corners
    const circle = cards().find((el) => el.dataset.boardCard === 'circle')!
    expect(parseFloat(circle.style.width)).toBeCloseTo(Math.hypot(1600, 900))
    // the second sets none: never a card of its own
    for (const t of [0, 1, 2]) {
      layer.draw(t)
      expect(cards().map((el) => el.dataset.boardCard)).not.toContain('none')
    }
    layer.draw(2)
    expect(cards().map((el) => el.dataset.boardCard)).toContain('rect')
    // a fly-through without shapes draws no card
    const plain = document.createElement('div')
    const bare = kind.mount(
      plain,
      flyThrough,
      flyThroughTrack(flyThrough, refs, { width: 1600, height: 900 }),
      frame(),
    )
    await bare.ready
    bare.draw(0)
    expect(cards(plain)).toEqual([])
  })

  it('a still is a PNG drawn at its size', async () => {
    const track = flyThroughTrack(flyThrough, refs, { width: 1600, height: 900 })
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA')
    expect(await kind.still(flyThrough, track, 1.5, { width: 320, height: 180 })).toBe(
      'data:image/png;base64,AA',
    )
    expect(drawn.at(-1)).toMatchObject({ w: 320, h: 180 })
  })
})

it('a scenery space draws no board cards', async () => {
  const scenery: SpaceFlyThrough = {
    ...flyThrough,
    slides: 'canvas',
    stops: { a: { shape: 'circle' }, b: { shape: 'rect' } },
  }
  const host = document.createElement('div')
  const track = flyThroughTrack(scenery, refs, frame())
  const layer = kind.mount(host, scenery, track, frame({ mode: 'edit' }))
  const faces = vi.fn(async () => 'data:image/png;base64,AA')
  setFlyThroughFaces(layer, faces)
  await layer.ready
  layer.draw(0)
  layer.draw(1)
  expect(drawn.map(({ z }) => Math.round(z))).toEqual([1407, 1407 - 3000])
  expect(host.querySelector('[data-board-card], img')).toBeNull()
  expect(faces).not.toHaveBeenCalled()
  layer.destroy()
})
