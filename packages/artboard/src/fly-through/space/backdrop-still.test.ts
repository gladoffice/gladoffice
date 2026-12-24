// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The space engine's PNG stills under a backdrop layer (docs/spec/fly-through.md, 12.3): the
// light field clears the canvas it draws on, yet the still (every video frame) keeps the sky.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flyThroughPicture } from '../../export/video/fly-through-picture'
import type { FlyThroughBackLayer, RoadFlyThrough, SpaceFlyThrough } from '../../types-fly-through'
import { flyThroughTrack } from '../track'
import * as part from '../layers/part'
import { setLayersPart } from '../layers/hook'
import { kind as road } from '../road/index'
import { kind as space } from './index'
// every theme, as the app's kind loader gives the editor (../load)
import '../road/themes'

/** the light field as `drawField` documents it: the canvas cleared, then its light */
vi.mock('../../lightfield/draw', () => ({
  drawField: (ctx: CanvasRenderingContext2D, _f: unknown, _ms: number, w: number, h: number) => {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = 'light'
    ctx.fillRect(0, 0, w, h)
  },
}))

setLayersPart(part)

/** what each canvas shows, back to front: a fill's colour, or a gradient's first stop */
const shown = new WeakMap<object, string[]>()
const paintOf = (canvas: object) => {
  let p = shown.get(canvas)
  if (!p) shown.set(canvas, (p = []))
  return p
}

/** a 2D context that keeps what is filled, cleared and laid over, and takes every other call */
function fakeContext(canvas: HTMLCanvasElement) {
  let fill: unknown = ''
  const own: Record<string, unknown> = {
    canvas,
    clearRect: () => void (paintOf(canvas).length = 0),
    fillRect: () =>
      paintOf(canvas).push(typeof fill === 'string' ? fill : (fill as { first: string }).first),
    drawImage: (img: object) => {
      if (shown.has(img)) paintOf(canvas).push(...paintOf(img))
    },
    createLinearGradient: () => {
      const g = { first: '', addColorStop: (_at: number, c: string) => void (g.first ||= c) }
      return g
    },
    // a landscape's clouds and lights
    createRadialGradient: () => ({ first: 'glow', addColorStop: () => {} }),
  }
  return new Proxy(own, {
    get: (t, key) => (key in t ? t[key as string] : key === 'fillStyle' ? fill : () => {}),
    set: (_t, key, value) => {
      if (key === 'fillStyle') fill = value
      return true
    },
  })
}

beforeEach(() => {
  const contexts = new WeakMap<object, unknown>()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    if (!contexts.has(this)) contexts.set(this, fakeContext(this))
    return contexts.get(this) as CanvasRenderingContext2D
  })
  // the still's PNG: what its canvas shows
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return JSON.stringify(paintOf(this))
  })
})
afterEach(() => vi.restoreAllMocks())

const SKY: FlyThroughBackLayer = { colors: ['#8ec9ee', '#e6f4ea'], depth: 0 }
const refs = ['a', 'b', 'c'].map((id) => ({ id }))
const FRAME = { width: 1280, height: 720 }

describe('a space engine still under a backdrop layer', () => {
  it('a road still keeps its backdrop under the light field', async () => {
    const flyThrough: RoadFlyThrough = { kind: 'road', theme: 'sunset', layers: [SKY] }
    const track = flyThroughTrack(flyThrough, refs, FRAME)
    const png = JSON.parse(await road.still(flyThrough, track, 0.5, FRAME)) as string[]
    expect(png[0]).toBe('#8ec9ee')
    expect(png).toContain('light')
  })

  it('a road still draws a sky layer under its scenery and leaves out a ground layer', async () => {
    const ground: FlyThroughBackLayer = { colors: ['#00ff00'], depth: 0.5 }
    const flyThrough: RoadFlyThrough = { kind: 'road', theme: 'sunset', layers: [SKY, ground] }
    const track = flyThroughTrack(flyThrough, refs, FRAME)
    const png = JSON.parse(await road.still(flyThrough, track, 0.5, FRAME)) as string[]
    expect(png[0]).toBe('#8ec9ee')
    expect(png).toContain('light')
    expect(png).not.toContain('#00ff00')
    // a landscape's own sky gives way to the sky layer; its ground stays
    const circuit: RoadFlyThrough = { kind: 'road', theme: 'circuit', layers: [SKY] }
    const lap = flyThroughTrack(circuit, refs, FRAME)
    const shot = JSON.parse(await road.still(circuit, lap, 0.5, FRAME)) as string[]
    expect(shot[0]).toBe('#8ec9ee')
    expect(shot).not.toContain('#2f7bd6')
  })

  it('a space still keeps its backdrop under the light field', async () => {
    const flyThrough: SpaceFlyThrough = {
      kind: 'space',
      environment: { theme: 'night' },
      layers: [SKY],
    }
    const track = flyThroughTrack(flyThrough, refs, FRAME)
    const png = JSON.parse(await space.still(flyThrough, track, 0.5, FRAME)) as string[]
    expect(png[0]).toBe('#8ec9ee')
    expect(png).toContain('light')
  })
})

it('a video frame keeps the road sky under the foreground canvas still', async ({
  onTestFinished,
}) => {
  const png = 'data:image/png;base64,'
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return png + btoa(JSON.stringify(paintOf(this)))
  })
  const images: string[] = []
  vi.stubGlobal(
    'Image',
    class {
      src = ''
      async decode() {
        images.push(this.src)
      }
    },
  )
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({})),
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const flyThrough: RoadFlyThrough = {
    kind: 'road',
    theme: 'sunset',
    layers: [SKY],
    slides: 'canvas',
    card: { fill: '#f1ba92' },
  }
  const track = flyThroughTrack(flyThrough, refs, FRAME)
  await flyThroughPicture({ flyThrough, track }, 0.25, 0.5)
  await flyThroughPicture({ flyThrough, track }, 0.75, 0.5)
  expect(images).toHaveLength(2)
  const svg = (url: string) => decodeURIComponent(url.slice(url.indexOf(',') + 1))
  const layers = (url: string) => [...svg(url).matchAll(/<image href="([^"]+)"/g)].map((m) => m[1]!)
  const [world, front] = layers(images[0]!)
  expect(world).toMatch(/^data:image\/png/)
  expect(JSON.parse(atob(world!.slice(png.length)))[0]).toBe('#8ec9ee')
  expect(svg(front!)).toContain('#f1ba92')
  expect(layers(images[1]!)[1]).not.toBe(front)
})
