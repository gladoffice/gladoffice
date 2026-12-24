// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The save options of a Save As (docs/spec/image-editor.md, Full image editor → Formats,
// Save options): a PNG with a palette, GIF colors, dithering and frame timing, compressed
// TIFF, lossless WebP and the card that shows them.
import { install } from '../src/layers/model'
import { framesOf } from '../src/animation/frames'
import { crc32, inflateSync } from 'node:zlib'
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decode, encodeLayers, type LayerData } from '../src/codec'
import { docFrom } from '../src/doc'
import type { FormatRequest } from '../src/formats/formats.worker'
import Quality from '../src/formats/Quality.svelte'
import type { SaveOptions } from '../src/formats/save-options'
import { decodeTiff, encodeTiff } from '../src/formats/tiff'
import { webpLossless } from '../src/formats/webp-lossless'
import { en } from '../src/i18n'
import { blank, type Pixels } from '../src/pixels'
import type { ToolContext } from '../src/tools/context'
import { gifDelays as delaysOf, timedGif as animated } from './gif-fixture'
import { entries, pick } from './pick'

// the format worker's answers, without a worker
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: FormatRequest) => {
    switch (request.op) {
      case 'decode-gif':
        return (
          (await import('../src/formats/gif-frames')).gifFrames(request.bytes) ?? { still: true }
        )
      case 'encode-gif-frames':
        return {
          bytes: (await import('../src/animation/gif-out')).encodeGifFrames(
            request.frames,
            request.width,
            request.height,
            request.plays,
            request.colors,
            request.dither,
          ),
        }
      case 'encode-gif':
        return {
          bytes: (await import('../src/formats/gif')).encodeGif(
            request.layers,
            request.width,
            request.height,
            request.options,
          ),
        }
      case 'encode-png':
        return {
          bytes: (await import('../src/formats/png-indexed')).indexedPng(
            request.pixels,
            request.colors,
            request.dither,
          ),
        }
      default:
        throw new Error(request.op)
    }
  },
}))

afterEach(() => {
  document.body.innerHTML = ''
})

/** a picture with smooth gradients (many colors), a transparent corner and a half-transparent band */
function photo(width = 64, height = 48): Pixels {
  const p = blank(width, height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      p.data.set(
        [
          (x * 255) / width,
          (y * 255) / height,
          ((x + y) * 255) / (width + height),
          x < 4 && y < 4 ? 0 : y < 8 ? 128 : 255,
        ],
        i,
      )
    }
  return p
}
const layer = (pixels: Pixels, extra: Partial<LayerData> = {}): LayerData => ({
  name: '',
  visible: true,
  opacity: 1,
  pixels,
  ...extra,
})
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())

/** an indexed PNG read back with node's zlib (CRCs checked): its header, palette and pixels */
function readIndexedPng(png: Uint8Array) {
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const chunks: Record<string, Uint8Array> = {}
  const idat: Uint8Array[] = []
  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8))
    const data = png.subarray(at + 8, at + 8 + length)
    expect(view.getUint32(at + 8 + length)).toBe(crc32(png.subarray(at + 4, at + 8 + length)))
    if (type === 'IDAT') idat.push(data)
    else chunks[type] = data
    at += 12 + length
  }
  const head = new DataView(chunks.IHDR!.buffer, chunks.IHDR!.byteOffset)
  const [width, height, depth, colorType] = [
    head.getUint32(0),
    head.getUint32(4),
    chunks.IHDR![8]!,
    chunks.IHDR![9]!,
  ]
  const raw = inflateSync(Buffer.concat(idat))
  const plte = chunks.PLTE!
  const trns = chunks.tRNS ?? new Uint8Array(0)
  const stride = Math.ceil((width * depth) / 8)
  const pixels = blank(width, height)
  for (let y = 0; y < height; y++) {
    expect(raw[y * (stride + 1)]).toBe(0)
    for (let x = 0; x < width; x++) {
      const byte = raw[y * (stride + 1) + 1 + Math.floor((x * depth) / 8)]!
      const v = (byte >> (8 - depth - ((x * depth) % 8))) & ((1 << depth) - 1)
      pixels.data.set(
        [plte[v * 3]!, plte[v * 3 + 1]!, plte[v * 3 + 2]!, v < trns.length ? trns[v]! : 255],
        (y * width + x) * 4,
      )
    }
  }
  return { width, height, depth, colorType, paletteSize: plte.length / 3, pixels }
}

const distinct = (p: Pixels) =>
  new Set(
    Array.from({ length: p.data.length / 4 }, (_, i) => p.data.subarray(i * 4, i * 4 + 4).join()),
  ).size

describe('save options', () => {
  it('an indexed PNG reads back with at most the chosen number of colors', async () => {
    const p = photo()
    expect(distinct(p)).toBeGreaterThan(1000)
    for (const colors of [64, 16]) {
      const png = readIndexedPng(
        await bytesOf(await encodeLayers([layer(p)], p.width, p.height, 'image/png', { colors })),
      )
      expect(png.colorType).toBe(3)
      expect([png.width, png.height]).toEqual([64, 48])
      expect(png.paletteSize).toBeLessThanOrEqual(colors)
      expect(png.depth).toBe(colors === 16 ? 4 : 8)
      expect(distinct(png.pixels)).toBeLessThanOrEqual(colors)
      // the transparent corner stays transparent, the half-transparent band translucent
      expect(png.pixels.data[3]).toBe(0)
      const band = png.pixels.data[(5 * 64 + 30) * 4 + 3]!
      expect(band > 0 && band < 255).toBe(true)
      // and the colors stay close
      let error = 0
      for (let i = 0; i < p.data.length; i += 4)
        if (p.data[i + 3] === 255) error += Math.abs(p.data[i]! - png.pixels.data[i]!)
      expect(error / (64 * 40)).toBeLessThan(colors === 64 ? 12 : 24)
    }
  })

  it('fewer colors make a smaller PNG and GIF', async () => {
    const p = photo(128, 96)
    const size = async (type: 'image/png' | 'image/gif', options: SaveOptions) =>
      (await encodeLayers([layer(p)], p.width, p.height, type, options)).size
    expect(await size('image/png', { colors: 16 })).toBeLessThan(
      await size('image/png', { colors: 256 }),
    )
    expect(await size('image/png', { colors: 256 })).toBeLessThan(p.data.length / 2)
    expect(await size('image/gif', { colors: 16 })).toBeLessThan(
      await size('image/gif', { colors: 256 }),
    )
  })

  it('dithering mixes palette colors', async () => {
    // a gentle grey ramp in two colors: plain, each half is one color; dithered, the mean of
    // each column follows the ramp
    const p = blank(64, 16)
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 64; x++) p.data.set([x * 4, x * 4, x * 4, 255], (y * 64 + x) * 4)
    const middle = (q: Pixels) =>
      new Set(Array.from({ length: 16 }, (_, y) => q.data[(y * 64 + 32) * 4])).size
    const columnError = async (dither: boolean) => {
      const png = readIndexedPng(
        await bytesOf(await encodeLayers([layer(p)], 64, 16, 'image/png', { colors: 2, dither })),
      )
      expect(png.depth).toBe(1)
      let error = 0
      for (let x = 0; x < 64; x++) {
        let sum = 0
        for (let y = 0; y < 16; y++) sum += png.pixels.data[(y * 64 + x) * 4]!
        error += Math.abs(sum / 16 - x * 4)
      }
      return { error: error / 64, colors: distinct(png.pixels), middle: middle(png.pixels) }
    }
    const plain = await columnError(false)
    const dithered = await columnError(true)
    expect(dithered.colors).toBeLessThanOrEqual(2)
    // the middle column is one color plain, both dithered; the columns follow the ramp better
    expect([plain.middle, dithered.middle]).toEqual([1, 2])
    expect(dithered.error).toBeLessThan(plain.error * 0.75)
  })

  it('GIF frame delays survive open, save and open', async () => {
    const opened = await decode(new Blob([animated([50, 200, 700]).slice()], { type: 'image/gif' }))
    const doc = docFrom(opened, 'Background')
    // the Frames group is a layer group: the editor composites and edits it with the layer model
    install(doc)
    expect(framesOf(doc.layers).map((l) => l.delay)).toEqual([50, 200, 700])
    // the delay stays with its layer through edits and undo
    doc.duplicateLayer(1)
    expect(framesOf(doc.layers).map((l) => l.delay)).toEqual([50, 200, 200, 700])
    doc.undo()
    doc.removeLayer(0)
    doc.undo()
    expect(framesOf(doc.layers).map((l) => l.delay)).toEqual([50, 200, 700])
    // a plain save (no options) and the card's start for such a picture keep the timing
    const { startOptions } = await import('../src/formats/save-options')
    expect(startOptions('image/gif', true).original).toBe(true)
    for (const options of [undefined, startOptions('image/gif', true)]) {
      const saved = await bytesOf(
        await encodeLayers(doc.layers, doc.width, doc.height, 'image/gif', options),
      )
      expect(delaysOf(saved)).toEqual([50, 200, 700])
      const again = docFrom(
        await decode(new Blob([saved.slice()], { type: 'image/gif' })),
        'Background',
      )
      expect(framesOf(again.layers).map((l) => l.delay)).toEqual([50, 200, 700])
    }
  })

  it('a GIF without original timing takes the frame delay', async () => {
    const doc = docFrom(
      await decode(new Blob([animated([50, 200, 700]).slice()], { type: 'image/gif' })),
      'Background',
    )
    const saved = await bytesOf(
      await encodeLayers(doc.layers, doc.width, doc.height, 'image/gif', {
        colors: 32,
        original: false,
        delay: 250,
      }),
    )
    expect(delaysOf(saved)).toEqual([250, 250, 250])
    // a frame without a delay of its own takes the frame delay too
    const fresh = [layer(blank(8, 4)), layer(blank(8, 4), { delay: 40 })]
    expect(
      delaysOf(
        await bytesOf(await encodeLayers(fresh, 8, 4, 'image/gif', { delay: 300, original: true })),
      ),
    ).toEqual([300, 40])
  })

  it('a still GIF with a second layer saves as one picture, until a Frame delay is chosen', async () => {
    const still = [layer(blank(8, 4)), layer(blank(8, 4))]
    const frames = async (options?: SaveOptions) =>
      delaysOf(await bytesOf(await encodeLayers(still, 8, 4, 'image/gif', options))).length
    expect(await frames()).toBe(1)
    // the options kept from a Save As with one layer, when the card had no Frame delay
    expect(await frames({ colors: 64, dither: true })).toBe(1)
    expect(await frames({ colors: 64, delay: 100 })).toBe(2)
  })

  it('a compressed TIFF reads back identical and is smaller', () => {
    // large enough for several strips and for LZW to fill and clear its table
    const p = photo(300, 260)
    for (let i = 0; i < p.data.length; i += 4 * 7) p.data[i] = (i * 13) & 255
    const plain = encodeTiff(p)
    for (const compression of ['lzw', 'deflate'] as const) {
      const tiff = encodeTiff(p, compression)
      const back = decodeTiff(tiff)
      expect([back.width, back.height]).toEqual([300, 260])
      expect(Buffer.from(back.data).equals(Buffer.from(p.data))).toBe(true)
      expect(tiff.length).toBeLessThan(plain.length * 0.7)
    }
    // a picture of one pixel and noise (LZW's table fills with no repeats) round-trips too
    const noise = blank(97, 41)
    let seed = 9
    for (let i = 0; i < noise.data.length; i++)
      noise.data[i] = (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 7
    for (const p of [blank(1, 1), noise])
      for (const compression of ['lzw', 'deflate'] as const)
        expect(
          Buffer.from(decodeTiff(encodeTiff(p, compression)).data).equals(Buffer.from(p.data)),
        ).toBe(true)
  })

  it("lossless WebP is a VP8L stream of the picture's size", () => {
    const p = photo(97, 61)
    const webp = webpLossless(p)
    const text = (from: number, to: number) => String.fromCharCode(...webp.subarray(from, to))
    const view = new DataView(webp.buffer, webp.byteOffset)
    expect([text(0, 4), text(8, 12), text(12, 16)]).toEqual(['RIFF', 'WEBP', 'VP8L'])
    expect(view.getUint32(4, true)).toBe(webp.length - 8)
    expect(webp[20]).toBe(0x2f)
    const bits = view.getUint32(21, true)
    expect([(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1, (bits >>> 28) & 1]).toEqual([
      97, 61, 1,
    ])
    // far smaller than the pixels (the smooth picture predicts well)
    expect(webp.length).toBeLessThan(p.data.length / 4)
  })

  it("the save options card shows each format's options", async () => {
    const ctx = {
      t: (key: keyof typeof en, params?: Record<string, string>) =>
        en[key].replace(/\{(\w+)\}/g, (_, k: string) => params?.[k] ?? ''),
    } as unknown as ToolContext
    const show = (props: Record<string, unknown>) => {
      const answers: (SaveOptions | null)[] = []
      const measured: SaveOptions[] = []
      const { container, unmount } = render(Quality, {
        props: {
          ctx,
          close: () => {},
          measure: async (o: SaveOptions) => (measured.push(o), 1234),
          done: (o: SaveOptions | null) => answers.push(o),
          ...props,
        } as never,
      })
      const $ = <T extends HTMLElement>(s: string) => container.querySelector<T>(s)
      return {
        $,
        answers,
        measured,
        unmount,
        title: () =>
          container.querySelector('h2, [role="heading"], .pe-dialog-title')?.textContent ??
          container.textContent,
      }
    }
    // PNG: colors (full color first) and dithering, off until a palette is chosen
    const png = show({ type: 'image/png', start: { colors: 0, dither: false } })
    expect(png.title()).toContain('PNG options')
    expect(png.$('[data-pe-quality-slider]')).toBeNull()
    const colors = png.$<HTMLElement>('[data-pe-save-colors]')!
    expect(entries(colors).map((o) => o.label)).toEqual([
      'Full color',
      '256',
      '128',
      '64',
      '32',
      '16',
    ])
    expect(png.$<HTMLInputElement>('[data-pe-save-dither]')!.disabled).toBe(true)
    pick(colors, 64)
    expect(png.$<HTMLInputElement>('[data-pe-save-dither]')!.disabled).toBe(false)
    await fireEvent.click(png.$('[data-pe-save-dither]')!)
    await waitFor(() =>
      expect(png.$('[data-pe-quality-size]')!.textContent).toMatch(/^File size: /),
    )
    expect(png.measured.at(-1)).toEqual({ colors: 64, dither: true })
    await fireEvent.click(png.$('[data-pe-quality-ok]')!)
    expect(png.answers).toEqual([{ colors: 64, dither: true }])
    png.unmount()

    // GIF opened with its timing: Use original timing is on and the delay waits
    const gif = show({
      type: 'image/gif',
      start: { colors: 256, dither: false, delay: 100, original: true },
      frames: 3,
      timed: true,
    })
    expect(entries(gif.$('[data-pe-save-colors]')).map((o) => o.label)).toEqual([
      '256',
      '128',
      '64',
      '32',
      '16',
    ])
    expect(gif.$<HTMLInputElement>('[data-pe-save-original]')!.checked).toBe(true)
    expect(gif.$<HTMLInputElement>('[data-pe-save-delay]')!.disabled).toBe(true)
    await fireEvent.click(gif.$('[data-pe-save-original]')!)
    await fireEvent.input(gif.$('[data-pe-save-delay]')!, { target: { value: '250' } })
    await fireEvent.click(gif.$('[data-pe-quality-ok]')!)
    expect(gif.answers).toEqual([{ colors: 256, dither: false, delay: 250, original: false }])
    gif.unmount()
    // a still GIF has no timing; a new animation has the delay without Use original timing
    const still = show({ type: 'image/gif', start: { colors: 256 }, frames: 1 })
    expect(still.$('[data-pe-save-delay]')).toBeNull()
    await fireEvent.click(still.$('[data-pe-quality-ok]')!)
    expect(still.answers).toEqual([{ colors: 256, dither: false }])
    still.unmount()
    const fresh = show({
      type: 'image/gif',
      start: { colors: 256, delay: 100, original: false },
      frames: 2,
    })
    expect(fresh.$('[data-pe-save-original]')).toBeNull()
    expect(fresh.$<HTMLInputElement>('[data-pe-save-delay]')!.disabled).toBe(false)
    fresh.unmount()

    // TIFF: compression
    const tiff = show({ type: 'image/tiff', start: { compression: 'none' } })
    const compression = tiff.$<HTMLElement>('[data-pe-save-compression]')!
    expect(entries(compression).map((o) => o.label)).toEqual(['None', 'LZW', 'Deflate'])
    pick(compression, 'lzw')
    await fireEvent.click(tiff.$('[data-pe-quality-ok]')!)
    expect(tiff.answers).toEqual([{ compression: 'lzw' }])
    tiff.unmount()

    // WebP: Lossless disables the quality slider
    const webp = show({ type: 'image/webp', start: { quality: 90, lossless: false } })
    expect(webp.$<HTMLInputElement>('[data-pe-quality-slider]')!.disabled).toBe(false)
    await fireEvent.click(webp.$('[data-pe-save-lossless]')!)
    expect(webp.$<HTMLInputElement>('[data-pe-quality-slider]')!.disabled).toBe(true)
    await fireEvent.click(webp.$('[data-pe-quality-ok]')!)
    expect(webp.answers).toEqual([{ quality: 90, lossless: true }])
    webp.unmount()
  })
})
