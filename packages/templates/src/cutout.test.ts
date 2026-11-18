// SPDX-License-Identifier: MIT
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterAll } from 'vitest'
import { checkAsset, loadAssets } from '../scripts/assets-core.mjs'
import {
  alphaBox,
  alphaCoverage,
  CUTOUT_MODELS,
  cutoutModel,
  cutoutRecord,
  deltaE,
  framedBy,
  groundAt,
  innerSides,
  placeObject,
  regionUnder,
  trimBox,
  visibleRegion,
  visibleWindow,
} from '../tools/images/cutout-core.mjs'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const WEBP_1x1 = Buffer.from(
  'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=',
  'base64',
)

const entry = (over: Record<string, unknown> = {}) => ({
  kind: 'illustration',
  method: 'native',
  generator: 'test',
  author: 'Test Model',
  license: 'CC0-1.0',
  createdAt: '2026-10-21',
  width: 1,
  height: 1,
  bytes: WEBP_1x1.length,
  prompt: 'Subject: a bowl.',
  ...over,
})

function fixture(manifest: Record<string, unknown>) {
  const root = tempDir('gladoffice-cutout-')
  mkdirSync(join(root, 'img'))
  for (const name of Object.keys(manifest)) writeFileSync(join(root, 'img', name), WEBP_1x1)
  writeFileSync(join(root, 'manifest.json'), JSON.stringify({ version: 1, assets: manifest }))
  return loadAssets(root)
}

/** a width × height alpha plane, opaque inside the box */
function plane(width: number, height: number, box: { x: number; y: number; w: number; h: number }) {
  const a = new Uint8Array(width * height)
  for (let y = box.y; y < box.y + box.h; y++)
    for (let x = box.x; x < box.x + box.w; x++) a[y * width + x] = 255
  return a
}

describe('cut-out models', () => {
  it('the model is one of the cut-out models, birefnet-general by default', () => {
    expect(CUTOUT_MODELS).toEqual([
      'birefnet-general',
      'birefnet-general-lite',
      'isnet-general-use',
    ])
    expect(cutoutModel(undefined)).toBe('birefnet-general')
    expect(cutoutModel('birefnet-general-lite')).toBe('birefnet-general-lite')
    expect(cutoutModel('isnet-general-use')).toBe('isnet-general-use')
    // a typo or another rembg model names the ones to use
    expect(() => cutoutModel('birefnet-lite')).toThrow(/birefnet-general-lite/)
    expect(() => cutoutModel('u2net')).toThrow(/unknown cut-out model "u2net"/)
    // `--model` without a value
    expect(() => cutoutModel(true)).toThrow(/--model needs one of/)
  })
})

describe('cut-out records', () => {
  it('a cut-out names the picture it was cut from', () => {
    const cut = (over: Record<string, unknown>) =>
      entry({
        method: 'cutout',
        derivedFrom: 'bowl.webp',
        cutoutBox: { x: 0, y: 0, width: 1, height: 1 },
        ...over,
      })
    const a = fixture({
      'bowl.webp': entry(),
      'bowl-cut.webp': cut({}),
      'orphan-cut.webp': cut({ derivedFrom: undefined }),
      'lost-cut.webp': cut({ derivedFrom: 'nope.webp' }),
      'twice-cut.webp': cut({ derivedFrom: 'bowl-cut.webp' }),
      'boxless-cut.webp': cut({ cutoutBox: undefined }),
    })
    expect(checkAsset('bowl-cut.webp', a)).toEqual([])
    expect(checkAsset('orphan-cut.webp', a).join()).toMatch(/derivedFrom/)
    expect(checkAsset('lost-cut.webp', a).join()).toMatch(/derivedFrom/)
    expect(checkAsset('twice-cut.webp', a).join()).toMatch(/cut-out/)
    expect(checkAsset('boxless-cut.webp', a).join()).toMatch(/cutoutBox/)
  })

  it('a cut-out record keeps the original provenance', () => {
    const original = entry({ kind: 'photo', author: 'Dot', license: 'CC0-1.0', width: 1536 })
    const record = cutoutRecord('bowl.webp', original, {
      generator: 'rembg 2.0.85 birefnet-general',
      box: { x: 10, y: 20, width: 300, height: 200 },
      createdAt: '2026-10-21',
    })
    expect(record).toMatchObject({
      kind: 'photo',
      method: 'cutout',
      derivedFrom: 'bowl.webp',
      cutoutBox: { x: 10, y: 20, width: 300, height: 200 },
      generator: 'rembg 2.0.85 birefnet-general',
      prompt: 'Subject: a bowl.',
      author: 'Dot',
      license: 'CC0-1.0',
      createdAt: '2026-10-21',
    })
    // sizes are measured from the new file, never copied
    expect(record).not.toHaveProperty('width')
    expect(record).not.toHaveProperty('bytes')
  })
})

describe('cut-out geometry', () => {
  it('the object box is where the alpha is', () => {
    const a = plane(10, 8, { x: 2, y: 3, w: 5, h: 4 })
    a[0] = 20 // a faint speck below the threshold does not count
    expect(alphaBox(a, 10, 8)).toEqual({ x: 2, y: 3, width: 5, height: 4 })
    expect(alphaCoverage(a)).toBeCloseTo(20 / 80)
    expect(alphaBox(new Uint8Array(4), 2, 2)).toBeNull()
  })

  it('the trim keeps a margin inside the picture', () => {
    // margin 0.1 of the longer side of 100 × 50 = 10 px
    expect(trimBox({ x: 20, y: 20, width: 30, height: 10 }, 0.1, 100, 50)).toEqual({
      x: 10,
      y: 10,
      width: 50,
      height: 30,
    })
    expect(trimBox({ x: 2, y: 0, width: 96, height: 50 }, 0.1, 100, 50)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 50,
    })
  })

  it('the object is placed where it showed in the element', () => {
    // a 2:1 picture covering a square frame: height fits, width 400 of which 200 show
    const el = { x: 100, y: 50, width: 200, height: 200, naturalAspect: 2 }
    const box = { x: 500, y: 250, width: 500, height: 250 } // of a 1000 × 500 picture
    // centred crop: the picture spans x 100-200 … 300+100, the box starts at its middle
    expect(placeObject({ ...el, cropX: 0.5, cropY: 0.5, cropScale: 1 }, box, 1000, 500)).toEqual({
      x: 200,
      y: 150,
      width: 200,
      height: 100,
    })
    // zoomed 2×, cropped to the top-left corner
    expect(placeObject({ ...el, cropX: 0, cropY: 0, cropScale: 2 }, box, 1000, 500)).toEqual({
      x: 500,
      y: 250,
      width: 400,
      height: 200,
    })
  })
})

describe('cut-out candidates (report only)', () => {
  it('the visible part of a cropped picture', () => {
    // a 2:1 picture in a square frame, cropped to its left edge: the left half shows
    const el = { width: 200, height: 200, naturalAspect: 2, cropX: 0, cropY: 0.5, cropScale: 1 }
    expect(visibleRegion(el)).toEqual({ x0: 0, y0: 0, x1: 0.5, y1: 1 })
  })

  it('a side on the page edge is not an inner side', () => {
    expect(innerSides({ x: 0, y: 300, width: 1080, height: 700 }, 1080, 1350)).toEqual([
      'top',
      'bottom',
    ])
    expect(innerSides({ x: 0, y: 0, width: 1920, height: 1080 }, 1920, 1080)).toEqual([])
  })

  it('the ground behind a picture is the top solid shape under it, else the page', () => {
    const below = [
      { type: 'shape', shapeId: 'rect', x: 0, y: 0, width: 100, height: 100, fill: '#112233' },
      { type: 'shape', shapeId: 'rect', x: 50, y: 0, width: 50, height: 100, fill: '#aa0000' },
      {
        type: 'shape',
        shapeId: 'rect',
        x: 0,
        y: 0,
        width: 40,
        height: 40,
        fill: '#00aa00',
        opacity: 0.5,
      },
    ]
    expect(groundAt(75, 10, below, '#ffffff')).toBe('#aa0000')
    expect(groundAt(10, 10, below, '#ffffff')).toBeNull() // a see-through shape: unknown
    expect(groundAt(10, 60, below, '#ffffff')).toBe('#112233')
    expect(groundAt(150, 10, below, '#ffffff')).toBe('#ffffff')
    expect(groundAt(150, 10, below, { type: 'linear', stops: [] })).toBeNull()
  })

  it('colour distance is CIE76 in L*a*b*', () => {
    expect(deltaE([50, 0, 0], [50, 3, 4])).toBe(5)
  })
})

describe('circled cut-outs', () => {
  it('a circle or ellipse right behind a picture frames it', () => {
    const el = { x: 100, y: 100, width: 400, height: 200 }
    const ring = { type: 'shape', shapeId: 'circle', x: 104, y: 96, width: 410, height: 206 }
    const far = { type: 'shape', shapeId: 'circle', x: 0, y: 0, width: 100, height: 100 }
    const card = { type: 'shape', shapeId: 'rect', x: 100, y: 100, width: 400, height: 200 }
    expect(framedBy(el, [far, ring])).toBe(ring)
    expect(framedBy(el, [far, card])).toBeUndefined()
  })
})

describe('the visible window of a picture', () => {
  it('shapes above a picture move its visible edge', () => {
    // a full-page picture under a red band at the top and a teal band at the bottom
    const el = {
      x: 0,
      y: 0,
      width: 1080,
      height: 1350,
      naturalAspect: 0.8,
      cropX: 0.5,
      cropY: 0.5,
      cropScale: 1,
    }
    const above = [
      { type: 'shape', shapeId: 'rect', x: 0, y: 0, width: 1080, height: 590, fill: '#98482b' },
      { type: 'shape', shapeId: 'rect', x: 0, y: 960, width: 1080, height: 390, fill: '#294b51' },
      { type: 'text', x: 0, y: 0, width: 1080, height: 1350 },
    ]
    const w = visibleWindow(el, above, 1080, 1350)
    expect(w).toEqual({
      box: { x: 0, y: 590, width: 1080, height: 370 },
      bands: { top: '#98482b', bottom: '#294b51' },
    })
    expect(regionUnder(el, w!.box)).toEqual({ x0: 0, y0: 0.437, x1: 1, y1: 0.7111 })
    expect(visibleWindow(el, [{ ...above[0], height: 1350 }], 1080, 1350)).toBeNull()
  })
})
