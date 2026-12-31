// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { makeLayer, PictureDoc } from '../src/doc'
import { fitLayersToEditor, fitToEditor } from '../src/size/fit-editor'
import { scaleSource } from '../src/size/scale-sources'
import { History, TILE } from '../src/history'
import { Smoother } from '../src/paint'
import { dabRadius } from '../src/tools/retouch/dabs'
import { Stroke } from '../src/stroke'
import { patchFrom } from '../src/clone'
import { fillSelection, patchRegion } from '../src/patch'
import { inpaint } from '../src/patchmatch'
import { blank, cloneLayer, flatten, type Layer, type Pixels } from '../src/pixels'
import {
  bounds,
  combine,
  invert,
  lassoMask,
  rectMask,
  selectByColor,
  selectMode,
} from '../src/selection'
import { feather } from '../src/selection-shapes'
import { boxQuad, flipH, homography, apply, rotate, scale, transformPixels } from '../src/transform'
import { fit, toPicture, zoomAbout } from '../src/view'

function solid(w: number, h: number, rgba: number[]): Pixels {
  const p = blank(w, h)
  for (let i = 0; i < w * h; i++) p.data.set(rgba, i * 4)
  return p
}
const at = (p: Pixels, x: number, y: number) => [
  ...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4),
]

it('a cloned layer keeps its pixels and its mask when the layer is painted on', () => {
  const white = [255, 255, 255, 255]
  const layer: Layer = { ...makeLayer(solid(4, 4, white), 'A'), opacity: 0.5 }
  layer.mask = makeLayer(solid(4, 4, white), 'Mask')
  const copy = cloneLayer(layer)
  layer.pixels.data.fill(0)
  layer.mask.pixels.data.fill(0)
  expect(copy).toMatchObject({ id: layer.id, name: 'A', opacity: 0.5 })
  expect(at(copy.pixels, 3, 3)).toEqual(white)
  expect(at(copy.mask!.pixels, 3, 3)).toEqual(white)
})

describe('history', () => {
  it('a step taken after undoing back from the saved one is a change, the same number of steps or not', () => {
    const doc = new PictureDoc(4, 4, solid(4, 4, [255, 255, 255, 255]))
    doc.addLayer(blank(4, 4), 'A')
    doc.markSaved()
    expect(doc.dirty).toBe(false)
    doc.undo()
    expect(doc.dirty).toBe(true)
    doc.redo()
    expect(doc.dirty).toBe(false)
    doc.undo()
    doc.addLayer(blank(4, 4), 'B')
    expect(doc.dirty).toBe(true)
  })

  it('marked saved at the point its picture was read: a step after it stays a change', () => {
    const doc = new PictureDoc(4, 4, solid(4, 4, [255, 255, 255, 255]))
    const point = doc.savePoint()
    doc.addLayer(blank(4, 4), 'A')
    doc.markSaved(point)
    expect(doc.dirty).toBe(true)
  })

  it('undo and redo restore only the tiles a stroke touched', () => {
    const doc = new PictureDoc(256, 256, solid(256, 256, [255, 255, 255, 255]))
    const edit = doc.begin('brush')!
    const stroke = new Stroke(doc.layer.pixels, edit, {
      mode: 'brush',
      size: 10,
      opacity: 1,
      hardness: 1,
      color: [255, 0, 0],
    })
    stroke.to(10, 10)
    stroke.to(40, 10)
    expect(edit.tiles).toBe(1)
    doc.commit(edit)
    expect(at(doc.layer.pixels, 20, 10)).toEqual([255, 0, 0, 255])
    expect(doc.dirty).toBe(true)
    doc.undo()
    expect(at(doc.layer.pixels, 20, 10)).toEqual([255, 255, 255, 255])
    expect(doc.dirty).toBe(false)
    doc.redo()
    expect(at(doc.layer.pixels, 20, 10)).toEqual([255, 0, 0, 255])
    expect(doc.history.bytes).toBe(TILE * TILE * 4)
  })

  it('an edit of the whole layer keeps only the tiles it changed', () => {
    // three tiles by two, the last column and row cut short
    const doc = new PictureDoc(150, 100)
    const was = doc.layer.pixels.data.slice()
    doc.edit('fill', ({ data }) => {
      data.set([1, 2, 3, 255], (70 * 150 + 149) * 4)
      data.set([4, 5, 6, 255], (99 * 150 + 128) * 4)
    })
    const now = doc.layer.pixels.data.slice()
    expect(doc.history.bytes).toBe(22 * 36 * 4)
    doc.undo()
    expect(doc.layer.pixels.data).toEqual(was)
    doc.redo()
    expect(doc.layer.pixels.data).toEqual(now)
  })

  it('a step keeps one side of its tiles and goes back and forth exactly', () => {
    const doc = new PictureDoc(70, 10)
    const states = [doc.layer.pixels.data.slice()]
    for (const value of [40, 90, 200]) {
      doc.edit('fill', ({ data }) => data.fill(value, value))
      states.push(doc.layer.pixels.data.slice())
    }
    expect(doc.history.bytes).toBe(3 * 70 * 10 * 4)
    for (let round = 0; round < 2; round++) {
      for (const i of [2, 1, 0]) {
        doc.undo()
        expect(doc.layer.pixels.data).toEqual(states[i])
      }
      for (const i of [1, 2, 3]) {
        doc.redo()
        expect(doc.layer.pixels.data).toEqual(states[i])
      }
    }
    // undone twice is undone once
    const { last } = doc.history
    last!.undo()
    last!.undo()
    expect(doc.layer.pixels.data).toEqual(states[2])
  })

  it('a finished edit holds no tiles of its own', () => {
    const doc = new PictureDoc(150, 100)
    const was = doc.layer.pixels.data.slice()
    const edit = doc.begin('fill', doc.layer)!
    edit.touchAll()
    doc.layer.pixels.data.fill(9, 0, 4)
    const step = edit.finish()!
    expect(edit.tiles).toBe(0)
    step.undo()
    expect(doc.layer.pixels.data).toEqual(was)
  })

  it('the history drops the oldest steps past its limits', () => {
    const steps = new History(3, 100)
    const log: string[] = []
    for (const name of ['a', 'b', 'c', 'd'])
      steps.push({ label: 'brush', bytes: 10, undo: () => log.push(name), redo: () => {} })
    expect(steps.size).toBe(3)
    while (steps.undo());
    expect(log).toEqual(['d', 'c', 'b'])
    const big = new History(10, 25)
    for (let i = 0; i < 4; i++) big.push({ label: 'brush', bytes: 10, undo() {}, redo() {} })
    expect(big.size).toBe(2)
  })

  it('a buffer several steps hold counts once, and the newest two steps stay whatever they weigh', () => {
    const steps = new History(10, 100)
    const [a, b, c] = [30, 30, 30].map((n) => new ArrayBuffer(n))
    const push = (bytes: number, ...holds: ArrayBuffer[]) =>
      steps.push({ label: 'move', bytes, holds, undo() {}, redo() {} })
    push(0, a!, b!)
    push(0, b!, c!)
    push(5, c!, a!)
    expect([steps.size, steps.bytes]).toEqual([3, 95])
    push(1000, a!)
    expect(steps.size).toBe(2)
    push(1000, b!)
    expect(steps.size).toBe(2)
  })

  it('replaceLast evicts older steps past the byte ceiling without evicting the replaced step', () => {
    const steps = new History(10, 25)
    const log: string[] = []
    const step = (name: string, bytes: number) => ({
      label: 'brush' as const,
      bytes,
      undo: () => log.push(name),
      redo() {},
    })
    steps.push(step('a', 10))
    steps.push(step('b', 10))
    steps.replaceLast(step('b2', 20))
    // the newest two stay whatever they weigh
    expect([steps.size, steps.bytes]).toEqual([2, 30])
    steps.push(step('c', 5))
    expect([steps.size, steps.bytes]).toEqual([2, 25])
    steps.replaceLast(step('c2', 40))
    expect([steps.size, steps.bytes]).toEqual([2, 60])
    while (steps.undo());
    expect(log).toEqual(['c2', 'b2'])
  })

  it('layer changes undo and redo', () => {
    const doc = new PictureDoc(8, 8)
    doc.addLayer(blank(8, 8), 'Two')
    doc.duplicateLayer()
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Two', 'Two'])
    doc.moveLayer(2, 0)
    doc.setLayer(0, { visible: false, opacity: 0.5 })
    doc.removeLayer(1)
    expect(doc.layers.length).toBe(2)
    doc.undo()
    doc.undo()
    expect(doc.layers[0]!.visible).toBe(true)
    doc.undo()
    doc.undo()
    doc.undo()
    expect(doc.layers.map((l) => l.name)).toEqual(['Background'])
    doc.redo()
    expect(doc.layers.length).toBe(2)
    expect(doc.active).toBe(1)
  })
})

describe('layers', () => {
  it('layers composite with their opacity and visibility', () => {
    const doc = new PictureDoc(2, 2, solid(2, 2, [0, 0, 0, 255]))
    const top = doc.addLayer(solid(2, 2, [255, 255, 255, 255]), 'Top')
    top.opacity = 0.5
    expect(at(doc.flatten(), 0, 0)).toEqual([128, 128, 128, 255])
    top.visible = false
    expect(at(doc.flatten(), 0, 0)).toEqual([0, 0, 0, 255])
  })

  it('a picture over 4096 px is scaled to exactly its rounded size, with no transparent margin', () => {
    // 5000 × 10: rounding makes 4096 × 8, a slightly different aspect
    const wide = blank(5000, 10)
    for (let i = 0; i < wide.data.length; i += 4) wide.data.set([255, 0, 0, 255], i)
    const small = fitToEditor(wide)
    expect([small.width, small.height]).toEqual([4096, 8])
    for (const x of [0, 2048, 4095])
      expect(
        [...small.data.subarray((4 * 4096 + x) * 4, (4 * 4096 + x) * 4 + 4)],
        `x ${x}`,
      ).toEqual([255, 0, 0, 255])
    // a picture that fits is the same object
    const fits = blank(4096, 30)
    expect(fitToEditor(fits)).toBe(fits)
    // layers and masks together
    const fitted = fitLayersToEditor(5000, 10, [{ pixels: wide, mask: { pixels: wide } }])
    expect([fitted.width, fitted.height]).toEqual([4096, 8])
    expect([fitted.layers[0]!.pixels.width, fitted.layers[0]!.mask!.pixels.height]).toEqual([
      4096, 8,
    ])
  })

  it('a text scaled with its picture keeps its lines: frame and path scale too', () => {
    const anchor = { x: 10, y: 20, in: null, out: [30, 40] as [number, number], smooth: true }
    const spec = {
      x: 10,
      y: 20,
      value: 'a',
      font: 'Noto Sans',
      size: 30,
      bold: false,
      color: '#000000',
      box: { extra: {}, css: '' },
      frame: { width: 100, height: 60 },
      path: { path: { closed: false, anchors: [anchor, anchor] }, offset: 8 },
    }
    const half = scaleSource({ spec, box: [0, 0, 10, 10] }, 0.5).spec
    expect(half).toMatchObject({ size: 15, frame: { width: 50, height: 30 } })
    expect(half.path!.offset).toBe(4)
    expect(half.path!.path.anchors[0]).toEqual({ ...anchor, x: 5, y: 10, out: [15, 20] })
  })

  it('merge down keeps the look', () => {
    const doc = new PictureDoc(4, 4, solid(4, 4, [0, 0, 255, 255]))
    const top = doc.addLayer(blank(4, 4), 'Top')
    top.pixels.data.set([255, 0, 0, 255], 0)
    top.opacity = 0.5
    const look = doc.flatten()
    doc.mergeDown()
    expect(doc.layers.length).toBe(1)
    expect(doc.flatten().data).toEqual(look.data)
    doc.undo()
    expect(doc.layers.length).toBe(2)
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 0, 255, 255])
  })
})

describe('paint', () => {
  it('a smoothed stroke trails the pointer and pressure scales the dab', () => {
    const s = new Smoother(0.5)
    expect(s.push(0, 0)).toEqual([0, 0])
    // a 30 px string, at its full length after 60 px of the pointer's way
    expect(s.push(100, 0)).toEqual([70, 0])
    expect(new Smoother(0).push(3, 4)).toEqual([3, 4])
    expect(dabRadius(20, 1)).toBe(10)
    expect(dabRadius(20, 0.5)).toBeCloseTo(6)
    const doc = new PictureDoc(40, 40)
    const e = doc.begin('brush')!
    const stroke = new Stroke(doc.layer.pixels, e, {
      mode: 'brush',
      size: 20,
      opacity: 1,
      hardness: 1,
      color: [0, 0, 0],
    })
    stroke.to(20, 20, 0.1)
    expect(at(doc.layer.pixels, 20, 20)[3]).toBe(255)
    expect(at(doc.layer.pixels, 26, 20)[3]).toBe(0)
  })

  it('the eraser lowers alpha inside the selection only', () => {
    const doc = new PictureDoc(20, 20, solid(20, 20, [9, 9, 9, 255]))
    const mask = new Uint8Array(400)
    for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) mask[y * 20 + x] = 255
    const e = doc.begin('brush')!
    const stroke = new Stroke(doc.layer.pixels, e, {
      mode: 'eraser',
      size: 30,
      opacity: 1,
      hardness: 1,
      color: [0, 0, 0],
      mask,
    })
    stroke.to(10, 10)
    expect(at(doc.layer.pixels, 5, 10)).toEqual([9, 9, 9, 0])
    expect(at(doc.layer.pixels, 15, 10)).toEqual([9, 9, 9, 255])
  })

  it('smudge carries colour along the stroke', () => {
    const p = solid(40, 10, [255, 255, 255, 255])
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 10; x++) p.data.set([255, 0, 0, 255], (y * 40 + x) * 4)
    const doc = new PictureDoc(40, 10, p)
    const e = doc.begin('brush')!
    const stroke = new Stroke(doc.layer.pixels, e, {
      mode: 'smudge',
      size: 6,
      opacity: 1,
      hardness: 1,
      color: [0, 0, 0],
      strength: 0.8,
    })
    stroke.to(5, 5)
    stroke.to(20, 5)
    const [, g] = at(doc.layer.pixels, 14, 5)
    expect(g).toBeLessThan(250)
    expect(at(doc.layer.pixels, 35, 5)).toEqual([255, 255, 255, 255])
  })
})

describe('selection', () => {
  it('select by colour picks connected pixels within the tolerance, or every close pixel', () => {
    const p = solid(10, 1, [200, 0, 0, 255])
    p.data.set([0, 0, 255, 255], 4 * 4)
    p.data.set([205, 0, 0, 255], 2 * 4)
    const near = selectByColor(p, 0, 0, 5)
    expect([...near].map((v) => (v ? 1 : 0)).join('')).toBe('1111000000')
    const all = selectByColor(p, 0, 0, 5, false)
    expect([...all].map((v) => (v ? 1 : 0)).join('')).toBe('1111011111')
    expect([...selectByColor(p, 0, 0, 0)].map((v) => (v ? 1 : 0)).join('')).toBe('1100000000')
    const added = combine(near, all, 'add')
    expect(added[9]).toBe(255)
    expect(combine(all, near, 'subtract')[0]).toBe(0)
  })

  it('invert and feather change the selection mask', () => {
    const mask = new Uint8Array(20 * 20)
    for (let y = 2; y < 18; y++) for (let x = 2; x < 18; x++) mask[y * 20 + x] = 255
    const inv = invert(mask, 400)
    expect(inv[0]).toBe(255)
    expect(inv[10 * 20 + 10]).toBe(0)
    expect(invert(null, 4)).toEqual(new Uint8Array(4))
    const soft = feather(mask, 20, 20, 4)
    expect(soft[10 * 20 + 10]).toBe(255)
    expect(soft[10 * 20 + 2]).toBeGreaterThan(0)
    expect(soft[10 * 20 + 2]).toBeLessThan(255)
    expect(soft[10 * 20 + 1]).toBeGreaterThan(0)
    expect(bounds(mask, 20, 20)).toEqual([2, 2, 18, 18])
  })

  it('rectangle select makes a rectangle mask, Shift adds and Alt subtracts', () => {
    // dragged from bottom right to top left, past the picture's edge
    const a = rectMask(10, 10, 6.4, 6.4, -3, 2)
    expect(bounds(a, 10, 10)).toEqual([0, 2, 6, 6])
    expect(a[3 * 10 + 3]).toBe(255)
    expect(a[7 * 10 + 3]).toBe(0)
    expect(selectMode({ shiftKey: false, altKey: false })).toBe('replace')
    const add = selectMode({ shiftKey: true, altKey: false })
    const subtract = selectMode({ shiftKey: false, altKey: true })
    const added = combine(a, rectMask(10, 10, 8, 8, 10, 10), add)
    expect(added[9 * 10 + 9]).toBe(255)
    expect(added[3 * 10 + 3]).toBe(255)
    const cut = combine(added, rectMask(10, 10, 0, 0, 3, 10), subtract)
    expect(cut[3 * 10 + 1]).toBe(0)
    expect(cut[3 * 10 + 4]).toBe(255)
    expect(cut[9 * 10 + 9]).toBe(255)
  })

  it('lasso select fills the closed outline into the mask', () => {
    // an open triangle-ish outline: the last point joins the first with a straight line
    const mask = lassoMask(20, 20, [
      [2, 2],
      [18, 2],
      [18, 18],
    ])
    expect(mask[3 * 20 + 16]).toBe(255) // inside, near the right edge
    expect(mask[16 * 20 + 3]).toBe(0) // below the closing diagonal
    // the diagonal crosses pixels: their coverage is partial (antialiased)
    expect(mask[10 * 20 + 10]).toBeGreaterThan(0)
    expect(mask[10 * 20 + 10]).toBeLessThan(255)
    // non-zero fill: a loop drawn twice round stays filled
    const twice = lassoMask(10, 10, [
      [1, 1],
      [9, 1],
      [9, 9],
      [1, 9],
      [1, 1],
      [9, 1],
      [9, 9],
      [1, 9],
    ])
    expect(twice[5 * 10 + 5]).toBe(255)
    expect(twice[0]).toBe(0)
    expect(lassoMask(10, 10, [[1, 1]]).some((v) => v)).toBe(false)
  })
})

describe('transform', () => {
  it('flip, rotate, scale and four-corner warp map the selection through one homography', () => {
    const box: [number, number, number, number] = [0, 0, 10, 10]
    const h = homography(box, [
      [0, 0],
      [20, 0],
      [20, 10],
      [0, 10],
    ])
    expect(apply(h, 10, 10)).toEqual([20, 10])
    const warp = homography(box, [
      [1, 1],
      [9, 0],
      [10, 12],
      [0, 9],
    ])
    expect(apply(warp, 10, 0).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([9, 0])
    expect(apply(warp, 10, 10).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([10, 12])
    // flip: the left column goes right
    const p = blank(4, 2)
    p.data.set([255, 0, 0, 255], 0)
    p.data.set([255, 0, 0, 255], 4 * 4)
    transformPixels(p, null, [0, 0, 4, 2], flipH(boxQuad([0, 0, 4, 2])))
    expect(at(p, 3, 0)).toEqual([255, 0, 0, 255])
    expect(at(p, 0, 0)[3]).toBe(0)
    // rotate 90°: the top row becomes the right column
    const r = blank(4, 4)
    for (let x = 0; x < 4; x++) r.data.set([0, 255, 0, 255], x * 4)
    const all = new Uint8Array(16).fill(255)
    const moved = transformPixels(r, all, [0, 0, 4, 4], rotate(boxQuad([0, 0, 4, 4]), 90))!
    for (let y = 0; y < 4; y++) expect(at(r, 3, y)).toEqual([0, 255, 0, 255])
    expect(moved[2 * 4 + 3]).toBe(255)
    // scale by 2 from the top-left
    const s = blank(8, 8)
    s.data.set([0, 0, 255, 255], 0)
    const mask = new Uint8Array(64)
    mask[0] = 255
    transformPixels(s, mask, [0, 0, 1, 1], scale(boxQuad([0, 0, 1, 1]), 2, 2, [0, 0]))
    expect(at(s, 1, 1)).toEqual([0, 0, 255, 255])
  })
})

describe('patch', () => {
  it('patchmatch fills a hole from the rest of the picture', () => {
    // vertical stripes; the hole should get stripes back, not a blur
    const w = 48
    const h = 48
    const p = blank(w, h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        p.data.set(x % 8 < 4 ? [0, 0, 0, 255] : [255, 255, 255, 255], (y * w + x) * 4)
    const want = new Uint8ClampedArray(p.data)
    const hole = new Uint8Array(w * h)
    for (let y = 18; y < 30; y++)
      for (let x = 18; x < 30; x++) {
        hole[y * w + x] = 1
        p.data.set([128, 0, 128, 255], (y * w + x) * 4)
      }
    inpaint(p, hole)
    let err = 0
    for (let y = 18; y < 30; y++)
      for (let x = 18; x < 30; x++)
        err += Math.abs(p.data[(y * w + x) * 4 + 1]! - want[(y * w + x) * 4 + 1]!)
    expect(err / 144).toBeLessThan(40)
    expect(at(p, 20, 20)[3]).toBe(255)
    expect(patchRegion(hole, w, h)).toEqual([0, 0, 48, 48])
  })

  it('inpaint reports the share done after each pass, up to 1', () => {
    const p = blank(48, 48)
    p.data.fill(200)
    const hole = new Uint8Array(48 * 48)
    for (let y = 18; y < 30; y++) for (let x = 18; x < 30; x++) hole[y * 48 + x] = 1
    const shares: number[] = []
    inpaint(p, hole, 1, (share) => shares.push(share))
    expect(shares.length).toBeGreaterThan(3)
    expect(shares).toEqual([...shares].sort((a, b) => a - b))
    expect(shares[0]).toBeGreaterThan(0)
    expect(shares.at(-1)).toBe(1)
  })

  it('content-aware fill fills the selection from the rest of the picture', async () => {
    const w = 48
    const h = 48
    const p = blank(w, h)
    const stripe = (x: number) => (x % 8 < 4 ? [0, 0, 0, 255] : [255, 255, 255, 255])
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.data.set(stripe(x), (y * w + x) * 4)
    const mask = rectMask(w, h, 18, 18, 30, 30)
    for (let y = 18; y < 30; y++)
      for (let x = 18; x < 30; x++) p.data.set([128, 0, 128, 255], (y * w + x) * 4)
    // a soft edge: half the pixel just outside the box
    for (let y = 18; y < 30; y++) mask[y * w + 30] = 128
    const before = at(p, 30, 20)
    const done = await fillSelection(p, mask, async (picture, hole) => {
      inpaint(picture, hole)
      return picture.data
    })
    expect(done).toBe(true)
    let err = 0
    for (let y = 18; y < 30; y++)
      for (let x = 18; x < 30; x++) err += Math.abs(p.data[(y * w + x) * 4 + 1]! - stripe(x)[1]!)
    expect(err / 144).toBeLessThan(40)
    expect(at(p, 0, 0)).toEqual(stripe(0))
    expect(at(p, 31, 20)).toEqual(stripe(31))
    // the half-selected pixel moves at most halfway
    expect(Math.abs(at(p, 30, 20)[1]! - before[1]!)).toBeLessThanOrEqual(128)
    expect(await fillSelection(p, new Uint8Array(w * h), async (picture) => picture.data)).toBe(
      false,
    )
  })

  it('patch moves the source texture into the selection and blends the edge', () => {
    // a background whose light grows downwards, with vertical stripes, and a blemish;
    // the source area below is 40 levels lighter, so a plain copy would show its edge
    const w = 64
    const h = 64
    const clean = (x: number, y: number) => 60 + 2 * y + (x % 4 < 2 ? 20 : 0)
    const p = blank(w, h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = clean(x, y)
        p.data.set([v, v, v, 255], (y * w + x) * 4)
      }
    for (let y = 26; y < 38; y++)
      for (let x = 26; x < 38; x++) p.data.set([255, 0, 0, 255], (y * w + x) * 4)
    const mask = rectMask(w, h, 22, 22, 42, 42)
    const box = patchFrom(p, mask, 0, 20)
    expect(box).toEqual([22, 22, 42, 42])
    let err = 0
    for (let y = 22; y < 42; y++)
      for (let x = 22; x < 42; x++) {
        const [r, g, b, a] = at(p, x, y)
        err += Math.abs(r! - clean(x, y)) + Math.abs(g! - clean(x, y)) + Math.abs(b! - clean(x, y))
        expect(a).toBe(255)
      }
    expect(err / (20 * 20 * 3)).toBeLessThan(3)
    // the stripes came along with the texture
    expect(at(p, 32, 32)[0]! - at(p, 34, 32)[0]!).toBeGreaterThan(15)
    // nothing outside the selection changed
    expect(at(p, 21, 30)[0]).toBe(clean(21, 30))
    expect(at(p, 30, 50)[0]).toBe(clean(30, 50))
    expect(patchFrom(p, new Uint8Array(w * h), 0, 20)).toBe(null)
  })
})

describe('view', () => {
  it('fit and zoom about a point keep the point still', () => {
    const v = fit(1000, 500, 548, 548)
    expect(v.zoom).toBe(0.5)
    expect(v.x).toBe(24)
    const z = zoomAbout(v, 2, 100, 200)
    expect(toPicture(z, 100, 200)).toEqual(toPicture(v, 100, 200))
    expect(flatten([], 1, 1).data.length).toBe(4)
  })
})
