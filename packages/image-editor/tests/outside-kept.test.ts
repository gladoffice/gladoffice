// SPDX-License-Identifier: Apache-2.0
// How far a layer reaches past the canvas (docs/spec/image-editor.md, Pixels outside the
// canvas › Limit): one rule for every step, writer and reader.
import { describe, expect, it } from 'vitest'
import { applyImageOps } from '../src/agent'
import { PictureDoc } from '../src/doc'
import {
  gladImageEntries,
  packGladImage,
  readGladImage,
  unpackGladImage,
} from '../src/formats/gladimage'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { moveInEdit } from '../src/outside'
import { contentBounds, keptBox, LARGEST_LAYER, wholeBox, wholeLayer } from '../src/whole'
import type { Layer, Pixels } from '../src/pixels'
import { reframe } from '../src/size/reframe'
import { boxQuad, type Box, type Quad } from '../src/transform'

/** a repeatable stream of whole numbers from `lo` to `hi` */
const dice = (seed: number) => (lo: number, hi: number) => {
  seed = (seed * 48271) % 2147483647
  return lo + (seed % (hi - lo + 1))
}

/** a picture whose every pixel says where it came from */
function marked(width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++)
    data.set([(i % width) % 256, (i % width) >> 8, Math.floor(i / width), 255], i * 4)
  return { width, height, data }
}

function move(doc: PictureDoc, dx: number, dy: number) {
  const layer = doc.layer
  const box = contentBounds(layer)!
  const edit = doc.begin('move', layer)!
  edit.touchAll()
  const quad = boxQuad(box).map(([x, y]) => [x + dx, y + dy]) as Quad
  moveInEdit(edit, layer, null, box, quad)
  doc.commit(edit)
}

const crop = (doc: PictureDoc, box: Box) => reframe(doc, box, 'crop', { dropSelection: true })

/** what a layer shows, as `x,y: r,g` of every pixel that holds something, in the marks' own places */
function seen(layer: Pick<Layer, 'pixels' | 'outside'>) {
  const { x, y, pixels } = wholeLayer(layer)
  const out = new Map<string, string>()
  for (let i = 0; i < pixels.width * pixels.height; i++) {
    const [r, g, b, a] = pixels.data.subarray(i * 4, i * 4 + 4)
    if (a)
      out.set(`${(i % pixels.width) + x},${Math.floor(i / pixels.width) + y}`, `${r},${g},${b}`)
  }
  return out
}

/** the marks of a `width` × `height` picture whose corner is at (dx, dy) now */
function marksAt(width: number, height: number, dx: number, dy: number) {
  const out = new Map<string, string>()
  for (const [at, mark] of seen({ pixels: marked(width, height) })) {
    const [x, y] = at.split(',').map(Number)
    out.set(`${x! + dx},${y! + dy}`, mark)
  }
  return out
}

const reopened = {
  gladimage: (doc: PictureDoc) =>
    readGladImage(
      unpackGladImage(
        packGladImage(
          gladImageEntries({ width: doc.width, height: doc.height, layers: doc.layers }),
        ),
      ),
    ).layers[0]!,
  psd: (doc: PictureDoc) =>
    decodePsd(encodePsd(doc.layers, doc.width, doc.height, doc.flatten())).layers[0]!,
}

describe('how far a layer reaches past the canvas', () => {
  it('a layer’s box is kept whole within twice the largest picture, else cut to it, the canvas always in it', () => {
    const roll = dice(7)
    const fits = ([x0, y0, x1, y1]: Box) =>
      x1 - x0 <= LARGEST_LAYER.side &&
      y1 - y0 <= LARGEST_LAYER.side &&
      (x1 - x0) * (y1 - y0) <= LARGEST_LAYER.area
    let cut = 0
    for (let i = 0; i < 2000; i++) {
      const [w, h] = [roll(1, 8192), roll(1, 6100)]
      const [x, y] = [roll(-20_000, 20_000), roll(-20_000, 20_000)]
      const box: Box = [x, y, x + roll(1, 9000), y + roll(1, 9000)]
      const round: Box = [
        Math.min(0, box[0]),
        Math.min(0, box[1]),
        Math.max(w, box[2]),
        Math.max(h, box[3]),
      ]
      const kept = keptBox(box, w, h)
      if (fits(round)) expect(kept).toEqual(round)
      else cut++
      expect(fits(kept)).toBe(true)
      expect(kept[0] <= 0 && kept[1] <= 0 && kept[2] >= w && kept[3] >= h).toBe(true)
      expect(keptBox(kept, w, h)).toEqual(kept)
    }
    expect(cut).toBeGreaterThan(100)
  })

  it('random crops, moves and undo keep every pixel, and .gladimage and PSD open with the same', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const roll = dice(seed * 7919)
      const [W, H] = [4000, 6]
      const doc = new PictureDoc(W, H, marked(W, H))
      // where the picture's corner is now, after each step
      const places: [number, number][] = [[0, 0]]
      for (let step = 0; step < 8; step++) {
        const [dx, dy] = places.at(-1)!
        const what = roll(0, 2)
        if (what === 0 && places.length > 1) {
          doc.undo()
          places.pop()
        } else if (what === 1) {
          const x0 = roll(0, doc.width - 1)
          const y0 = roll(0, doc.height - 1)
          crop(doc, [x0, y0, roll(x0 + 1, doc.width), roll(y0 + 1, doc.height)])
          places.push([dx - x0, dy - y0])
        } else {
          const by: [number, number] = [roll(-1500, 1500), roll(1, 9)]
          move(doc, ...by)
          places.push([dx + by[0], dy + by[1]])
        }
        const want = marksAt(W, H, ...places.at(-1)!)
        expect(seen(doc.layer)).toEqual(want)
        if (step % 4 === 3)
          for (const open of Object.values(reopened)) expect(seen(open(doc))).toEqual(want)
      }
    }
  }, 60_000)

  it('a large crop saves a .gladimage and a PSD that open with every cropped pixel', () => {
    const doc = new PictureDoc(4000, 30, marked(4000, 30))
    crop(doc, [100, 5, 200, 25])
    for (const open of Object.values(reopened))
      expect(contentBounds(open(doc))).toEqual([-100, -5, 3900, 25])
  })

  it('Move after a large crop moves the picture, not a cut of it stretched', () => {
    const doc = new PictureDoc(4000, 30, marked(4000, 30))
    crop(doc, [2000, 0, 2100, 30])
    move(doc, 10, 0)
    // the canvas's corner shows what was 10 px to its left: x = 1990
    expect([...doc.layer.pixels.data.subarray(0, 4)]).toEqual([1990 % 256, 1990 >> 8, 0, 255])
    expect(contentBounds(doc.layer)).toEqual([-1990, 0, 2010, 30])
  })

  it('a crop is undone after a Move, however large the picture', () => {
    const doc = new PictureDoc(4000, 30, marked(4000, 30))
    // a limit the crop alone goes past
    Object.assign(doc.history, { maxBytes: 1000 })
    crop(doc, [2000, 0, 2100, 30])
    move(doc, 10, 0)
    doc.undo()
    doc.undo()
    expect([doc.width, doc.layer.outside]).toEqual([4000, undefined])
    expect(seen(doc.layer)).toEqual(marksAt(4000, 30, 0, 0))
  })

  it('a box over the limit is cut from its farthest sides, a near one whole', () => {
    // 12,000 px to the right and 1,000 down of 8,192 × 6,100: the right side gives way alone
    const [x0, y0, x1, y1] = keptBox([-100, 0, 20_192, 7100], 1500, 1500)
    expect([x0, y0, y1]).toEqual([-100, 0, 7100])
    expect((x1 - x0) * (y1 - y0)).toBeGreaterThan(LARGEST_LAYER.area - 7100)
  })

  it('a layer no part of which could be kept stays where it is', async () => {
    const doc = new PictureDoc(8000, 4000, marked(8000, 4000))
    crop(doc, [0, 0, 100, 100])
    const before = doc.layer.outside
    const { failure } = (await applyImageOps(doc, [{ op: 'move', dx: 4000, dy: 4000 }])) as {
      failure?: unknown
    }
    expect(failure).toBeUndefined()
    const kept = doc.layer.outside
    const refused = await applyImageOps(doc, [
      { op: 'move', dx: 4000, dy: 4000 },
      { op: 'move', dx: 4000, dy: 4000 },
    ])
    expect(JSON.stringify(refused)).toContain('too far from the canvas')
    expect(doc.layer.outside).toBe(kept)
    expect(kept).not.toBe(before)
  })

  it('a move past the limit cuts what lies past it alone, and the file opens with the rest', () => {
    const doc = new PictureDoc(8000, 2, marked(8000, 2))
    crop(doc, [0, 0, 100, 2])
    move(doc, 7000, 0)
    move(doc, 7000, 0)
    expect(wholeBox(doc.layer)).toEqual([0, 0, LARGEST_LAYER.side, 2])
    const rest = wholeLayer(doc.layer).pixels.data
    expect([...rest.subarray(14_000 * 4, 14_000 * 4 + 4)]).toEqual([0, 0, 0, 255])
    for (const open of Object.values(reopened))
      expect(contentBounds(open(doc))).toEqual([14_000, 0, LARGEST_LAYER.side, 2])
  })
})
