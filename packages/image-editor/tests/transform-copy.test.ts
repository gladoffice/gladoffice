// SPDX-License-Identifier: Apache-2.0
// What moving a large layer costs (docs/spec/image-editor.md, Tools › Move): a move by whole
// pixels copies its pixels, and nothing is sampled for a selection that is not there.
import { expect, it, vi } from 'vitest'
import { blank, sample } from '../src/pixels'
import { boxQuad, flipH, scale, transformPixels, type Box, type Quad } from '../src/transform'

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
  expect(sample).toHaveBeenCalled()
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
