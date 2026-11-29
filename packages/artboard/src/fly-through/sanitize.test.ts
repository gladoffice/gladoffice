// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { safeFlyThroughSvg, sanitizeFlyThrough } from './sanitize'

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#3a5"/></svg>'
// a GLB with an empty JSON chunk `{}` padded to 4 bytes
const glb = () => {
  const json = new TextEncoder().encode('{}  ')
  const bytes = new Uint8Array(20 + json.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, bytes.length, true)
  view.setUint32(12, json.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  bytes.set(json, 20)
  return 'data:model/gltf-binary;base64,' + btoa(String.fromCharCode(...bytes))
}

describe('sanitizeFlyThrough', () => {
  it('sanitizeFlyThrough clamps numbers, drops unknown kinds, stray stops, foreign assets and outside references', () => {
    expect(sanitizeFlyThrough({ kind: 'carousel', theme: 'x' })).toBeNull()
    expect(sanitizeFlyThrough(null)).toBeNull()
    expect(sanitizeFlyThrough({ kind: 'strip' })).toBeNull() // no theme

    const strip = sanitizeFlyThrough(
      {
        kind: 'strip',
        theme: 'meadow',
        ground: 2,
        scale: 3.6,
        seed: -7.2,
        stops: {
          a: { gap: -5, duration: 50, ease: 'no pe', bend: 3, poster: 'https://x/y.png', zzz: 1 },
          gone: { gap: 10 },
        },
        hero: {
          asset: 'hero',
          height: 1e9,
          frames: { idle: { body: [1, 0, 0, 1, 0, 0], arm: [1] } },
        },
        items: [
          { id: 'i1', stop: 'a', dx: 10, role: 'coin', asset: 'coin', y: 40 },
          { id: 'i2', stop: 'gone', dx: 0, role: 'block' },
          { id: 'i3', stop: 'a', dx: 'x', role: 'block' },
          { id: 'i4', stop: 'a', dx: 0, role: 'lava' },
          { id: 'i5', stop: 'a', dx: 0, role: 'prop', layer: 'front', asset: 'evil', w: -4 },
        ],
        assets: {
          coin: SVG,
          hero: SVG,
          evil: '<svg><script>alert(1)</script></svg>',
          far: '<svg><image href="https://example.com/a.png"/></svg>',
          handler: '<svg onload="x()"></svg>',
        },
      },
      [{ id: 'a' }],
    )!
    expect(strip.kind).toBe('strip')
    if (strip.kind !== 'strip') return
    expect(strip.ground).toBe(0.95)
    expect(strip.scale).toBe(4)
    expect(strip.seed).toBe(7)
    expect(Object.keys(strip.stops!)).toEqual(['a'])
    expect(strip.stops!.a).toEqual({ gap: 0, duration: 300, bend: 1 })
    expect(Object.keys(strip.assets!).sort()).toEqual(['coin', 'hero'])
    expect(strip.hero).toEqual({
      asset: 'hero',
      height: 5000,
      frames: { idle: { body: [1, 0, 0, 1, 0, 0] } },
    })
    expect(strip.items!.map((i) => i.id)).toEqual(['i1', 'i5'])
    // an asset that is not in `assets` falls back to the theme's piece; a bad size is dropped
    expect(strip.items![1]).toEqual({ id: 'i5', stop: 'a', dx: 0, role: 'prop', layer: 'front' })

    // over 400 items: the rest are dropped
    const many = sanitizeFlyThrough({
      kind: 'strip',
      theme: 'meadow',
      items: Array.from({ length: 450 }, (_, i) => ({
        id: `c${i}`,
        stop: 's',
        dx: i,
        role: 'coin',
      })),
    })!
    expect(many.kind === 'strip' && many.items!.length).toBe(400)

    expect(sanitizeFlyThrough({ kind: 'model', src: 'https://x/y.glb', bounds: {} })).toBeNull()
    const model = sanitizeFlyThrough({
      kind: 'model',
      src: glb(),
      bounds: { center: [0, 0], radius: 1 },
      stops: {
        a: {
          motion: 'spin',
          pose: { x: 1, y: 2, size: -3, rx: 0, ry: 0, rz: 9999 },
          poster: 'data:image/png;base64,AAAA',
          posterOf: 'k',
        },
        b: { motion: 'wobble', pose: { x: 'no' } },
      },
    })!
    expect(model.kind === 'model' && model.bounds).toEqual({ center: [0, 0, 0], radius: 1 })
    expect(model.stops!.a).toEqual({
      motion: 'spin',
      pose: { x: 1, y: 2, size: 1, rx: 0, ry: 0, rz: 3600 },
      poster: 'data:image/png;base64,AAAA',
      posterOf: 'k',
    })
    expect(model.stops!.b).toEqual({})

    const road = sanitizeFlyThrough({
      kind: 'road',
      theme: 'neon',
      field: { layers: [] },
      width: -1,
    })!
    expect(road).toEqual({ kind: 'road', theme: 'neon' })
  })

  it("sanitizeFlyThrough keeps a road's rise and foreground and drops unknown ones", () => {
    const road = {
      kind: 'road',
      theme: 'snow',
      stops: { a: { rise: 3500 }, b: { rise: -4100 }, c: { rise: 0 }, d: { rise: '40' } },
    }
    expect(sanitizeFlyThrough({ ...road, foreground: 'skis' })).toEqual({
      ...road,
      stops: { a: { rise: 3000 }, b: { rise: -3000 }, c: { rise: 0 }, d: {} },
      foreground: 'skis',
    })
    for (const foreground of ['car', null])
      expect(sanitizeFlyThrough({ ...road, foreground })).toMatchObject({ foreground })
    expect(sanitizeFlyThrough({ ...road, foreground: 'bike' })).not.toHaveProperty('foreground')
    expect(
      sanitizeFlyThrough({ kind: 'strip', theme: 'meadow', stops: { a: { rise: 42 } } }),
    ).toMatchObject({ stops: { a: { rise: 42 } } })
  })

  it('an SVG asset passes only without script, handlers or outside references', () => {
    expect(safeFlyThroughSvg(SVG)).toBe(true)
    expect(
      safeFlyThroughSvg('<svg><use href="#a"/><image href="data:image/png;base64,AA"/></svg>'),
    ).toBe(true)
    expect(safeFlyThroughSvg('<svg><foreignObject/></svg>')).toBe(false)
    expect(safeFlyThroughSvg('<svg><a href="javascript:x()"/></svg>')).toBe(false)
    expect(safeFlyThroughSvg('<svg style="background:url(http://x/y)"/>')).toBe(false)
    expect(safeFlyThroughSvg('<svg><style>@import "x.css";</style></svg>')).toBe(false)
    expect(safeFlyThroughSvg('not svg')).toBe(false)
  })
})

it('sanitizeFlyThrough keeps slides and cleans the canvas fields on any kind', () => {
  const element = { id: 'flag', type: 'shape', x: 20, y: 40, width: 80, height: 30 }
  for (const world of [
    { kind: 'strip', theme: 'meadow' },
    { kind: 'model', src: glb() },
    { kind: 'road', theme: 'night' },
    { kind: 'space' },
    { kind: 'fixed' },
    { kind: 'canvas' },
  ]) {
    const ft = sanitizeFlyThrough(
      {
        ...world,
        slides: 'future-mode',
        boards: { a: { x: 40, y: 60, scale: 30 }, gone: { x: 0, y: 0 } },
        decorations: [{ element, lift: 1200 }, { element: { id: 'bad' } }],
        card: { fill: 'url(outside)', shadow: false },
        depth: { tilt: 30 },
        tiltAtRest: true,
      },
      [{ id: 'a' }],
    )
    expect(ft).toMatchObject({
      slides: 'future-mode',
      boards: { a: { x: 40, y: 60, scale: 20 } },
      decorations: [{ element, lift: 1000 }],
      card: { shadow: false },
      depth: { tilt: 20 },
      tiltAtRest: true,
    })
    expect(ft?.boards?.gone).toBeUndefined()
    expect(ft?.card?.fill).toBeUndefined()
    expect(sanitizeFlyThrough({ ...world, slides: 'bad name' })?.slides).toBeUndefined()
  }
})
