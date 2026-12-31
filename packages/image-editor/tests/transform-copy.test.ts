// SPDX-License-Identifier: Apache-2.0
// What moving a large layer costs (docs/spec/image-editor.md, Tools › Move): a move by whole
// pixels copies its pixels, and nothing is sampled for a selection that is not there.
import { expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { movedOut } from '../src/outside'
import { blank, sample } from '../src/pixels'
import {
  boxQuad,
  flipH,
  rotate,
  scale,
  transformPixels,
  type Box,
  type Point,
  type Quad,
} from '../src/transform'
import { contentBounds, copyOver, splitWhole, wholeLayer, type Outside } from '../src/whole'

vi.mock('../src/pixels', async (actual) => {
  const real = await actual<typeof import('../src/pixels')>()
  return { ...real, sample: vi.fn(real.sample) }
})

const box: Box = [2, 1, 12, 9]
/** a picture with every kind of alpha inside `box`, and some pixels outside it */
function picture() {
  const p = blank(16, 12)
  for (let i = 0; i < p.data.length; i++) p.data[i] = (i * 37) % 256
  for (let i = 3; i < p.data.length; i += 4) p.data[i] = [0, 255, 128, 3][(i >> 2) % 4]!
  return p
}
const by = (dx: number, dy: number) => boxQuad(box).map(([x, y]) => [x + dx, y + dy]) as Quad
const mask = new Uint8Array(16 * 12)
for (let y = 1; y < 9; y++) for (let x = 2; x < 12; x++) mask[y * 16 + x] = (x * y * 29) % 256

it.each([
  ['a layer', null, 3, 2],
  ['a layer partly off the canvas', null, -7, 9],
  ['a soft selection', mask, 3, -1],
])('%s moved by whole pixels is copied: the pixels sampling gives', (_, selected, dx, dy) => {
  vi.mocked(sample).mockClear()
  const [copied, sampled] = [picture(), picture()]
  const moved = transformPixels(copied, selected, box, by(dx, dy))
  expect(sample).not.toHaveBeenCalled()
  // a billionth of a pixel off takes the sampled way
  const reference = transformPixels(sampled, selected, box, by(dx + 1e-9, dy))
  // (the pixels are sampled in place, a selection by `sample`)
  if (selected) expect(sample).toHaveBeenCalled()
  // by alpha: a pixel that does not show may hold any colour
  const shown = ({ data }: typeof copied) =>
    [...data].map((v, i) => (i % 4 === 3 ? v : (v * data[i | 3]!) / 255))
  const want = shown(sampled)
  const off = shown(copied).map((v, i) => Math.abs(v - want[i]!))
  expect(Math.max(...off)).toBeLessThanOrEqual(1)
  // the sampled mask is rounded down: 135.99… is 135
  expect(moved?.length).toBe(reference?.length)
  for (const [i, v] of (moved ?? []).entries())
    expect(Math.abs(v - reference![i]!)).toBeLessThanOrEqual(1)
})

it('a cropped layer flips pixel for pixel without sampling', () => {
  vi.mocked(sample).mockClear()
  const p = picture()
  const row = p.data.slice(16 * 4, 32 * 4)
  transformPixels(p, null, box, flipH(boxQuad(box)))
  expect(p.data.slice(18 * 4, 19 * 4)).toEqual(row.slice(11 * 4, 12 * 4))
  expect(sample).not.toHaveBeenCalled()
})

it('a scaled layer without a selection samples each pixel once', () => {
  vi.mocked(sample).mockClear()
  transformPixels(picture(), null, box, scale(boxQuad(box), 0.5, 0.5, [2, 1]))
  expect(vi.mocked(sample).mock.calls.length).toBeLessThanOrEqual(5 * 4)
})

it('the free transform of a cropped layer gives what the uncropped picture gives', () => {
  // the picture at (8, 7) of a canvas that holds all of it, and cropped to 6 × 5 at (4, 3) of it
  const room = blank(40, 36)
  copyOver(room, 0, 0, picture(), 8, 7)
  const cut = splitWhole({ x: -4, y: -3, pixels: picture() }, 6, 5)
  const doc = new PictureDoc(6, 5, cut.pixels)
  const layer = Object.assign(doc.layers[0]!, { outside: cut.outside })
  const at = contentBounds(layer)!
  const quad = rotate(boxQuad(at), 30)
  const moving = { layer, base: cut.pixels.data.slice(), mask: null, box: at, copy: false }
  movedOut(doc, moving, quad, false)
  const made = wholeLayer({
    pixels: layer.pixels,
    outside: (moving as { outside?: Outside }).outside,
  })

  const by = ([x, y]: Point): Point => [x + 12, y + 10]
  const [[x0, y0], , [x1, y1]] = boxQuad(at).map(by) as Quad
  transformPixels(room, null, [x0, y0, x1, y1], quad.map(by) as Quad)
  const shown = (p: typeof room, dx: number, dy: number) => {
    const out: string[] = []
    for (let y = 0; y < p.height; y++)
      for (let x = 0; x < p.width; x++) {
        const px = p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)
        if (px[3]) out.push(`${x + dx},${y + dy}: ${px.join()}`)
      }
    return out
  }
  expect(shown(made.pixels, made.x, made.y)).toEqual(shown(room, -12, -10))
  expect(made.pixels.width).toBeGreaterThan(6)
})
