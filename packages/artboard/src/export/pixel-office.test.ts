// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Finished PowerPoint and Word files of a page with pixel art (docs/spec/editors/design-styles.md,
// Pixel-art pictures): the picture in the file is the whole-factor nearest-neighbour upscale,
// and Word never takes a sprite's own bytes where a group around it clips it.
import { strFromU8, unzipSync } from 'fflate'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { encodePng } from '@gladoffice/platform/png'
import { dataUrlBytes, toBase64 } from '@gladoffice/platform/base64'
import type { ArtboardDocument, CanvasElement, ImageElement } from '../types'
import { createDocument, createGroup, createImage } from '../utils/factory'
import type { PixelCodec, Pixels } from './pixel-scale'

// jsdom has no canvas: the codec is our own PNG writer over known pixels, by source
const sources = vi.hoisted(() => new Map<string, Pixels>())
vi.mock('./pixel-scale', async (load) => {
  const actual = await load<typeof import('./pixel-scale')>()
  const codec: PixelCodec = {
    decode: async (src) => sources.get(src) ?? null,
    encode: (p) => `data:image/png;base64,${toBase64(encodePng(p.width, p.height, p.data))}`,
  }
  return { ...actual, pixelCodecInBrowser: codec }
})
// no page capture in jsdom: every captured element is skipped, so what reaches the file
// is only what the reader wrote itself
vi.mock('modern-screenshot', () => ({
  domToCanvas: async () => {
    throw new Error('no canvas in jsdom')
  },
}))
vi.mock('@gladoffice/fonts/picture', () => ({ pictureFonts: () => async () => false }))

/** a 4 × 4 sprite, every pixel its own colour */
function sprite(): { src: string; pixels: Pixels } {
  const data = new Uint8ClampedArray(4 * 4 * 4)
  for (let i = 0; i < 16; i++) data.set([i * 16, 255 - i * 16, (i * 37) % 256, 255], i * 4)
  const pixels = { width: 4, height: 4, data }
  const src = `data:image/png;base64,${toBase64(encodePng(4, 4, data))}`
  sources.set(src, pixels)
  return { src, pixels }
}

/** our encoder's PNG: its size from the IHDR */
const pngSize = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  return [view.getUint32(16), view.getUint32(20)]
}

function deck(elements: CanvasElement[]): ArtboardDocument {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = elements
  return doc
}

const media = (bytes: Uint8Array, folder: string) =>
  Object.entries(unzipSync(bytes)).filter(
    ([path]) => path.startsWith(folder) && path.endsWith('.png'),
  )

// jsdom lays nothing out: an element's box is its own style box, under its groups
const original = HTMLElement.prototype.getBoundingClientRect
beforeAll(() => {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } })
  // nor does it load pictures: each one is there at once
  Object.defineProperty(HTMLImageElement.prototype, 'complete', { get: () => true })
  globalThis.CSS ??= { escape: (s: string) => s } as typeof CSS
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    let [x, y] = [0, 0]
    const own = (e: HTMLElement) => {
      if (!e.hasAttribute('data-el-id')) return
      x += parseFloat(e.style.left) || 0
      y += parseFloat(e.style.top) || 0
    }
    own(this)
    for (let e = this.parentElement; e; e = e.parentElement) own(e)
    const w = parseFloat(this.style.width) || 800
    const h = parseFloat(this.style.height) || 600
    return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h } as DOMRect
  }
})
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = original
})

describe('pixel art in finished Office files', () => {
  it('a finished .pptx holds the whole-factor nearest-neighbour upscale of a pixelated picture', async () => {
    const { src } = sprite()
    const { toPptx } = await import('./pptx-file')
    const pixel = createImage({ src, naturalAspect: 1, width: 64, height: 64, pixelated: true })
    const { bytes } = await toPptx(deck([pixel]))
    const pngs = media(bytes, 'ppt/media/')
    expect(pngs).toHaveLength(1)
    // 64 page px at 2 px each: 128 px, 32 × 4
    expect(pngSize(pngs[0]![1])).toEqual([128, 128])
    // the flag off: the sprite's own bytes
    const smooth = await toPptx(deck([{ ...pixel, pixelated: undefined }]))
    expect([...media(smooth.bytes, 'ppt/media/')[0]![1]]).toEqual([...dataUrlBytes(src)])
  })

  it('a finished .docx takes a plain sprite as its upscale, and never a sprite a group clips', async () => {
    const { src } = sprite()
    const { exportDocx } = await import('./docx')
    const sheet = (els: CanvasElement[]) =>
      exportDocx(deck(els)).then(async (blob) => new Uint8Array(await blob.arrayBuffer()))
    const pixel = (): ImageElement =>
      createImage({ src, naturalAspect: 1, x: 100, y: 100, width: 64, height: 64, pixelated: true })

    const plain = media(await sheet([pixel()]), 'word/media/')
    expect(plain).toHaveLength(1)
    expect(pngSize(plain[0]![1])).toEqual([128, 128])

    // a group clipped to a circle around it: the sprite is captured as drawn (here: nothing)
    const clipped = createGroup({ children: [pixel()], x: 0, y: 0, width: 400, height: 400 })
    clipped.clipShape = { circle: [50, 50, 50] }
    expect(media(await sheet([clipped]), 'word/media/')).toHaveLength(0)
    // a plain group around it keeps the sprite's own upscale
    const open = createGroup({ children: [pixel()], x: 0, y: 0, width: 400, height: 400 })
    expect(media(await sheet([open]), 'word/media/')).toHaveLength(1)
    expect(strFromU8(unzipSync(await sheet([open]))['word/document.xml']!)).toContain('<w:drawing')
  })
})
