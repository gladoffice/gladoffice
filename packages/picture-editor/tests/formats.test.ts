// SPDX-License-Identifier: Apache-2.0
// docs/spec/picture-editor.md, Formats: the formats loaded on use, round trip
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { readSource, sniff, typeFor, type LayerData } from '../src/codec'
import { blank, type Pixels } from '../src/pixels'

function pattern(w: number, h: number, alpha = 255): Pixels {
  const p = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) p.data.set([x * 20, y * 30, (x + y) * 10, alpha], (y * w + x) * 4)
  return p
}
function square(w: number, h: number, x0: number, rgba: number[]): Pixels {
  const p = blank(w, h)
  for (let y = 0; y < h; y++) for (let x = x0; x < x0 + 2; x++) p.data.set(rgba, (y * w + x) * 4)
  return p
}
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))

describe('formats', () => {
  it('the first bytes tell TIFF, PSD and HEIC from the formats the browser opens', () => {
    const bytes = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)))
    expect(sniff(bytes('II*\0rest'))).toBe('tiff')
    expect(sniff(bytes('MM\0*rest'))).toBe('tiff')
    expect(sniff(bytes('8BPS\0\x01'))).toBe('psd')
    expect(sniff(fixture('tiny.heic'))).toBe('heic')
    expect(sniff(bytes('\0\0\0\x1cftypavif\0\0\0\0avifmif1miaf'))).toBeNull()
    expect(sniff(bytes('\x89PNG\r\n\x1a\n'))).toBeNull()
    expect(typeFor('a.TIF')).toBe('image/tiff')
    expect(typeFor('a.psd')).toBe('image/vnd.adobe.photoshop')
    expect(typeFor('a.avif')).toBe('image/avif')
    expect(typeFor('a.gif')).toBe('image/gif')
  })

  it('TIFF round-trips the pixels', async () => {
    const { decodeTiff, encodeTiff } = await import('../src/formats/tiff')
    const p = pattern(6, 5, 200)
    const back = decodeTiff(encodeTiff(p))
    expect([back.width, back.height]).toEqual([6, 5])
    expect([...back.data]).toEqual([...p.data])
    // a TIFF written elsewhere (ImageMagick, LZW)
    const other = decodeTiff(fixture('tiny-lzw.tif'))
    expect([other.width, other.height]).toEqual([4, 3])
    expect([...other.data.subarray(0, 4)]).toEqual([255, 0, 0, 255])
  })

  it('PSD keeps the layers, their names, visibility and opacity', async () => {
    const { decodePsd, encodePsd } = await import('../src/formats/psd')
    const layers: LayerData[] = [
      { name: 'Back', visible: true, opacity: 1, pixels: pattern(8, 4) },
      { name: 'Red', visible: false, opacity: 0.5, pixels: square(8, 4, 2, [255, 0, 0, 255]) },
      { name: 'Blue', visible: true, opacity: 1, pixels: square(8, 4, 5, [0, 0, 255, 255]) },
    ]
    const back = decodePsd(encodePsd(layers, 8, 4, pattern(8, 4)))
    expect([back.width, back.height]).toEqual([8, 4])
    expect(back.layers.map((l) => [l.name, l.visible, Math.round(l.opacity * 100)])).toEqual([
      ['Back', true, 100],
      ['Red', false, 50],
      ['Blue', true, 100],
    ])
    for (const [i, layer] of layers.entries())
      expect([...back.layers[i]!.pixels.data], layer.name).toEqual([...layer.pixels.data])
    // a PSD written elsewhere (ImageMagick): a layer at an offset lands there
    const other = decodePsd(fixture('layers.psd'))
    expect(other.layers.map((l) => l.name)).toEqual(['Paper', 'Dot'])
    const dot = other.layers[1]!.pixels
    expect([dot.width, dot.height]).toEqual([40, 30])
    expect([...dot.data.subarray((6 * 40 + 6) * 4, (6 * 40 + 6) * 4 + 4)]).toEqual([255, 0, 0, 255])
    expect(dot.data[3]).toBe(0)
  })

  it('animated GIF has one frame per visible layer', async () => {
    const { encodeGif, FRAME_MS } = await import('../src/formats/gif')
    const layers: LayerData[] = [
      { name: '1', visible: true, opacity: 1, pixels: square(8, 4, 0, [255, 0, 0, 255]) },
      { name: 'hidden', visible: false, opacity: 1, pixels: square(8, 4, 2, [0, 255, 0, 255]) },
      { name: '2', visible: true, opacity: 1, pixels: square(8, 4, 4, [0, 0, 255, 255]) },
    ]
    const gif = encodeGif(layers, 8, 4)
    expect(String.fromCharCode(...gif.subarray(0, 6))).toBe('GIF89a')
    // graphic control extensions: one a frame, each with the delay in hundredths
    const controls: number[] = []
    for (let i = 0; i + 5 < gif.length; i++)
      if (gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 4) controls.push(gif[i + 4]! | (gif[i + 5]! << 8))
    expect(controls).toEqual([FRAME_MS / 10, FRAME_MS / 10])
    // it loops (NETSCAPE2.0)
    expect(String.fromCharCode(...gif)).toContain('NETSCAPE2.0')
  })

  it('AVIF export writes an AVIF the decoder reads back', async () => {
    const { avifBytes } = await import('../src/formats/avif-encode')
    const p = pattern(16, 12)
    const wasm = (path: string) =>
      new Uint8Array(readFileSync(new URL(`../../../node_modules/@jsquash/avif/codec/${path}`, import.meta.url)))
    const avif = await avifBytes(p, 100, wasm('enc/avif_enc.wasm'))
    expect(String.fromCharCode(...avif.subarray(4, 12))).toBe('ftypavif')
    const { default: decode, init } = await import('@jsquash/avif/decode.js')
    await init({ wasmBinary: wasm('dec/avif_dec.wasm') })
    const back = await decode(avif.buffer as ArrayBuffer)
    expect([back!.width, back!.height]).toEqual([16, 12])
    // lossy, but close
    let diff = 0
    for (let i = 0; i < p.data.length; i++) diff = Math.max(diff, Math.abs(p.data[i]! - back!.data[i]!))
    expect(diff).toBeLessThan(40)
  })

  it('the HEIF reader finds the HEVC picture, and the tiles of a grid in order', async () => {
    const { readHeif } = await import('../src/formats/heic')
    const single = readHeif(fixture('tiny.heic'))
    expect([single.width, single.height, single.tiles.length, single.columns]).toEqual([64, 48, 1, 1])
    expect(single.codec).toMatch(/^hvc1\.\d+\.[0-9A-F]+\.[LH]\d+/)
    // the tile is length-prefixed NAL units filling its bytes
    const tile = single.tiles[0]!
    let at = 0
    while (at < tile.length) at += 4 + ((tile[at]! << 24) | (tile[at + 1]! << 16) | (tile[at + 2]! << 8) | tile[at + 3]!)
    expect(at).toBe(tile.length)
    // a grid of two tiles side by side, turned a quarter, as iPhone photos are made
    const grid = readHeif(gridHeif(single.description))
    expect([grid.width, grid.height, grid.columns, grid.turns, grid.mirror]).toEqual([100, 50, 2, 1, null])
    expect(grid.tiles.map((t) => [...t])).toEqual([[1, 1, 1], [2, 2, 2]])
    expect(grid.codec).toBe(single.codec)
  })
})

/** a HEIF file with a 2 × 1 grid of fake tiles (the reader does not decode them) */
function gridHeif(hvcc: Uint8Array): Uint8Array {
  const u8 = (...n: number[]) => n
  const u16 = (n: number) => [n >> 8, n & 255]
  const u32 = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]
  const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0))
  const box = (type: string, ...body: number[][]) => {
    const payload = body.flat()
    return [...u32(payload.length + 8), ...ascii(type), ...payload]
  }
  const full = (type: string, version: number, flags: number, ...body: number[][]) =>
    box(type, [version, 0, 0, flags], ...body)
  const infe = (id: number, type: string) => full('infe', 2, 0, u16(id), u16(0), ascii(type), [0])
  const meta = (mdatAt: number) =>
    full(
      'meta', 0, 0,
      full('hdlr', 0, 0, u32(0), ascii('pict'), u32(0), u32(0), u32(0), [0]),
      full('pitm', 0, 0, u16(1)),
      full('iinf', 0, 0, u16(3), infe(1, 'grid'), infe(2, 'hvc1'), infe(3, 'hvc1')),
      full('iref', 0, 0, box('dimg', u16(1), u16(2), u16(2), u16(3))),
      box(
        'iprp',
        box('ipco', box('hvcC', [...hvcc]), full('ispe', 0, 0, u32(100), u32(50)), box('irot', u8(1))),
        full('ipma', 0, 0, u32(3), u16(1), [2, 2, 3], u16(2), [1, 1], u16(3), [1, 1]),
      ),
      full(
        'iloc', 1, 0, u16(0x4400), u16(3),
        u16(1), u16(1), u16(0), u16(1), u32(0), u32(8),
        u16(2), u16(0), u16(0), u16(1), u32(mdatAt), u32(3),
        u16(3), u16(0), u16(0), u16(1), u32(mdatAt + 3), u32(3),
      ),
      box('idat', [0, 0, 0, 1], u16(100), u16(50)),
    )
  const ftyp = box('ftyp', ascii('heic'), u32(0), ascii('mif1heic'))
  const head = ftyp.length + meta(0).length + 8
  return new Uint8Array([...ftyp, ...meta(head), ...box('mdat', [1, 1, 1, 2, 2, 2])])
}

describe('picture sources', () => {
  it('a picture given as a data: URL is read without fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('CSP: data: is not in connect-src'))
    try {
      const png = await readSource('data:image/png;base64,iVBORw0KGgo=')
      expect(png.type).toBe('image/png')
      expect([...new Uint8Array(await png.arrayBuffer())]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      const svg = await readSource('data:image/svg+xml,%3Csvg%2F%3E')
      expect(svg.type).toBe('image/svg+xml')
      expect(await svg.text()).toBe('<svg/>')
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })
})

describe('formats of the full editor', () => {
  it('a PDF page opens as a picture at the chosen page', async () => {
    const { openPdf, PAGE_DPI } = await import('../src/formats/pdf-page')
    const { colourPdf } = await import('./pdf-fixture')
    const wasm = new Uint8Array(
      readFileSync(new URL('../../../node_modules/@embedpdf/pdfium/dist/pdfium.wasm', import.meta.url)),
    )
    const pdf = colourPdf([
      { width: 72, height: 36, rgb: [1, 0, 0] },
      { width: 144, height: 72, rgb: [0, 0, 1] },
    ])
    const pages = await openPdf(pdf, wasm)
    try {
      expect(pages.count).toBe(2)
      // 150 dpi: 144 pt is 300 px
      const second = pages.render(1)
      expect(PAGE_DPI).toBe(150)
      expect([second.width, second.height]).toEqual([300, 150])
      expect([...second.data.subarray((75 * 300 + 150) * 4, (75 * 300 + 150) * 4 + 4)]).toEqual([0, 0, 255, 255])
      // a thumbnail, and the longer side's cap
      const thumb = pages.render(0, 50)
      expect([thumb.width, thumb.height]).toEqual([50, 25])
      expect([...thumb.data.subarray(0, 4)]).toEqual([255, 0, 0, 255])
    } finally {
      pages.close()
    }
  })
})
