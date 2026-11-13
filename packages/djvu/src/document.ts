// SPDX-License-Identifier: Apache-2.0
/**
 * DjVu documents (docs/spec/viewers.md, Fixed-page documents): single pages (FORM:DJVU) and
 * bundled documents (FORM:DJVM with DIRM), shared components (INCL to FORM:DJVI), page
 * composition of mask, foreground and background, and the hidden text. Written from the
 * public DjVu 3 specification; every page decodes on its own, so a damaged page fails alone.
 */
import { decodeBzz } from './bzz'
import { DjvuFormatError, readChunks, readIff, type Chunk } from './iff'
import { Iw44Decoder } from './iw44'
import { decodeJb2, decodeJb2Dictionary, type Jb2Image, type Shape } from './jb2'

/** Pixels, RGBA, rows from the top. */
export interface Rgba {
  width: number
  height: number
  rgba: Uint8Array
}

export interface DjvuPageInfo {
  /** The page's size as shown, after its rotation. */
  width: number
  height: number
  dpi: number
  /** Clockwise rotation from the INFO chunk: 0, 90, 180 or 270. */
  rotation: number
}

export interface DjvuDocument {
  pageCount: number
  page(index: number): DjvuPageInfo
  /** Draws page `index`; `scale` is an integer reduction (2 = half the width and height). */
  render(index: number, scale?: number): Rgba
  /** The page's hidden text (TXTz/TXTa) as plain text, '' when it has none. */
  text(index: number): string
  /** Raw JPEG chunks of a page (BGjp, FGjp), for a caller that decodes them first. */
  jpegs(index: number): { background?: Uint8Array; foreground?: Uint8Array }
}

export interface OpenOptions {
  /**
   * Decodes a JPEG chunk (BGjp, FGjp) to pixels, or returns null. Without it, or when it
   * returns null, such a layer is left out (the page renders without it).
   */
  decodeJpeg?: (bytes: Uint8Array) => Rgba | null
}

/** The file keeps its pages in other files (an indirect document), which cannot be opened. */
export class DjvuIndirectError extends Error {
  constructor() {
    super('This DjVu file keeps its pages in other files')
    this.name = 'DjvuIndirectError'
  }
}

/** One page could not be read; the rest of the document still opens. */
export class DjvuPageError extends Error {
  constructor(
    readonly page: number,
    message: string,
  ) {
    super(message)
    this.name = 'DjvuPageError'
  }
}

export { DjvuFormatError }

const MAX_PAGE_PIXELS = 1 << 28

interface Component {
  id: string
  /** The component's FORM chunk (DJVU, DJVI or THUM). */
  form: Chunk | null
  isPage: boolean
}

/** Opens a DjVu file. Throws DjvuFormatError for other bytes, DjvuIndirectError for indirect files. */
export function openDjvu(bytes: Uint8Array, options: OpenOptions = {}): DjvuDocument {
  const top = readIff(bytes)
  const components: Component[] = []
  const pages: Chunk[] = []
  if (top.form === 'DJVU' || top.form === 'PM44' || top.form === 'BM44') pages.push(top)
  else if (top.form === 'DJVM') {
    const dirm = top.children!.find((c) => c.id === 'DIRM')
    if (!dirm) throw new DjvuFormatError('DjVu document has no directory')
    readDirectory(bytes, dirm, components)
    for (const c of components) if (c.isPage && c.form) pages.push(c.form)
  } else throw new DjvuFormatError('Not a DjVu document')

  const byId = new Map(components.map((c) => [c.id, c]))
  const dictionaries = new Map<string, Shape[]>()
  const infoCache = new Map<number, DjvuPageInfo>()

  function form(index: number): Chunk {
    const f = pages[index]
    if (!f) throw new RangeError(`No page ${index}`)
    return f
  }

  /** The chunks of a page, with those of the components it INCLudes (shared chunks). */
  function included(f: Chunk, id: string, depth = 0): Chunk | null {
    for (const c of f.children!) {
      if (c.id === id) return c
      if (c.id === 'INCL' && depth < 4) {
        const ref = byId.get(text8(bytes, c.start, c.end).trim())
        if (ref?.form) {
          const found = included(ref.form, id, depth + 1)
          if (found) return found
        }
      }
    }
    return null
  }

  /** The shapes of the Djbz a page INCLudes (or holds), decoded once per document. */
  function dictionary(f: Chunk, depth = 0): Shape[] {
    const djbz = included(f, 'Djbz')
    if (!djbz) return []
    const key = `${djbz.start}`
    let shapes = dictionaries.get(key)
    if (!shapes) {
      // A dictionary may itself include another: look for it in the component holding djbz.
      const owner = components.find((c) => c.form && c.form.children!.includes(djbz))?.form
      const inner =
        owner && depth < 4 ? () => dictionary(withoutChunk(owner, djbz), depth + 1) : undefined
      shapes = decodeJb2Dictionary(bytes, djbz.start, djbz.end, inner ? () => inner() : undefined)
      dictionaries.set(key, shapes)
    }
    return shapes
  }

  function info(index: number): DjvuPageInfo {
    const cached = infoCache.get(index)
    if (cached) return cached
    const f = form(index)
    if (f.form === 'PM44' || f.form === 'BM44') return iw44Info(index, f)
    const chunk = f.children!.find((c) => c.id === 'INFO')
    if (!chunk || chunk.end - chunk.start < 4)
      throw new DjvuPageError(index, 'The page has no INFO chunk')
    const b = bytes
    const at = chunk.start
    const width = (b[at]! << 8) | b[at + 1]!
    const height = (b[at + 2]! << 8) | b[at + 3]!
    let dpi = 300
    let rotation = 0
    if (chunk.end - at >= 8) {
      const d = b[at + 6]! | (b[at + 7]! << 8)
      if (d >= 25 && d <= 6000) dpi = d
    }
    if (chunk.end - at >= 10) rotation = ROTATIONS[b[at + 9]! & 7] ?? 0
    if (width === 0 || height === 0 || width * height > MAX_PAGE_PIXELS)
      throw new DjvuPageError(index, 'The page size is not valid')
    const turned = rotation === 90 || rotation === 270
    const result = {
      width: turned ? height : width,
      height: turned ? width : height,
      dpi,
      rotation,
    }
    infoCache.set(index, result)
    return result
  }

  /** A standalone IW44 picture (FORM:PM44 or BM44): its size from the first chunk, 100 dpi. */
  function iw44Info(index: number, f: Chunk): DjvuPageInfo {
    const first = f.children!.find((c) => c.id === f.form)
    const at = first?.start ?? 0
    if (!first || first.end - at < 9 || bytes[at] !== 0)
      throw new DjvuPageError(index, 'The picture has no IW44 header')
    const width = (bytes[at + 4]! << 8) | bytes[at + 5]!
    const height = (bytes[at + 6]! << 8) | bytes[at + 7]!
    if (width === 0 || height === 0 || width * height > MAX_PAGE_PIXELS)
      throw new DjvuPageError(index, 'The page size is not valid')
    const result = { width, height, dpi: 100, rotation: 0 }
    infoCache.set(index, result)
    return result
  }

  function render(index: number, scale = 1): Rgba {
    const pageInfo = info(index)
    const s = Math.max(1, Math.floor(scale))
    try {
      const out = compose(bytes, form(index), pageInfo, s, (f) => dictionary(f), included, options)
      return rotate(out, pageInfo.rotation)
    } catch (e) {
      if (e instanceof DjvuPageError) throw e
      throw new DjvuPageError(index, `The page could not be decoded: ${(e as Error).message}`)
    }
  }

  function text(index: number): string {
    const f = form(index)
    try {
      const chunk = included(f, 'TXTz') ?? included(f, 'TXTa')
      if (!chunk) return ''
      const data =
        chunk.id === 'TXTz'
          ? decodeBzz(bytes, chunk.start, chunk.end)
          : bytes.subarray(chunk.start, chunk.end)
      if (data.length < 3) return ''
      const len = (data[0]! << 16) | (data[1]! << 8) | data[2]!
      const raw = new TextDecoder('utf-8').decode(data.subarray(3, 3 + len))
      return plainText(raw)
    } catch (e) {
      throw new DjvuPageError(index, `The page text could not be read: ${(e as Error).message}`)
    }
  }

  function jpegs(index: number): { background?: Uint8Array; foreground?: Uint8Array } {
    const f = form(index)
    const bg = f.children!.find((c) => c.id === 'BGjp')
    const fg = f.children!.find((c) => c.id === 'FGjp')
    return {
      ...(bg ? { background: bytes.subarray(bg.start, bg.end) } : {}),
      ...(fg ? { foreground: bytes.subarray(fg.start, fg.end) } : {}),
    }
  }

  return { pageCount: pages.length, page: info, render, text, jpegs }
}

/* INFO rotation codes (the low three bits of the flags byte) to clockwise degrees. */
const ROTATIONS: Record<number, number> = { 1: 0, 6: 270, 2: 180, 5: 90 }

function text8(b: Uint8Array, start: number, end: number): string {
  return new TextDecoder('utf-8').decode(b.subarray(start, end)).replace(/\0+$/, '')
}

function withoutChunk(f: Chunk, skip: Chunk): Chunk {
  return { ...f, children: f.children!.filter((c) => c !== skip) }
}

/** Reads the DIRM chunk (section 8.3.2) into components; refuses indirect documents. */
function readDirectory(b: Uint8Array, dirm: Chunk, out: Component[]): void {
  let at = dirm.start
  if (dirm.end - at < 3) throw new DjvuFormatError('DjVu directory is too short')
  const bundled = (b[at]! & 0x80) !== 0
  const n = (b[at + 1]! << 8) | b[at + 2]!
  at += 3
  if (!bundled) throw new DjvuIndirectError()
  if (dirm.end - at < n * 4) throw new DjvuFormatError('DjVu directory is too short')
  const offsets: number[] = []
  for (let i = 0; i < n; i++, at += 4)
    offsets.push(((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0)
  const meta = decodeBzz(b, at, dirm.end)
  let m = n * 3 // skip the sizes
  const flags = meta.subarray(m, m + n)
  m += n
  const decoder = new TextDecoder('utf-8')
  const zstring = (): string => {
    const start = m
    while (m < meta.length && meta[m] !== 0) m++
    const s = decoder.decode(meta.subarray(start, m))
    m++
    return s
  }
  for (let i = 0; i < n; i++) {
    const flag = flags[i] ?? 0
    const id = zstring()
    if (flag & 0x80) zstring()
    if (flag & 0x40) zstring()
    const offset = offsets[i]!
    let form: Chunk | null = null
    if (offset + 12 <= b.length) {
      const [c] = readChunks(b, offset, b.length)
      if (c && c.id === 'FORM' && c.children) form = c
    }
    out.push({ id, form, isPage: (flag & 0x3f) === 1 })
  }
}

/** Joins the text with its zone separators turned into spaces and line breaks. */
function plainText(raw: string): string {
  let text = ''
  for (const ch of raw) {
    const code = ch.charCodeAt(0)
    // VT, GS and RS end lines, columns and regions; US ends words; NUL ends the text.
    if (code === 0x0b || code === 0x1d || code === 0x1e) text += '\n'
    else if (code === 0x1f) text += ' '
    else if (code !== 0) text += ch
  }
  return text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Reads an FGbz chunk (section 8.3.10): the palette and, per blit, its colour index. */
function readPalette(
  b: Uint8Array,
  chunk: Chunk,
): { colours: Uint8Array; indices: Int32Array | null } {
  let at = chunk.start
  const version = b[at]!
  const n = (b[at + 1]! << 8) | b[at + 2]!
  at += 3
  if (chunk.end - at < n * 3) throw new Error('FGbz palette is cut short')
  const colours = new Uint8Array(n * 3)
  for (let i = 0; i < n; i++, at += 3) {
    colours[i * 3] = b[at + 2]!
    colours[i * 3 + 1] = b[at + 1]!
    colours[i * 3 + 2] = b[at]!
  }
  let indices: Int32Array | null = null
  if (version & 0x80 && chunk.end - at >= 3) {
    const count = (b[at]! << 16) | (b[at + 1]! << 8) | b[at + 2]!
    at += 3
    const data = decodeBzz(b, at, chunk.end)
    indices = new Int32Array(count)
    for (let i = 0; i < count && i * 2 + 1 < data.length; i++)
      indices[i] = (data[i * 2]! << 8) | data[i * 2 + 1]!
  }
  return { colours, indices }
}

function compose(
  b: Uint8Array,
  f: Chunk,
  pageInfo: DjvuPageInfo,
  s: number,
  dictionary: (f: Chunk) => Shape[],
  included: (f: Chunk, id: string) => Chunk | null,
  options: OpenOptions,
): Rgba {
  const turned = pageInfo.rotation === 90 || pageInfo.rotation === 270
  const W = turned ? pageInfo.height : pageInfo.width
  const H = turned ? pageInfo.width : pageInfo.height
  const ow = Math.ceil(W / s)
  const oh = Math.ceil(H / s)
  const out = new Uint8Array(ow * oh * 4)

  // Background: IW44 chunks in order, or a JPEG the caller decodes; white without one.
  let bg: Rgba | null = null
  // A standalone IW44 picture (FORM:PM44, BM44) is all background.
  const bgId = f.form === 'PM44' || f.form === 'BM44' ? f.form : 'BG44'
  const bgChunks = f.children!.filter((c) => c.id === bgId)
  if (bgChunks.length) {
    const dec = new Iw44Decoder()
    for (const c of bgChunks) dec.decodeChunk(b, c.start, c.end)
    bg = dec.render()
  } else {
    const jp = f.children!.find((c) => c.id === 'BGjp')
    if (jp && options.decodeJpeg) bg = options.decodeJpeg(b.subarray(jp.start, jp.end))
  }
  if (bg) sampleLayer(bg, W, H, s, out)
  else out.fill(255)

  // Mask, with foreground colours from FGbz, FG44 or FGjp; black without them.
  const sjbz = f.children!.find((c) => c.id === 'Sjbz')
  if (sjbz) {
    const dict = dictionary(f)
    const mask = decodeJb2(b, sjbz.start, sjbz.end, (size) => (size <= dict.length ? dict : []))
    let fg: Rgba | null = null
    let palette: { colours: Uint8Array; indices: Int32Array | null } | null = null
    const fgbz = included(f, 'FGbz')
    if (fgbz) palette = readPalette(b, fgbz)
    else {
      const fg44 = f.children!.filter((c) => c.id === 'FG44')
      if (fg44.length) {
        const dec = new Iw44Decoder()
        for (const c of fg44) dec.decodeChunk(b, c.start, c.end)
        fg = dec.render()
      } else {
        const jp = f.children!.find((c) => c.id === 'FGjp')
        if (jp && options.decodeJpeg) fg = options.decodeJpeg(b.subarray(jp.start, jp.end))
      }
    }
    paintMask(mask, W, H, s, out, fg, palette)
  }
  for (let i = 3; i < out.length; i += 4) out[i] = 255
  return { width: ow, height: oh, rgba: out }
}

/** The integer reduction of a layer of size lw x lh against the page W x H (1 to 12). */
function reduction(W: number, H: number, lw: number, lh: number): number {
  for (let r = 1; r <= 12; r++) if (Math.ceil(W / r) === lw && Math.ceil(H / r) === lh) return r
  return Math.max(1, Math.round(W / lw))
}

/** Draws a layer (background) into the output at reduction `s`, bilinear between its pixels. */
function sampleLayer(layer: Rgba, W: number, H: number, s: number, out: Uint8Array): void {
  const r = reduction(W, H, layer.width, layer.height)
  const ow = Math.ceil(W / s)
  const oh = Math.ceil(H / s)
  const lw = layer.width
  const lh = layer.height
  const src = layer.rgba
  // DjVu counts rows from the bottom: the output, the layer and the page share their bottom
  // edge, so a partial row of boxes or layer pixels sits at the top.
  const padOut = oh * s - H
  const padLayer = lh * r - H
  // Per column: the two layer columns and the weight of the second (0..256).
  const cx0 = new Int32Array(ow)
  const cx1 = new Int32Array(ow)
  const cwx = new Int32Array(ow)
  for (let x = 0; x < ow; x++) {
    const fx = Math.min(lw - 1, Math.max(0, ((x + 0.5) * s) / r - 0.5))
    const x0 = Math.floor(fx)
    cx0[x] = x0 * 4
    cx1[x] = Math.min(lw - 1, x0 + 1) * 4
    cwx[x] = Math.round((fx - x0) * 256)
  }
  // Each output row: the two layer rows blended once (exact integers), then each pixel
  // blends two of those columns; the same sums as blending four pixels per pixel.
  const blended = new Int32Array(lw * 4)
  for (let y = 0; y < oh; y++) {
    const fy = Math.min(lh - 1, Math.max(0, ((y + 0.5) * s - padOut + padLayer) / r - 0.5))
    const y0 = Math.floor(fy)
    const r0 = y0 * lw * 4
    const r1 = Math.min(lh - 1, y0 + 1) * lw * 4
    const wy = Math.round((fy - y0) * 256)
    for (let i = 0; i < lw * 4; i++) blended[i] = src[r0 + i]! * (256 - wy) + src[r1 + i]! * wy
    let o = y * ow * 4
    for (let x = 0; x < ow; x++, o += 4) {
      const wx = cwx[x]!
      const a = cx0[x]!
      const b = cx1[x]!
      out[o] = (blended[a]! * (256 - wx) + blended[b]! * wx + 32768) >> 16
      out[o + 1] = (blended[a + 1]! * (256 - wx) + blended[b + 1]! * wx + 32768) >> 16
      out[o + 2] = (blended[a + 2]! * (256 - wx) + blended[b + 2]! * wx + 32768) >> 16
    }
  }
}

/**
 * Paints the mask's black pixels over the output in their foreground colour. At a reduction
 * each output pixel blends by the share of black pixels it covers.
 */
function paintMask(
  mask: Jb2Image,
  W: number,
  H: number,
  s: number,
  out: Uint8Array,
  fg: Rgba | null,
  palette: { colours: Uint8Array; indices: Int32Array | null } | null,
): void {
  const ow = Math.ceil(W / s)
  const oh = Math.ceil(H / s)
  const padOut = oh * s - H
  // The foreground colour of every page pixel under the mask, as 0xRRGGBB; -1 elsewhere.
  const colour = new Int32Array(palette || fg ? W * H : 0)
  if (palette) {
    colour.fill(-1)
    const pc = palette.colours
    const n = pc.length / 3
    mask.blits.forEach((blit, i) => {
      let ci = palette.indices ? (palette.indices[i] ?? 0) : i
      if (ci >= n) ci = n - 1
      const rgb = ci < 0 ? 0 : (pc[ci * 3]! << 16) | (pc[ci * 3 + 1]! << 8) | pc[ci * 3 + 2]!
      const sh = blit.shape
      for (let y = 0; y < sh.height; y++) {
        const py = blit.y + y
        if (py < 0 || py >= H) continue
        for (let x = 0; x < sh.width; x++) {
          const px = blit.x + x
          if (px >= 0 && px < W && sh.bits[y * sh.width + x]) colour[py * W + px] = rgb
        }
      }
    })
  } else if (fg) {
    // Nearest foreground pixel; the foreground's rows also count from the bottom.
    const fr = reduction(W, H, fg.width, fg.height)
    const padFg = fg.height * fr - H
    const fx = new Int32Array(W)
    for (let x = 0; x < W; x++) fx[x] = Math.min(fg.width - 1, Math.floor(x / fr)) * 4
    const bits = mask.bits
    for (let y = 0; y < H; y++) {
      const fo = Math.min(fg.height - 1, Math.floor((y + padFg) / fr)) * fg.width * 4
      const row = y * W
      for (let x = 0; x < W; x++)
        if (bits[row + x]) {
          const o = fo + fx[x]!
          colour[row + x] = (fg.rgba[o]! << 16) | (fg.rgba[o + 1]! << 8) | fg.rgba[o + 2]!
        }
    }
  }
  const bits = mask.bits
  const coloured = palette !== null || fg !== null
  if (s === 1) {
    for (let i = 0, o = 0; i < W * H; i++, o += 4) {
      if (!bits[i]) continue
      const c = coloured ? colour[i]! : 0
      if (c < 0) continue
      out[o] = c >> 16
      out[o + 1] = (c >> 8) & 255
      out[o + 2] = c & 255
    }
    return
  }
  const n = s * s
  for (let oy = 0; oy < oh; oy++) {
    const y0 = Math.max(0, oy * s - padOut)
    const y1 = Math.min(H, oy * s - padOut + s)
    for (let ox = 0; ox < ow; ox++) {
      const x0 = ox * s
      const x1 = Math.min(W, x0 + s)
      let count = 0
      let r = 0
      let g = 0
      let b = 0
      for (let y = y0; y < y1; y++) {
        const row = y * W
        for (let x = x0; x < x1; x++) {
          if (!bits[row + x]) continue
          count++
          const c = coloured ? colour[row + x]! : 0
          if (c > 0) {
            r += c >> 16
            g += (c >> 8) & 255
            b += c & 255
          }
        }
      }
      if (count === 0) continue
      const o = (oy * ow + ox) * 4
      // out = out * (1 - count/n) + average colour * count/n
      out[o] = Math.round((out[o]! * (n - count) + r) / n)
      out[o + 1] = Math.round((out[o + 1]! * (n - count) + g) / n)
      out[o + 2] = Math.round((out[o + 2]! * (n - count) + b) / n)
    }
  }
}

/** Turns the composed page by its INFO rotation (clockwise degrees). */
function rotate(img: Rgba, rotation: number): Rgba {
  if (rotation === 0) return img
  const { width: w, height: h, rgba } = img
  const turned = rotation === 90 || rotation === 270
  const nw = turned ? h : w
  const nh = turned ? w : h
  const out = new Uint8Array(rgba.length)
  const src32 = new Uint32Array(rgba.buffer, rgba.byteOffset, w * h)
  const dst32 = new Uint32Array(out.buffer, 0, w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let nx: number
      let ny: number
      if (rotation === 90) {
        nx = h - 1 - y
        ny = x
      } else if (rotation === 180) {
        nx = w - 1 - x
        ny = h - 1 - y
      } else {
        nx = y
        ny = w - 1 - x
      }
      dst32[ny * nw + nx] = src32[y * w + x]!
    }
  return { width: nw, height: nh, rgba: out }
}
