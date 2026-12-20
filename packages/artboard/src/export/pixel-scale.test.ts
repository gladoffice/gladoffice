// SPDX-License-Identifier: Apache-2.0
// Pixel-art pictures go to PowerPoint and Word pre-scaled by a whole factor with
// nearest-neighbour pixels (docs/spec/editors/design-styles.md, Pixel-art pictures).
import { unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { encodePng } from '@gladoffice/platform/png'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import type { ArtboardDocument, ImageElement } from '../types'
import { createDocument, createImage } from '../utils/factory'
import {
  docxPixelPicture,
  pixelFactor,
  upscaleNearest,
  withPixelScaled,
  type PixelCodec,
  type Pixels,
} from './pixel-scale'

/** a 16 × 16 sprite: every pixel its own colour, so a smoothed copy would show */
function sprite(size = 16): Pixels {
  const data = new Uint8ClampedArray(size * size * 4)
  for (let i = 0; i < size * size; i++)
    data.set([i % 256, (i * 7) % 256, (i * 13) % 256, 255], i * 4)
  return { width: size, height: size, data }
}

const pngUrl = (p: Pixels) =>
  `data:image/png;base64,${toBase64(encodePng(p.width, p.height, p.data))}`

/** our own encoder's PNG read back: RGBA rows behind a filter byte 0 each */
function readPng(src: string): Pixels {
  const bytes = fromBase64(src.slice(src.indexOf(',') + 1))
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  const [width, height] = [view.getUint32(16), view.getUint32(20)]
  let at = 8
  const idat: Uint8Array[] = []
  while (at < bytes.length) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    if (type === 'IDAT') idat.push(bytes.subarray(at + 8, at + 8 + length))
    at += 12 + length
  }
  const raw = unzlibSync(Uint8Array.from(idat.flatMap((part) => [...part])))
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    data.set(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4)
  return { width, height, data }
}

/** the test's codec: our own PNG writer and reader, no canvas */
const codec: PixelCodec = {
  decode: async (src) => (src.startsWith('data:image/png') ? readPng(src) : null),
  encode: (p) => pngUrl(p),
}

function deck(...elements: ImageElement[]): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = elements
  return doc
}

const pixel = (doc: ArtboardDocument, id: string) =>
  doc.pages[0]!.elements.find((el) => el.id === id) as ImageElement

describe('pixel-art pictures in Office', () => {
  it('the pre-scale factor is the smallest whole multiple that covers the drawn size, capped at 2048 px', () => {
    const grid = { width: 16, height: 16 }
    // 256 page px at 2 px per page px: 512 px, 32 × 16
    expect(pixelFactor(grid, { width: 256, height: 256 })).toBe(32)
    // not a whole multiple: the next one up covers it
    expect(pixelFactor(grid, { width: 100, height: 100 })).toBe(13)
    // the taller side decides
    expect(pixelFactor({ width: 16, height: 8 }, { width: 64, height: 100 })).toBe(25)
    // the longer side stays within 2048 px
    expect(pixelFactor(grid, { width: 4000, height: 4000 })).toBe(128)
    expect(pixelFactor({ width: 200, height: 100 }, { width: 4000, height: 2000 })).toBe(10)
    // already large enough, or too large to grow: 1
    expect(pixelFactor({ width: 600, height: 600 }, { width: 256, height: 256 })).toBe(1)
    expect(pixelFactor({ width: 3000, height: 10 }, { width: 3000, height: 10 })).toBe(1)
  })

  it('upscaleNearest repeats every pixel into a k × k block', () => {
    const small = { width: 2, height: 1, data: new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]) }
    expect([...upscaleNearest(small, 2).data]).toEqual([
      1, 2, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8, 5, 6, 7, 8, 1, 2, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8, 5, 6, 7,
      8,
    ])
  })

  it('a 16 x 16 pixelated picture placed at 256 x 256 px goes to PowerPoint as a whole-factor nearest-neighbour upscale', async () => {
    const source = sprite()
    const src = pngUrl(source)
    const doc = deck(
      createImage({ id: 'p', src, naturalAspect: 1, width: 256, height: 256, pixelated: true }),
    )
    const out = await withPixelScaled(doc, codec)
    const scaled = readPng(pixel(out, 'p').src)
    const k = scaled.width / source.width
    expect(k).toBe(32)
    expect(scaled.height).toBe(16 * k)
    // every k × k block is the one source pixel's colour; one comparison of the whole
    // picture, as 262,144 expects took 30 s on a loaded machine
    const expected = new Uint8Array(scaled.data.length)
    for (let y = 0; y < scaled.height; y++)
      for (let x = 0; x < scaled.width; x++) {
        const from = (Math.floor(y / k) * 16 + Math.floor(x / k)) * 4
        expected.set(source.data.subarray(from, from + 4), (y * scaled.width + x) * 4)
      }
    expect(Buffer.compare(Buffer.from(scaled.data), Buffer.from(expected))).toBe(0)
    // the document itself is not changed, and the flag stays on the copy
    expect(pixel(doc, 'p').src).toBe(src)
    expect(pixel(out, 'p').pixelated).toBe(true)
  })

  it('only the pages exported are pre-scaled', async () => {
    const src = pngUrl(sprite())
    const doc = deck(
      createImage({ id: 'p', src, naturalAspect: 1, width: 256, height: 256, pixelated: true }),
    )
    doc.pages.push({ ...doc.pages[0]!, id: 'second' })
    let decoded = 0
    const counting: PixelCodec = { ...codec, decode: (s) => (decoded++, codec.decode(s)) }
    const out = await withPixelScaled(doc, counting, [1])
    expect(out.pages[0]).toBe(doc.pages[0])
    expect((out.pages[1]!.elements[0] as ImageElement).src).not.toBe(src)
    expect(decoded).toBe(1)
    // no page asked for: nothing is decoded
    decoded = 0
    expect(await withPixelScaled(doc, counting, [])).toBe(doc)
    expect(decoded).toBe(0)
  })

  it('a picture without the flag keeps its original bytes', async () => {
    const src = pngUrl(sprite())
    const doc = deck(
      createImage({ id: 'smooth', src, naturalAspect: 1, width: 256, height: 256 }),
      // already large enough at its size: nothing to do either
      createImage({ id: 'small', src, naturalAspect: 1, width: 8, height: 8, pixelated: true }),
    )
    const out = await withPixelScaled(doc, codec)
    expect(out).toBe(doc)
    expect(pixel(out, 'smooth').src).toBe(src)
  })

  it('a plain pixelated picture goes to Word as its pre-scaled PNG at its box', async () => {
    const doc = deck(
      createImage({
        id: 'p',
        src: pngUrl(sprite()),
        naturalAspect: 1,
        width: 256,
        height: 256,
        pixelated: true,
      }),
    )
    const el = pixel(await withPixelScaled(doc, codec), 'p')
    const picture = docxPixelPicture(el)!
    expect(picture).toMatchObject({ width: 512, height: 512 })
    expect(toBase64(picture.data)).toBe(el.src.slice(el.src.indexOf(',') + 1))
    // anything drawn over it, or no flag: the rendered capture as before
    expect(docxPixelPicture({ ...el, pixelated: undefined })).toBeNull()
    expect(docxPixelPicture({ ...el, radius: 8 })).toBeNull()
    expect(docxPixelPicture({ ...el, rotation: 10 })).toBeNull()
    expect(docxPixelPicture({ ...el, flipH: true })).toBeNull()
    expect(docxPixelPicture({ ...el, cropScale: 2 })).toBeNull()
    expect(docxPixelPicture({ ...el, filters: { ...el.filters, blur: 2 } })).toBeNull()
    expect(
      docxPixelPicture({ ...el, shadow: { x: 2, y: 2, blur: 4, color: '#000000' } }),
    ).toBeNull()
    expect(docxPixelPicture({ ...el, src: 'data:image/webp;base64,AAAA' })).toBeNull()
  })
})
