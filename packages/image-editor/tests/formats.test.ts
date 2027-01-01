// SPDX-License-Identifier: Apache-2.0
// docs/spec/image-editor.md, Formats: the formats loaded on use, round trip
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { zlibSync } from 'fflate'
import { concat, encodePng, pngChunk } from '@gladoffice/platform/png'
import { decode, encodeLayers, readSource, sniff, typeFor, type LayerData } from '../src/codec'
import { en } from '../src/i18n'
import { blank, type Pixels } from '../src/pixels'

// the format worker's answers, without a worker
vi.mock('../src/formats/run', async () => ({
  runFormat: (await import('../src/formats/formats.worker')).answer,
}))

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
const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))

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

  it('a TIFF says its alpha is unassociated, so other programs read the same colours', async () => {
    const { encodeTiff } = await import('../src/formats/tiff')
    const UTIF = (await import('utif2')).default
    const p = pattern(6, 5, 128)
    for (const compression of ['none', 'lzw', 'deflate'] as const) {
      const [page] = UTIF.decode(new Uint8Array(encodeTiff(p, compression)).buffer)
      expect(page!.t338, compression).toEqual([2])
    }
  })

  it('a CMYK TIFF opens without a browser window, as RGB', async () => {
    const { decodeTiff } = await import('../src/formats/tiff')
    const UTIF = (await import('utif2')).default
    expect(typeof (globalThis as { window?: unknown }).window).toBe('undefined')
    // 2 × 1: pure cyan (C 255) and 50 % black (K 128), uncompressed, 4 samples
    const cmyk = new Uint8Array([255, 0, 0, 0, 0, 0, 0, 128])
    const ifd = {
      t256: [2],
      t257: [1],
      t258: [8, 8, 8, 8],
      t259: [1],
      t262: [5],
      t273: [1000],
      t277: [4],
      t278: [1],
      t279: [8],
      t284: [1],
    }
    const head = new Uint8Array(UTIF.encode([ifd as never]))
    const file = new Uint8Array(1008)
    file.set(head)
    file.set(cmyk, 1000)
    const back = decodeTiff(file)
    expect([back.width, back.height]).toEqual([2, 1])
    expect([...back.data.subarray(0, 4)]).toEqual([0, 255, 255, 255])
    expect([...back.data.subarray(4, 8)]).toEqual([127, 127, 127, 255])
  })

  it('a hostile TIFF is refused before UTIF.js reads it: directory loops, huge counts, huge sizes', async () => {
    const { decodeTiff } = await import('../src/formats/tiff')
    const good = fixture('tiny-lzw.tif')
    // little-endian: the first directory, its tag count, where its next pointer is
    const ifd = new DataView(good.buffer).getUint32(4, true)
    const tags = new DataView(good.buffer).getUint16(ifd, true)
    const hostile = (change: (v: DataView) => void) => {
      const copy = good.slice()
      change(new DataView(copy.buffer))
      return copy
    }
    const each = (v: DataView, fn: (at: number) => void) => {
      for (let i = 0; i < tags; i++) fn(ifd + 2 + i * 12)
    }
    for (const bytes of [
      // the directory chain points back at itself (UTIF.js loops forever)
      hostile((v) => v.setUint32(ifd + 2 + tags * 12, ifd, true)),
      // every tag claims a billion values (UTIF.js reads them all)
      hostile((v) => each(v, (at) => v.setUint32(at + 4, 0x3fffffff, true))),
      // 100,000 x 100,000 pixels
      hostile((v) =>
        each(v, (at) => {
          const tag = v.getUint16(at, true)
          if (tag === 256 || tag === 257) {
            v.setUint16(at + 2, 4, true)
            v.setUint32(at + 8, 100000, true)
          }
        }),
      ),
      // a sub-IFD (330) that points at its own directory
      hostile((v) => {
        v.setUint16(ifd + 2, 330, true)
        v.setUint16(ifd + 4, 4, true)
        v.setUint32(ifd + 6, 1, true)
        v.setUint32(ifd + 10, ifd, true)
      }),
    ])
      expect(() => decodeTiff(bytes)).toThrow(/not a TIFF picture|too large/)
    // the fixture still opens
    expect(decodeTiff(good).width).toBe(4)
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

  it('PSD keeps the active layer, inside a group too', async () => {
    const [{ decodePsd, encodePsd }, { docFrom }] = await Promise.all([
      import('../src/formats/psd'),
      import('../src/doc'),
    ])
    const layers: LayerData[] = [
      { name: 'Back', visible: true, opacity: 1, pixels: pattern(8, 4) },
      { name: 'Group', visible: true, opacity: 1, pixels: blank(0, 0), kind: 'group', id: 1 },
      {
        name: 'Inside',
        visible: true,
        opacity: 1,
        pixels: square(8, 4, 2, [255, 0, 0, 255]),
        parent: 1,
        active: true,
      },
      { name: 'Top', visible: true, opacity: 1, pixels: square(8, 4, 5, [0, 0, 255, 255]) },
    ]
    const back = decodePsd(encodePsd(layers, 8, 4, pattern(8, 4)))
    const doc = docFrom({ pixels: blank(8, 4), type: 'psd', layers: back.layers }, 'Background')
    expect(doc.layers[doc.active]!.name).toBe('Inside')
    // a PSD without a selected layer opens on the bottom one
    const plain = decodePsd(
      encodePsd(
        layers.map(({ active: _, ...l }) => l),
        8,
        4,
        pattern(8, 4),
      ),
    )
    expect(
      docFrom({ pixels: blank(8, 4), type: 'psd', layers: plain.layers }, 'Background').active,
    ).toBe(0)
  })

  it('animated GIF has one frame per visible layer', async () => {
    const { encodeGif } = await import('../src/formats/gif')
    const { FRAME_MS } = await import('../src/formats/save-options')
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
      if (gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 4)
        controls.push(gif[i + 4]! | (gif[i + 5]! << 8))
    expect(controls).toEqual([FRAME_MS / 10, FRAME_MS / 10])
    // it loops (NETSCAPE2.0)
    expect(String.fromCharCode(...gif)).toContain('NETSCAPE2.0')
  })

  it('AVIF export writes an AVIF the decoder reads back', async () => {
    const { avifBytes } = await import('../src/formats/avif-encode')
    const p = pattern(16, 12)
    const wasm = (path: string) =>
      new Uint8Array(
        readFileSync(new URL(`../../../node_modules/@jsquash/avif/codec/${path}`, import.meta.url)),
      )
    const avif = await avifBytes(p, 100, wasm('enc/avif_enc.wasm'))
    expect(String.fromCharCode(...avif.subarray(4, 12))).toBe('ftypavif')
    const { default: decode, init } = await import('@jsquash/avif/decode.js')
    await init({ module: await WebAssembly.compile(wasm('dec/avif_dec.wasm')) })
    const back = await decode(avif.buffer as ArrayBuffer)
    expect([back!.width, back!.height]).toEqual([16, 12])
    // lossy, but close
    let diff = 0
    for (let i = 0; i < p.data.length; i++)
      diff = Math.max(diff, Math.abs(p.data[i]! - back!.data[i]!))
    expect(diff).toBeLessThan(40)
  })

  it('thin lines of two colours stay apart in the AVIF of a graphic', async () => {
    const { avifBytes } = await import('../src/formats/avif-encode')
    const wasm = (path: string) =>
      new Uint8Array(
        readFileSync(new URL(`../../../node_modules/@jsquash/avif/codec/${path}`, import.meta.url)),
      )
    const chart = blank(64, 48)
    chart.data.fill(255)
    for (let y = 0; y < 48; y++) chart.data.set([255, 0, 0, 255, 0, 130, 0, 255], (y * 64 + 30) * 4)
    const avif = await avifBytes(chart, 90, wasm('enc/avif_enc.wasm'))
    const { default: decode, init } = await import('@jsquash/avif/decode.js')
    await init({ module: await WebAssembly.compile(wasm('dec/avif_dec.wasm')) })
    const back = (await decode(avif.buffer as ArrayBuffer))!.data
    const at = (24 * 64 + 30) * 4
    expect(back[at]! - back[at + 1]!, 'the red line').toBeGreaterThan(150)
    expect(back[at + 5]! - back[at + 4]!, 'the green line').toBeGreaterThan(70)
    // a photo keeps 4:2:0, the smaller file: av1C's two subsampling bits
    const chroma = (file: Uint8Array) => (file[Buffer.from(file).indexOf('av1C') + 6]! >> 2) & 3
    expect(chroma(avif)).toBe(0)
    expect(chroma(await avifBytes(pattern(16, 12), 90))).toBe(3)
  })

  it('the HEIF reader finds the HEVC picture, and the tiles of a grid in order', async () => {
    const { readHeif } = await import('../src/formats/heic')
    const single = readHeif(fixture('tiny.heic'))
    expect([single.width, single.height, single.tiles.length, single.columns]).toEqual([
      64, 48, 1, 1,
    ])
    expect(single.codec).toMatch(/^hvc1\.\d+\.[0-9A-F]+\.[LH]\d+/)
    // the tile is length-prefixed NAL units filling its bytes
    const tile = single.tiles[0]!
    let at = 0
    while (at < tile.length)
      at += 4 + ((tile[at]! << 24) | (tile[at + 1]! << 16) | (tile[at + 2]! << 8) | tile[at + 3]!)
    expect(at).toBe(tile.length)
    // a grid of two tiles side by side, turned a quarter, as iPhone photos are made
    const grid = readHeif(gridHeif(single.description))
    expect([grid.width, grid.height, grid.columns, grid.turns, grid.mirror]).toEqual([
      100,
      50,
      2,
      1,
      null,
    ])
    expect(grid.tiles.map((t) => [...t])).toEqual([
      [1, 1, 1],
      [2, 2, 2],
    ])
    expect(grid.codec).toBe(single.codec)
  })
})

/** a HEIF file with a 2 × 1 grid of fake tiles (the reader does not decode them) */
function gridHeif(hvcc: Uint8Array, turns = 1, mirror: 0 | 1 | null = null): Uint8Array {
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
      'meta',
      0,
      0,
      full('hdlr', 0, 0, u32(0), ascii('pict'), u32(0), u32(0), u32(0), [0]),
      full('pitm', 0, 0, u16(1)),
      full('iinf', 0, 0, u16(3), infe(1, 'grid'), infe(2, 'hvc1'), infe(3, 'hvc1')),
      full('iref', 0, 0, box('dimg', u16(1), u16(2), u16(2), u16(3))),
      box(
        'iprp',
        box(
          'ipco',
          box('hvcC', [...hvcc]),
          full('ispe', 0, 0, u32(100), u32(50)),
          box('irot', u8(turns)),
          ...(mirror === null ? [] : [box('imir', u8(mirror))]),
        ),
        full(
          'ipma',
          0,
          0,
          u32(3),
          u16(1),
          mirror === null ? [2, 2, 3] : [3, 2, 3, 4],
          u16(2),
          [1, 1],
          u16(3),
          [1, 1],
        ),
      ),
      full(
        'iloc',
        1,
        0,
        u16(0x4400),
        u16(3),
        u16(1),
        u16(1),
        u16(0),
        u16(1),
        u32(0),
        u32(8),
        u16(2),
        u16(0),
        u16(0),
        u16(1),
        u32(mdatAt),
        u32(3),
        u16(3),
        u16(0),
        u16(0),
        u16(1),
        u32(mdatAt + 3),
        u32(3),
      ),
      box('idat', [0, 0, 0, 1], u16(100), u16(50)),
    )
  const ftyp = box('ftyp', ascii('heic'), u32(0), ascii('mif1heic'))
  const head = ftyp.length + meta(0).length + 8
  return new Uint8Array([...ftyp, ...meta(head), ...box('mdat', [1, 1, 1, 2, 2, 2])])
}

describe('picture sources', () => {
  it('a picture given as a data: URL is read without fetch', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new TypeError('CSP: data: is not in connect-src'))
    try {
      const png = await readSource('data:image/png;base64,iVBORw0KGgo=')
      expect(png.type).toBe('image/png')
      expect([...new Uint8Array(await png.arrayBuffer())]).toEqual([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ])
      const svg = await readSource('data:image/svg+xml,%3Csvg%2F%3E')
      expect(svg.type).toBe('image/svg+xml')
      expect(await svg.text()).toBe('<svg/>')
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })
})

/** what the browser decodes, faked: a `width` × `height` picture whose pixel (x, y) is [x, y, 0, 255] */
function fakeBrowser(width: number, height: number, seen: Blob[] = []) {
  vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
    seen.push(blob)
    return { width, height, close() {} }
  })
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          drawImage() {},
          getImageData: () => {
            const data = new Uint8ClampedArray(width * height * 4)
            for (let y = 0; y < height; y++)
              for (let x = 0; x < width; x++) data.set([x, y, 0, 255], (y * width + x) * 4)
            return { data }
          },
        }
      }
    },
  )
}

/** a DNG whose IFD0 holds a JPEG preview of `length` bytes and an EXIF orientation */
function dng(orientation: number, preview: boolean): Uint8Array {
  const le16 = (v: number) => [v & 255, v >> 8]
  const le32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24]
  // a baseline JPEG header (SOF0, 4 × 2) and its end
  const jpeg = [0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 2, 0, 4, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]
  jpeg.push(0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0, 0x55, 0x55, 0xff, 0xd9)
  const entries: [number, number, number, number][] = [
    [0x112, 3, 1, orientation],
    ...(preview
      ? ([
          [0x201, 4, 1, 200],
          [0x202, 4, 1, jpeg.length],
        ] as [number, number, number, number][])
      : []),
    [0xc612, 1, 4, 0x00000401],
  ]
  const out = new Array(200 + jpeg.length).fill(0)
  const head = [0x49, 0x49, 42, 0, ...le32(8), ...le16(entries.length)]
  for (const [tag, type, count, value] of entries)
    head.push(
      ...le16(tag),
      ...le16(type),
      ...le32(count),
      ...(type === 3 ? [...le16(value), 0, 0] : le32(value)),
    )
  head.push(...le32(0))
  out.splice(0, head.length, ...head)
  out.splice(200, jpeg.length, ...jpeg)
  return new Uint8Array(out)
}

describe('formats of the full editor', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('a PNG whose Info is only in zTXt chunks opens with it', async () => {
    fakeBrowser(2, 2)
    const png = encodePng(2, 2, new Uint8Array(16).fill(255))
    const utf8 = (s: string) => new TextEncoder().encode(s)
    // keyword, NUL, method 0, zlib Latin-1 text
    const ztxt = (key: string, value: string) =>
      pngChunk('zTXt', concat([utf8(key), [0, 0], zlibSync(utf8(value))]))
    const file = concat([
      png.subarray(0, 33),
      ztxt('Copyright', 'MIT'),
      ztxt('Author', 'Ada'),
      png.subarray(33),
    ])
    const decoded = await decode(new Blob([file.slice()], { type: 'image/png' }))
    expect(decoded.info).toEqual({ license: 'MIT', authors: [{ name: 'Ada' }] })
  })

  it('a camera RAW opens as its largest embedded JPEG, turned as the file says', async () => {
    const seen: Blob[] = []
    fakeBrowser(4, 2, seen)
    // orientation 6: the camera was turned a quarter clockwise
    const decoded = await decode(new File([dng(6, true).slice()], 'IMG_1.DNG'))
    expect(seen.map((b) => b.type)).toEqual(['image/jpeg'])
    expect([...new Uint8Array(await seen[0]!.arrayBuffer()).subarray(0, 2)]).toEqual([0xff, 0xd8])
    expect(decoded.rawPreview).toBe(true)
    expect([decoded.pixels.width, decoded.pixels.height]).toEqual([2, 4])
    // the stored top-left pixel is now at the top right
    expect([...decoded.pixels.data.subarray(4, 8)]).toEqual([0, 0, 0, 255])
    expect([...decoded.pixels.data.subarray(0, 4)]).toEqual([0, 1, 0, 255])
    expect(en.rawPreview).toBe("This is the camera's preview image, not the full RAW data.")
  })

  it('a RAW without a preview says so', async () => {
    fakeBrowser(4, 2)
    await expect(decode(new File([dng(1, false).slice()], 'IMG_2.DNG'))).rejects.toMatchObject({
      name: 'RawNoPreview',
    })
    expect(en.rawNoPreview).toMatch(/no preview/)
  })

  it('JPEG XL opens where the browser decodes it and says why where it does not', async () => {
    const jxl = new Uint8Array([0xff, 0x0a, 1, 2, 3, 4, 5, 6])
    fakeBrowser(3, 2)
    const decoded = await decode(new Blob([jxl], { type: 'image/jxl' }))
    expect([decoded.pixels.width, decoded.pixels.height, decoded.type]).toEqual([3, 2, 'image/jxl'])
    // a browser without a JPEG XL decoder (and no image element to try either)
    vi.stubGlobal('createImageBitmap', async () => {
      throw new DOMException('cannot decode', 'InvalidStateError')
    })
    await expect(decode(new Blob([jxl]))).rejects.toMatchObject({ name: 'JxlUnsupported' })
    for (const browser of ['Safari', 'Chrome', 'Firefox'])
      expect(en.jxlUnsupported).toContain(browser)
  })

  it('TGA, BMP and ICO save in their own format', async () => {
    expect([typeFor('a.TGA'), typeFor('a.bmp'), typeFor('a.ico')]).toEqual([
      'image/x-tga',
      'image/bmp',
      'image/x-icon',
    ])
    const p = pattern(5, 3, 128)
    const layers: LayerData[] = [{ name: '', visible: true, opacity: 1, pixels: p }]
    const tga = new Uint8Array(
      await (await encodeLayers(layers, 5, 3, 'image/x-tga')).arrayBuffer(),
    )
    const { decodeTga } = await import('../src/formats/tga')
    expect([...decodeTga(tga).data]).toEqual([...p.data])
    // and a TGA opens as one, by its bytes
    const back = await decode(new File([tga.slice()], 'a.tga'))
    expect([back.type, back.pixels.width]).toEqual(['image/x-tga', 5])
    const bmp = new Uint8Array(await (await encodeLayers(layers, 5, 3, 'image/bmp')).arrayBuffer())
    expect(String.fromCharCode(bmp[0]!, bmp[1]!)).toBe('BM')
    // ICO: four squares, each a PNG (the browser's encoder, faked here)
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(public width: number) {}
        getContext() {
          return {
            putImageData() {},
            fillRect() {},
            drawImage() {},
            getImageData: (_x: number, _y: number, w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            }),
          }
        }
        async convertToBlob() {
          return new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, this.width])], {
            type: 'image/png',
          })
        }
      },
    )
    vi.stubGlobal('ImageData', class {})
    const { icoBytes, ICO_SIZES } = await import('../src/codec')
    const before = [...p.data]
    const ico = await icoBytes(p)
    // the picture handed over is not changed: a BMP after the ICO is the whole picture
    expect([p.width, p.height, [...p.data]]).toEqual([5, 3, before])
    const after = new DataView(await (await encodeLayers(layers, 5, 3, 'image/bmp')).arrayBuffer())
    expect([after.getInt32(18, true), Math.abs(after.getInt32(22, true))]).toEqual([5, 3])
    expect(ICO_SIZES).toEqual([16, 32, 48, 256])
    expect([ico[2], ico[4]]).toEqual([1, 4])
    expect([0, 1, 2, 3].map((i) => ico[6 + i * 16])).toEqual([16, 32, 48, 0])
  })

  it('a TIFF is turned as its Orientation tag says', async () => {
    const { decodeTiff } = await import('../src/formats/tiff')
    const UTIF = (await import('utif2')).default
    // 3 × 2, every pixel its own: red = x, green = y of the stored picture
    const stored = blank(3, 2)
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 3; x++)
        stored.data.set([x * 100 + 1, y * 100 + 1, 0, 255], (y * 3 + x) * 4)
    // where the stored first row's two ends show (EXIF/TIFF Orientation: 0th row and column)
    const corner = { tl: [0, 0], tr: [1, 0], br: [1, 1], bl: [0, 1] } as const
    const ends: Record<number, [keyof typeof corner, keyof typeof corner]> = {
      1: ['tl', 'tr'],
      2: ['tr', 'tl'],
      3: ['br', 'bl'],
      4: ['bl', 'br'],
      5: ['tl', 'bl'],
      6: ['tr', 'br'],
      7: ['br', 'tr'],
      8: ['bl', 'tl'],
    }
    for (let o = 1; o <= 8; o++) {
      const tiff = new Uint8Array(
        UTIF.encodeImage(new Uint8Array(stored.data.buffer), 3, 2, {
          t274: [o],
        } as unknown as Parameters<typeof UTIF.encodeImage>[3]),
      )
      const p = decodeTiff(tiff)
      expect([p.width, p.height], `${o}`).toEqual(o >= 5 ? [2, 3] : [3, 2])
      const pixel = (c: keyof typeof corner) => {
        const [cx, cy] = corner[c]
        const i = (cy * (p.height - 1) * p.width + cx * (p.width - 1)) * 4
        return [p.data[i], p.data[i + 1]]
      }
      expect(pixel(ends[o]![0]), `${o}: the first pixel`).toEqual([1, 1])
      expect(pixel(ends[o]![1]), `${o}: the first row's end`).toEqual([201, 1])
    }
  })

  it('a HEIC is rotated and mirrored as its irot and imir say, once', async () => {
    const { heifOrientation, readHeif } = await import('../src/formats/heic')
    // irot (quarter turns counter-clockwise), then imir (0: left-right, 1: top-bottom), as EXIF
    const table = [0, 1, 2, 3].map((t) =>
      [null, 0, 1].map((m) => heifOrientation(t, m as 0 | 1 | null)),
    )
    expect(table).toEqual([
      [1, 2, 4],
      [8, 7, 5],
      [3, 4, 2],
      [6, 5, 7],
    ])
    // the browser's HEVC decoder, faked: each 50 × 50 tile; the assembled 100 × 50 picture
    // reads back with red = x, green = y
    const description = readHeif(fixture('tiny.heic')).description
    vi.stubGlobal('createImageBitmap', async () => {
      throw new DOMException('no HEIC here', 'InvalidStateError')
    })
    vi.stubGlobal(
      'EncodedVideoChunk',
      class {
        constructor(public init: { timestamp: number }) {}
      },
    )
    vi.stubGlobal(
      'VideoDecoder',
      class {
        static isConfigSupported = async () => ({ supported: true })
        constructor(private hooks: { output(frame: unknown): void }) {}
        configure() {}
        decode(chunk: { init: { timestamp: number } }) {
          this.hooks.output({
            timestamp: chunk.init.timestamp,
            displayWidth: 50,
            displayHeight: 50,
            close() {},
          })
        }
        async flush() {}
        close() {}
      },
    )
    let draws = 0
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext() {
          return {
            drawImage: () => draws++,
            getImageData: (_x: number, _y: number, w: number, h: number) => {
              const data = new Uint8ClampedArray(w * h * 4)
              for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) data.set([x, y, 0, 255], (y * w + x) * 4)
              return { data }
            },
          }
        }
      },
    )
    const at = (p: Pixels, x: number, y: number) => [
      ...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 2),
    ]
    // a quarter turn counter-clockwise: the stored top-right corner (99, 0) comes to the top left
    const turned = await decode(new Blob([gridHeif(description, 1).slice()]))
    expect(turned.type).toBe('image/heic')
    expect([turned.pixels.width, turned.pixels.height]).toEqual([50, 100])
    expect(at(turned.pixels, 0, 0)).toEqual([99, 0])
    expect(at(turned.pixels, 49, 99)).toEqual([0, 49])
    // turned, then mirrored left-right: the stored first pixel ends at the bottom right
    const both = await decode(new Blob([gridHeif(description, 1, 0).slice()]))
    expect([both.pixels.width, both.pixels.height]).toEqual([50, 100])
    expect(at(both.pixels, 49, 99)).toEqual([0, 0])
    expect(at(both.pixels, 0, 0)).toEqual([99, 49])
    // each picture: its two tiles, then one read; no canvas pass turns it a second time
    expect(draws).toBe(6)
  })

  it('a PDF page opens as a picture at the chosen page', async () => {
    const { openPdf, PAGE_DPI } = await import('../src/formats/pdf-page')
    const { colourPdf } = await import('./pdf-fixture')
    const wasm = new Uint8Array(
      readFileSync(
        new URL('../../../node_modules/@embedpdf/pdfium/dist/pdfium.wasm', import.meta.url),
      ),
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
      expect([...second.data.subarray((75 * 300 + 150) * 4, (75 * 300 + 150) * 4 + 4)]).toEqual([
        0, 0, 255, 255,
      ])
      // a thumbnail, and the longer side's cap
      const thumb = pages.render(0, 50)
      expect([thumb.width, thumb.height]).toEqual([50, 25])
      expect([...thumb.data.subarray(0, 4)]).toEqual([255, 0, 0, 255])
    } finally {
      pages.close()
    }
    // opened as a picture: the editor asks for the page (PDFium is loaded already)
    const counts: number[] = []
    const decoded = await decode(new Blob([pdf.slice()]), {
      choosePage: async (p) => (counts.push(p.count), 1),
    })
    expect(counts).toEqual([2])
    expect([decoded.pixels.width, decoded.pixels.height, decoded.type]).toEqual([
      300,
      150,
      'application/pdf',
    ])
    await expect(
      decode(new Blob([pdf.slice()]), { choosePage: async () => null }),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })
})
