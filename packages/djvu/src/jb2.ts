// SPDX-License-Identifier: Apache-2.0
/**
 * JB2, the bitonal coder of DjVu masks (Sjbz) and shared shape dictionaries (Djbz), decoded as
 * the public DjVu 3 specification describes it in Appendix 2: records of symbols coded directly
 * or by refinement of a library symbol, placed relative to the previous symbols of the line.
 */
import { ZpDecoder } from './zp'

/** Thrown when a JB2 stream is not well formed. */
class Jb2Error extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Jb2Error'
  }
}

/** A bitonal bitmap, one byte per pixel (1 = black), rows from the top. */
export interface Shape {
  width: number
  height: number
  bits: Uint8Array
}

/** A decoded mask: the page bitmap, and for each blit (in order) the library shape it used. */
export interface Jb2Image {
  width: number
  height: number
  bits: Uint8Array
  /** For each blit, the index of its shape in the library (-1 for shapes not in the library). */
  blitShapes: number[]
  /** Rectangles of the blits (top-down), for per-blit colours. */
  blits: { x: number; y: number; shape: Shape }[]
}

const START = 0
const NEW_IMAGE_LIBRARY = 1
const NEW_LIBRARY = 2
const NEW_IMAGE = 3
const REFINE_IMAGE_LIBRARY = 4
const REFINE_LIBRARY = 5
const REFINE_IMAGE = 6
const COPY = 7
const NON_SYMBOL = 8
const DICT_OR_RESET = 9
const COMMENT = 10
const END = 11

const MAX_SIZE = 262142
const MAX_PIXELS = 1 << 27

/**
 * The multivalue integer coder of section 11.2.5: a binary tree per integer kind whose nodes
 * each own a ZP context, grown as decisions reach new nodes.
 */
class IntContext {
  ctx = new Uint8Array(64)
  left = new Int32Array(64)
  right = new Int32Array(64)
  size = 1

  private child(node: number, bit: number): number {
    const arr = bit ? this.right : this.left
    let c = arr[node]!
    if (c === 0) {
      if (this.size === this.ctx.length) this.grow()
      c = this.size++
      ;(bit ? this.right : this.left)[node] = c
    }
    return c
  }

  private grow(): void {
    const n = this.ctx.length * 2
    const ctx = new Uint8Array(n)
    ctx.set(this.ctx)
    const left = new Int32Array(n)
    left.set(this.left)
    const right = new Int32Array(n)
    right.set(this.right)
    this.ctx = ctx
    this.left = left
    this.right = right
  }

  decode(zp: ZpDecoder, low: number, high: number): number {
    if (low > high) throw new Jb2Error('JB2 number out of range')
    let node = 0
    // Phase 1: the sign.
    let negative: boolean
    if (low >= 0) negative = false
    else if (high < 0) negative = true
    else negative = zp.decode(this.ctx, node) === 0
    node = this.child(node, negative ? 0 : 1)
    let vlo: number
    let vhi: number
    if (negative) {
      vlo = -Math.min(high, -1) - 1
      vhi = -low - 1
    } else {
      vlo = Math.max(low, 0)
      vhi = high
    }
    // Phase 2: the range [2^j - 1, 2^(j+1) - 2] holding v. As built: the coded bit is 1 while
    // v lies beyond the range tested (the specification's text has it the other way round).
    let rlo = 0
    let rhi = 0
    for (;;) {
      let inside: number
      if (vlo > rhi) inside = 0
      else if (vhi <= rhi) inside = 1
      else inside = 1 - zp.decode(this.ctx, node)
      node = this.child(node, inside)
      if (inside) break
      rlo = rhi + 1
      rhi = rhi * 2 + 2
    }
    // Phase 3: v within the range, most significant bit first.
    while (rlo < rhi) {
      const mid = (rlo + rhi + 1) >> 1
      let bit: number
      if (vhi < mid) bit = 0
      else if (vlo >= mid) bit = 1
      else bit = zp.decode(this.ctx, node)
      node = this.child(node, bit)
      if (bit) rlo = mid
      else rhi = mid - 1
    }
    return negative ? -rlo - 1 : rlo
  }
}

/** Decoding state shared by an image and the dictionary it includes. */
class Jb2Decoder {
  private readonly zp: ZpDecoder
  private readonly bitCtx = new Uint8Array(1024)
  private readonly refCtx = new Uint8Array(2048)
  private readonly flagCtx = new Uint8Array(2)
  private recordType = new IntContext()
  private imageSize = new IntContext()
  private matchIndex = new IntContext()
  private symWidth = new IntContext()
  private symHeight = new IntContext()
  private widthDiff = new IntContext()
  private heightDiff = new IntContext()
  private absColumn = new IntContext()
  private absRow = new IntContext()
  private sameColumn = new IntContext()
  private sameRow = new IntContext()
  private newColumn = new IntContext()
  private newRow = new IntContext()
  private commentLength = new IntContext()
  private commentOctet = new IntContext()
  private dictSize = new IntContext()

  constructor(data: Uint8Array, start: number, end: number) {
    this.zp = new ZpDecoder(data, start, end)
  }

  private resetNumbers(): void {
    this.recordType = new IntContext()
    this.imageSize = new IntContext()
    this.matchIndex = new IntContext()
    this.symWidth = new IntContext()
    this.symHeight = new IntContext()
    this.widthDiff = new IntContext()
    this.heightDiff = new IntContext()
    this.absColumn = new IntContext()
    this.absRow = new IntContext()
    this.sameColumn = new IntContext()
    this.sameRow = new IntContext()
    this.newColumn = new IntContext()
    this.newRow = new IntContext()
    this.commentLength = new IntContext()
    this.commentOctet = new IntContext()
    this.dictSize = new IntContext()
  }

  /**
   * Decodes the stream. `library` starts with the shapes of an included dictionary;
   * `wantImage` false decodes a dictionary (Djbz), where no record places a shape.
   */
  run(
    library: Shape[],
    getDictionary: ((size: number) => Shape[]) | undefined,
    wantImage: boolean,
  ): Jb2Image {
    const zp = this.zp
    let width = 0
    let height = 0
    let bits: Uint8Array | null = null
    let started = false
    const blitShapes: number[] = []
    const blits: { x: number; y: number; shape: Shape }[] = []
    // Line state, in the specification's coordinates: columns from 1 at the left, rows from
    // 1 at the bottom; a symbol is kept as its left column, bottom row, right column.
    let firstLeft = 1
    let firstBottom = 0
    let prevRight = 0
    const bottoms: number[] = []

    for (let guard = 0; ; guard++) {
      if (guard > 1 << 26) throw new Jb2Error('JB2 stream does not end')
      const type = this.recordType.decode(zp, START, END)
      if (type === START) {
        if (started) throw new Jb2Error('JB2 stream starts twice')
        width = this.imageSize.decode(zp, 0, MAX_SIZE)
        height = this.imageSize.decode(zp, 0, MAX_SIZE)
        zp.decode(this.flagCtx, 0)
        started = true
        if (wantImage) {
          if (width * height > MAX_PIXELS) throw new Jb2Error('JB2 image too large')
          bits = new Uint8Array(width * height)
        }
        firstLeft = 0
        firstBottom = height
        prevRight = 0
        bottoms.length = 0
        continue
      }
      if (type === DICT_OR_RESET) {
        if (!started) {
          const size = this.dictSize.decode(zp, 0, MAX_SIZE)
          const dict = getDictionary ? getDictionary(size) : []
          if (dict.length < size) throw new Jb2Error('JB2 shared dictionary is missing')
          library.push(...dict.slice(0, size))
        } else this.resetNumbers()
        continue
      }
      if (type === COMMENT) {
        const n = this.commentLength.decode(zp, 0, MAX_SIZE)
        for (let i = 0; i < n; i++) this.commentOctet.decode(zp, 0, 255)
        continue
      }
      if (type === END) break
      if (!started) throw new Jb2Error('JB2 record before the start of the image')

      let shape: Shape
      let index = -1
      if (
        type === NEW_IMAGE_LIBRARY ||
        type === NEW_LIBRARY ||
        type === NEW_IMAGE ||
        type === NON_SYMBOL
      ) {
        const w = this.symWidth.decode(zp, 0, MAX_SIZE)
        const h = this.symHeight.decode(zp, 0, MAX_SIZE)
        if (w * h > MAX_PIXELS) throw new Jb2Error('JB2 symbol too large')
        shape = this.direct(w, h)
      } else if (type >= REFINE_IMAGE_LIBRARY && type <= COPY) {
        if (library.length === 0) throw new Jb2Error('JB2 refers to an empty library')
        index = this.matchIndex.decode(zp, 0, library.length - 1)
        const match = library[index]!
        if (type === COPY) shape = match
        else {
          const w = match.width + this.widthDiff.decode(zp, -262143, MAX_SIZE)
          const h = match.height + this.heightDiff.decode(zp, -262143, MAX_SIZE)
          if (w < 0 || h < 0 || w * h > MAX_PIXELS)
            throw new Jb2Error('JB2 symbol size out of range')
          shape = this.refine(w, h, match)
        }
      } else throw new Jb2Error('JB2 record type unknown')

      const toImage =
        type === NEW_IMAGE_LIBRARY ||
        type === NEW_IMAGE ||
        type === REFINE_IMAGE_LIBRARY ||
        type === REFINE_IMAGE ||
        type === COPY ||
        type === NON_SYMBOL
      const toLibrary =
        type === NEW_IMAGE_LIBRARY ||
        type === NEW_LIBRARY ||
        type === REFINE_IMAGE_LIBRARY ||
        type === REFINE_LIBRARY

      if (toImage) {
        let left: number
        let bottom: number
        if (type === NON_SYMBOL) {
          left = this.absColumn.decode(zp, 1, Math.max(1, width))
          const top = this.absRow.decode(zp, 1, Math.max(1, height))
          bottom = top - shape.height + 1
        } else if (zp.decode(this.flagCtx, 1)) {
          // FIRST: a new line, relative to the first symbol of the previous one.
          left = firstLeft + this.newColumn.decode(zp, -262143, MAX_SIZE)
          const top = firstBottom + this.newRow.decode(zp, -262143, MAX_SIZE)
          bottom = top - shape.height + 1
          firstLeft = left
          firstBottom = bottom
          bottoms.length = 0
        } else {
          // PREVIOUS: on the same line, after the previous symbol.
          left = prevRight + this.sameColumn.decode(zp, -262143, MAX_SIZE)
          const base =
            bottoms.length >= 3
              ? median3(
                  bottoms[bottoms.length - 1]!,
                  bottoms[bottoms.length - 2]!,
                  bottoms[bottoms.length - 3]!,
                )
              : firstBottom
          bottom = base + this.sameRow.decode(zp, -262143, MAX_SIZE)
        }
        if (type !== NON_SYMBOL) {
          bottoms.push(bottom)
          prevRight = left + shape.width - 1
        }
        const x = left - 1
        const y = height - (bottom + shape.height - 1)
        if (bits) blit(bits, width, height, shape, x, y)
        blitShapes.push(toLibrary ? library.length : index)
        blits.push({ x, y, shape })
      }
      if (toLibrary) library.push(trim(shape))
    }
    if (!started) throw new Jb2Error('JB2 stream has no image')
    return { width, height, bits: bits ?? new Uint8Array(0), blitShapes, blits }
  }

  /** A bitmap coded directly (section 11.5.9), with the ten-pixel template. */
  private direct(w: number, h: number): Shape {
    const zp = this.zp
    const ctx = this.bitCtx
    // Padded rows: two blank columns on each side and two blank rows on top.
    const stride = w + 4
    const pad = new Uint8Array(stride * (h + 2))
    for (let y = 0; y < h; y++) {
      const r0 = (y + 2) * stride + 2
      const r1 = r0 - stride
      const r2 = r1 - stride
      for (let x = 0; x < w; x++) {
        const c =
          (pad[r2 + x - 1]! << 9) |
          (pad[r2 + x]! << 8) |
          (pad[r2 + x + 1]! << 7) |
          (pad[r1 + x - 2]! << 6) |
          (pad[r1 + x - 1]! << 5) |
          (pad[r1 + x]! << 4) |
          (pad[r1 + x + 1]! << 3) |
          (pad[r1 + x + 2]! << 2) |
          (pad[r0 + x - 2]! << 1) |
          pad[r0 + x - 1]!
        pad[r0 + x] = zp.decode(ctx, c)
      }
    }
    return unpad(pad, w, h, stride, 2, 2)
  }

  /** A bitmap coded by refinement of `match` (section 11.5.10), with the eleven-pixel template. */
  private refine(w: number, h: number, match: Shape): Shape {
    const zp = this.zp
    const ctx = this.refCtx
    const stride = w + 2
    const pad = new Uint8Array(stride * (h + 1))
    // The matching shape, padded so every template pixel reads inside the array.
    const mw = match.width
    const mh = match.height
    const cx = (w - 1) >> 1
    const cy = h >> 1
    const mcx = (mw - 1) >> 1
    const mcy = mh >> 1
    const dx = mcx - cx
    const dy = mcy - cy
    const mstride = w + 2
    const mpad = new Uint8Array(mstride * (h + 2))
    for (let y = 0; y < h; y++) {
      const my = y + dy
      if (my < 0 || my >= mh) continue
      for (let x = -1; x <= w; x++) {
        const mx = x + dx
        if (mx >= 0 && mx < mw) mpad[(y + 1) * mstride + x + 1] = match.bits[my * mw + mx]!
      }
    }
    // Rows -1 and h of the aligned match.
    for (const y of [-1, h]) {
      const my = y + dy
      if (my < 0 || my >= mh) continue
      for (let x = -1; x <= w; x++) {
        const mx = x + dx
        if (mx >= 0 && mx < mw) mpad[(y + 1) * mstride + x + 1] = match.bits[my * mw + mx]!
      }
    }
    for (let y = 0; y < h; y++) {
      const r0 = (y + 1) * stride + 1
      const r1 = r0 - stride
      const m0 = (y + 1) * mstride + 1
      const mU = m0 - mstride
      const mD = m0 + mstride
      for (let x = 0; x < w; x++) {
        const c =
          (pad[r1 + x - 1]! << 10) |
          (pad[r1 + x]! << 9) |
          (pad[r1 + x + 1]! << 8) |
          (pad[r0 + x - 1]! << 7) |
          (mpad[mU + x]! << 6) |
          (mpad[m0 + x - 1]! << 5) |
          (mpad[m0 + x]! << 4) |
          (mpad[m0 + x + 1]! << 3) |
          (mpad[mD + x - 1]! << 2) |
          (mpad[mD + x]! << 1) |
          mpad[mD + x + 1]!
        pad[r0 + x] = zp.decode(ctx, c)
      }
    }
    return unpad(pad, w, h, stride, 1, 1)
  }
}

function median3(a: number, b: number, c: number): number {
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c))
}

function unpad(
  pad: Uint8Array,
  w: number,
  h: number,
  stride: number,
  top: number,
  left: number,
): Shape {
  const bits = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    bits.set(pad.subarray((y + top) * stride + left, (y + top) * stride + left + w), y * w)
  return { width: w, height: h, bits }
}

/** Removes blank edge rows and columns (shapes enter the library trimmed). */
function trim(s: Shape): Shape {
  let x0 = s.width
  let x1 = -1
  let y0 = s.height
  let y1 = -1
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++)
      if (s.bits[y * s.width + x]) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) return { width: 0, height: 0, bits: new Uint8Array(0) }
  if (x0 === 0 && y0 === 0 && x1 === s.width - 1 && y1 === s.height - 1) return s
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  const bits = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    bits.set(s.bits.subarray((y + y0) * s.width + x0, (y + y0) * s.width + x0 + w), y * w)
  return { width: w, height: h, bits }
}

function blit(
  bits: Uint8Array,
  width: number,
  height: number,
  s: Shape,
  x: number,
  y: number,
): void {
  for (let sy = 0; sy < s.height; sy++) {
    const py = y + sy
    if (py < 0 || py >= height) continue
    const row = py * width
    for (let sx = 0; sx < s.width; sx++) {
      const px = x + sx
      if (px >= 0 && px < width && s.bits[sy * s.width + sx]) bits[row + px] = 1
    }
  }
}

/** Decodes a JB2 image (an Sjbz chunk's bytes); `dictionary` supplies an INCLuded Djbz. */
export function decodeJb2(
  data: Uint8Array,
  start = 0,
  end = data.length,
  dictionary?: (size: number) => Shape[],
): Jb2Image {
  return new Jb2Decoder(data, start, end).run([], dictionary, true)
}

/** Decodes a JB2 shape dictionary (a Djbz chunk's bytes) into its shapes. */
export function decodeJb2Dictionary(
  data: Uint8Array,
  start = 0,
  end = data.length,
  dictionary?: (size: number) => Shape[],
): Shape[] {
  const library: Shape[] = []
  new Jb2Decoder(data, start, end).run(library, dictionary, false)
  return library
}
