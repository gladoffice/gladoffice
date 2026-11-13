// SPDX-License-Identifier: Apache-2.0
/**
 * A small JB2 encoder for test fixtures only (never shipped). DjVuLibre's command-line tools
 * write no shared shape dictionaries, so tools/make-fixtures.ts builds the dictionary fixture
 * with this encoder; DjVuLibre's decoder (ddjvu) then renders the reference bitmaps, so the
 * fixture checks our decoder against the reference, not against itself. It mirrors
 * src/jb2.ts and src/zp.ts decision by decision.
 */
import { ZP_TABLES } from '../src/zp'
import type { Shape } from '../src/jb2'

const { P, T, U, L } = ZP_TABLES

/** The ZP coder run forwards: an exact-precision interval kept as a BigInt offset. */
class ZpEncoder {
  private a = 0
  private base = 0n
  private bits = 0

  encode(ctx: Uint8Array, i: number, bit: number): void {
    const k = ctx[i]!
    let z = this.a + P[k]!
    const d = 0x6000 + ((z + this.a) >> 2)
    if (z > d) z = d
    if (bit === (k & 1)) {
      if (z >= 0x8000 && this.a >= T[k]!) ctx[i] = U[k]!
      this.a = z
    } else {
      this.base += BigInt(z - 0x10000)
      this.a = this.a + 0x10000 - z
      ctx[i] = L[k]!
    }
    while (this.a >= 0x8000) {
      this.a = this.a + this.a - 0x10000
      this.base = this.base * 2n + 0x10000n
      this.bits++
    }
  }

  /** The coded bytes: the top of the final interval, then ones (what the decoder pads with). */
  finish(): Uint8Array {
    const total = 16 + this.bits
    const value = this.base + 0xffffn
    const bytes = Math.ceil(total / 8)
    const padded = (value << BigInt(bytes * 8 - total)) | ((1n << BigInt(bytes * 8 - total)) - 1n)
    const out = new Uint8Array(bytes)
    let v = padded
    for (let i = bytes - 1; i >= 0; i--) {
      out[i] = Number(v & 0xffn)
      v >>= 8n
    }
    return out
  }
}

class IntEncoder {
  private ctx = new Uint8Array(1 << 16)
  private left = new Int32Array(1 << 16)
  private right = new Int32Array(1 << 16)
  private size = 1

  private child(node: number, bit: number): number {
    const arr = bit ? this.right : this.left
    if (arr[node] === 0) arr[node] = this.size++
    return arr[node]!
  }

  encode(zp: ZpEncoder, value: number, low: number, high: number): void {
    if (value < low || value > high) throw new Error(`JB2 number ${value} outside ${low}..${high}`)
    let node = 0
    const negative = value < 0
    if (low < 0 && high >= 0) zp.encode(this.ctx, node, negative ? 0 : 1)
    node = this.child(node, negative ? 0 : 1)
    const v = negative ? -value - 1 : value
    let vlo: number
    let vhi: number
    if (negative) {
      vlo = -Math.min(high, -1) - 1
      vhi = -low - 1
    } else {
      vlo = Math.max(low, 0)
      vhi = high
    }
    let rlo = 0
    let rhi = 0
    for (;;) {
      const inside = v <= rhi ? 1 : 0
      if (!(vlo > rhi) && !(vhi <= rhi)) zp.encode(this.ctx, node, 1 - inside)
      node = this.child(node, inside)
      if (inside) break
      rlo = rhi + 1
      rhi = rhi * 2 + 2
    }
    while (rlo < rhi) {
      const mid = (rlo + rhi + 1) >> 1
      const bit = v >= mid ? 1 : 0
      if (!(vhi < mid) && !(vlo >= mid)) zp.encode(this.ctx, node, bit)
      node = this.child(node, bit)
      if (bit) rlo = mid
      else rhi = mid - 1
    }
  }
}

/** One record to write. Shapes are bitmaps (1 = black, rows from the top). */
export type Jb2Record =
  | {
      type: 'new'
      shape: Shape
      image: boolean
      library: boolean
      x?: number
      y?: number
      newLine?: boolean
    }
  | {
      type: 'refine'
      match: number
      shape: Shape
      image: boolean
      library: boolean
      x?: number
      y?: number
      newLine?: boolean
    }
  | { type: 'copy'; match: number; x: number; y: number; newLine?: boolean }
  | { type: 'nonsymbol'; shape: Shape; x: number; y: number }
  | { type: 'comment'; text: string }
  | { type: 'reset' }

/**
 * Encodes a JB2 stream. `dictSize` > 0 starts with the record that requires a shared
 * dictionary of that many shapes (they are passed as `dictionary` to keep matches valid).
 * Positions (x, y) are the top-left pixel from the top-left of the page.
 */
export function encodeJb2(
  width: number,
  height: number,
  records: Jb2Record[],
  dictionary: Shape[] = [],
): Uint8Array {
  const zp = new ZpEncoder()
  const bitCtx = new Uint8Array(1024)
  const refCtx = new Uint8Array(2048)
  const flagCtx = new Uint8Array(2)
  let ints = newInts()
  const library: Shape[] = [...dictionary]
  if (dictionary.length) {
    ints.recordType.encode(zp, 9, 0, 11)
    ints.dictSize.encode(zp, dictionary.length, 0, 262142)
  }
  ints.recordType.encode(zp, 0, 0, 11)
  ints.imageSize.encode(zp, width, 0, 262142)
  ints.imageSize.encode(zp, height, 0, 262142)
  zp.encode(flagCtx, 0, 0)
  let firstLeft = 0
  let firstBottom = height
  let prevRight = 0
  const bottoms: number[] = []

  const place = (shape: Shape, x: number, y: number, newLine: boolean) => {
    const left = x + 1
    const top = height - y
    const bottom = top - shape.height + 1
    if (newLine) {
      zp.encode(flagCtx, 1, 1)
      ints.newColumn.encode(zp, left - firstLeft, -262143, 262142)
      ints.newRow.encode(zp, top - firstBottom, -262143, 262142)
      firstLeft = left
      firstBottom = bottom
      bottoms.length = 0
    } else {
      zp.encode(flagCtx, 1, 0)
      ints.sameColumn.encode(zp, left - prevRight, -262143, 262142)
      const n = bottoms.length
      const base = n >= 3 ? median3(bottoms[n - 1]!, bottoms[n - 2]!, bottoms[n - 3]!) : firstBottom
      ints.sameRow.encode(zp, bottom - base, -262143, 262142)
    }
    bottoms.push(bottom)
    prevRight = left + shape.width - 1
  }

  for (const r of records) {
    if (r.type === 'comment') {
      const bytes = new TextEncoder().encode(r.text)
      ints.recordType.encode(zp, 10, 0, 11)
      ints.commentLength.encode(zp, bytes.length, 0, 262142)
      for (const b of bytes) ints.commentOctet.encode(zp, b, 0, 255)
      continue
    }
    if (r.type === 'reset') {
      ints.recordType.encode(zp, 9, 0, 11)
      ints = newInts()
      continue
    }
    if (r.type === 'nonsymbol') {
      ints.recordType.encode(zp, 8, 0, 11)
      ints.symWidth.encode(zp, r.shape.width, 0, 262142)
      ints.symHeight.encode(zp, r.shape.height, 0, 262142)
      direct(zp, bitCtx, r.shape)
      ints.absColumn.encode(zp, r.x + 1, 1, Math.max(1, width))
      ints.absRow.encode(zp, height - r.y, 1, Math.max(1, height))
      continue
    }
    if (r.type === 'copy') {
      ints.recordType.encode(zp, 7, 0, 11)
      ints.matchIndex.encode(zp, r.match, 0, library.length - 1)
      place(library[r.match]!, r.x, r.y, r.newLine ?? false)
      continue
    }
    const type =
      r.type === 'new' ? (r.image ? (r.library ? 1 : 3) : 2) : r.image ? (r.library ? 4 : 6) : 5
    ints.recordType.encode(zp, type, 0, 11)
    if (r.type === 'new') {
      ints.symWidth.encode(zp, r.shape.width, 0, 262142)
      ints.symHeight.encode(zp, r.shape.height, 0, 262142)
      direct(zp, bitCtx, r.shape)
    } else {
      const match = library[r.match]!
      ints.matchIndex.encode(zp, r.match, 0, library.length - 1)
      ints.widthDiff.encode(zp, r.shape.width - match.width, -262143, 262142)
      ints.heightDiff.encode(zp, r.shape.height - match.height, -262143, 262142)
      refine(zp, refCtx, r.shape, match)
    }
    if (r.image) place(r.shape, r.x ?? 0, r.y ?? 0, r.newLine ?? false)
    if (r.library) library.push(trim(r.shape))
  }
  ints.recordType.encode(zp, 11, 0, 11)
  return zp.finish()
}

function newInts() {
  const names = [
    'recordType',
    'imageSize',
    'matchIndex',
    'symWidth',
    'symHeight',
    'widthDiff',
    'heightDiff',
    'absColumn',
    'absRow',
    'sameColumn',
    'sameRow',
    'newColumn',
    'newRow',
    'commentLength',
    'commentOctet',
    'dictSize',
  ] as const
  return Object.fromEntries(names.map((n) => [n, new IntEncoder()])) as Record<
    (typeof names)[number],
    IntEncoder
  >
}

function median3(a: number, b: number, c: number): number {
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c))
}

function px(s: Shape, x: number, y: number): number {
  return x < 0 || y < 0 || x >= s.width || y >= s.height ? 0 : s.bits[y * s.width + x]!
}

function direct(zp: ZpEncoder, ctx: Uint8Array, s: Shape): void {
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++) {
      const c =
        (px(s, x - 1, y - 2) << 9) |
        (px(s, x, y - 2) << 8) |
        (px(s, x + 1, y - 2) << 7) |
        (px(s, x - 2, y - 1) << 6) |
        (px(s, x - 1, y - 1) << 5) |
        (px(s, x, y - 1) << 4) |
        (px(s, x + 1, y - 1) << 3) |
        (px(s, x + 2, y - 1) << 2) |
        (px(s, x - 2, y) << 1) |
        px(s, x - 1, y)
      zp.encode(ctx, c, px(s, x, y))
    }
}

function refine(zp: ZpEncoder, ctx: Uint8Array, s: Shape, m: Shape): void {
  const dx = ((m.width - 1) >> 1) - ((s.width - 1) >> 1)
  const dy = (m.height >> 1) - (s.height >> 1)
  const mp = (x: number, y: number) => px(m, x + dx, y + dy)
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++) {
      const c =
        (px(s, x - 1, y - 1) << 10) |
        (px(s, x, y - 1) << 9) |
        (px(s, x + 1, y - 1) << 8) |
        (px(s, x - 1, y) << 7) |
        (mp(x, y - 1) << 6) |
        (mp(x - 1, y) << 5) |
        (mp(x, y) << 4) |
        (mp(x + 1, y) << 3) |
        (mp(x - 1, y + 1) << 2) |
        (mp(x, y + 1) << 1) |
        mp(x + 1, y + 1)
      zp.encode(ctx, c, px(s, x, y))
    }
}

function trim(s: Shape): Shape {
  let x0 = s.width
  let x1 = -1
  let y0 = s.height
  let y1 = -1
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++)
      if (s.bits[y * s.width + x]) {
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
  if (x1 < 0) return { width: 0, height: 0, bits: new Uint8Array(0) }
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  const bits = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) bits[y * w + x] = s.bits[(y + y0) * s.width + x + x0]!
  return { width: w, height: h, bits }
}
