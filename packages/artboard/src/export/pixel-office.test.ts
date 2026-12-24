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
// no canvas in jsdom: a page capture is opaque white at its size, and a cut of it encodes as
// a real PNG or JPEG of that size, so the file shows what was captured and in which format
const JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  ),
  (c) => c.charCodeAt(0),
)
const encoded = (width: number, height: number, mime: string) =>
  new Blob(
    [
      (mime === 'image/jpeg'
        ? JPEG
        : encodePng(width, height, new Uint8Array(width * height * 4))
      ).slice(),
    ],
    { type: mime },
  )
const canvasLike = (width: number, height: number) => ({
  width,
  height,
  getContext: () => ({
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4).fill(255),
    }),
    drawImage: () => {},
  }),
  toBlob: (done: (b: Blob) => void, mime: string) => done(encoded(width, height, mime)),
})
vi.mock('modern-screenshot', () => ({
  domToCanvas: async (_node: Node, o: { scale?: number }) =>
    canvasLike(800 * (o.scale ?? 1), 600 * (o.scale ?? 1)),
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
    // a design's 64 px are 96 of a slide's; at 2 px each: 192 px, 32 × 6
    expect(pngSize(pngs[0]![1])).toEqual([192, 192])
    // the flag off: the sprite's own bytes
    const smooth = await toPptx(deck([{ ...pixel, pixelated: undefined }]))
    expect([...media(smooth.bytes, 'ppt/media/')[0]![1]]).toEqual([...dataUrlBytes(src)])
  })

  it('a finished .docx takes a plain sprite as its upscale, and never a sprite a group clips', async () => {
    const { src } = sprite()
    // the cut of a capture is a canvas of the page's own (cropToInk)
    const canvas = HTMLCanvasElement.prototype as unknown as Record<string, unknown>
    canvas.getContext = function (this: HTMLCanvasElement) {
      return canvasLike(this.width, this.height).getContext()
    }
    canvas.toBlob = function (this: HTMLCanvasElement, done: (b: Blob) => void, mime: string) {
      done(encoded(this.width, this.height, mime))
    }
    const { exportDocx } = await import('./docx')
    const sheet = (els: CanvasElement[]) =>
      exportDocx(deck(els)).then(async (blob) => new Uint8Array(await blob.arrayBuffer()))
    const pixel = (): ImageElement =>
      createImage({ src, naturalAspect: 1, x: 100, y: 100, width: 64, height: 64, pixelated: true })

    /** the file's pictures: PNG sizes, and how many are not PNG */
    const pictures = async (els: CanvasElement[]) => {
      const files = Object.entries(unzipSync(await sheet(els))).filter(
        ([path]) => path.startsWith('word/media/') && !path.endsWith('/'),
      )
      const png = files.filter(([path]) => path.endsWith('.png'))
      return { png: png.map(([, b]) => pngSize(b)), other: files.length - png.length }
    }

    // a plain sprite: its own upscale, and nothing captured
    expect(await pictures([pixel()])).toEqual({ png: [[128, 128]], other: 0 })

    // a group clipped to a circle around it: the sprite as drawn, captured as a PNG (pixel
    // art keeps its colours: never JPEG), never its own bytes
    const clipped = createGroup({ children: [pixel()], x: 0, y: 0, width: 400, height: 400 })
    clipped.clipShape = { circle: [50, 50, 50] }
    const cut = await pictures([clipped])
    expect(cut.other).toBe(0)
    expect(cut.png).toHaveLength(1)
    expect(cut.png[0]).not.toEqual([128, 128])

    // half off the page: the page hides its left half, so it is captured as drawn too
    const edge = await pictures([{ ...pixel(), x: -32 }])
    expect(edge.other).toBe(0)
    expect(edge.png).toHaveLength(1)
    expect(edge.png[0]).not.toEqual([128, 128])

    // a plain group around it keeps the sprite's own upscale
    const open = createGroup({ children: [pixel()], x: 0, y: 0, width: 400, height: 400 })
    expect(await pictures([open])).toEqual({ png: [[128, 128]], other: 0 })
    expect(strFromU8(unzipSync(await sheet([open]))['word/document.xml']!)).toContain('<w:drawing')
  })
})
