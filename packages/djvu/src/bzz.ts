// SPDX-License-Identifier: Apache-2.0
/**
 * BZZ, DjVu's general-purpose compressor (a Burrows-Wheeler transform with a ZP-coded
 * move-to-front stage), decoded as the public DjVu 3 specification describes it in Appendix 4.
 */
import { ZpDecoder } from './zp'

/** Thrown when a BZZ stream is not well formed. */
export class BzzError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BzzError'
  }
}

const MAX_BLOCK = 1 << 24

/** Decodes a whole BZZ stream (one ZP stream holding blocks until a block of size 0). */
export function decodeBzz(data: Uint8Array, start = 0, end = data.length): Uint8Array {
  const zp = new ZpDecoder(data, start, end)
  const ctx = new Uint8Array(262)
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const block = decodeBlock(zp, ctx)
    if (!block) break
    parts.push(block)
    total += block.length
    if (total > 1 << 28) throw new BzzError('BZZ stream too large')
  }
  if (parts.length === 1) return parts[0]!
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

function decodeRaw(zp: ZpDecoder, bits: number): number {
  let n = 1
  const m = 1 << bits
  while (n < m) n = (n << 1) | zp.passThroughHalf()
  return n - m
}

function decodeBin(zp: ZpDecoder, ctx: Uint8Array, offset: number, bits: number): number {
  let n = 1
  const m = 1 << bits
  while (n < m) n = (n << 1) | zp.decode(ctx, offset + n - 1)
  return n - m
}

function decodeBlock(zp: ZpDecoder, ctx: Uint8Array): Uint8Array | null {
  const size = decodeRaw(zp, 24)
  if (size === 0) return null
  if (size > MAX_BLOCK) throw new BzzError('BZZ block too large')
  let fshift = 0
  if (zp.passThroughHalf()) fshift = zp.passThroughHalf() ? 2 : 1
  const mtf = new Uint8Array(256)
  for (let i = 0; i < 256; i++) mtf[i] = i
  const freq = new Uint32Array(4)
  const data = new Uint8Array(size)
  let fadd = 4
  let mtfno = 3
  let marker = -1
  for (let i = 0; i < size; i++) {
    const c = mtfno < 2 ? mtfno : 2
    if (zp.decode(ctx, c)) mtfno = 0
    else if (zp.decode(ctx, c + 3)) mtfno = 1
    else if (zp.decode(ctx, 6)) mtfno = 2 + decodeBin(zp, ctx, 7, 1)
    else if (zp.decode(ctx, 8)) mtfno = 4 + decodeBin(zp, ctx, 9, 2)
    else if (zp.decode(ctx, 12)) mtfno = 8 + decodeBin(zp, ctx, 13, 3)
    else if (zp.decode(ctx, 20)) mtfno = 16 + decodeBin(zp, ctx, 21, 4)
    else if (zp.decode(ctx, 36)) mtfno = 32 + decodeBin(zp, ctx, 37, 5)
    else if (zp.decode(ctx, 68)) mtfno = 64 + decodeBin(zp, ctx, 69, 6)
    else if (zp.decode(ctx, 132)) mtfno = 128 + decodeBin(zp, ctx, 133, 7)
    else {
      mtfno = 256
      data[i] = 0
      if (marker >= 0) throw new BzzError('BZZ block has two end markers')
      marker = i
      continue
    }

    const sym = mtf[mtfno]!
    data[i] = sym
    fadd += fadd >>> fshift
    if (fadd > 0x10000000) {
      fadd >>>= 24
      for (let j = 0; j < 4; j++) freq[j] = freq[j]! >>> 24
    }
    let fc = fadd
    if (mtfno < 4) fc += freq[mtfno]!
    let k = mtfno
    for (; k > 3; k--) mtf[k] = mtf[k - 1]!
    for (; k > 0 && fc >= freq[k - 1]!; k--) {
      mtf[k] = mtf[k - 1]!
      freq[k] = freq[k - 1]!
    }
    mtf[k] = sym
    freq[k] = fc
  }
  if (marker <= 0 || marker >= size) throw new BzzError('BZZ block has no end marker')
  // Inverse Burrows-Wheeler transform.
  const count = new Uint32Array(256)
  const posn = new Uint32Array(size)
  for (let i = 0; i < size; i++) {
    if (i === marker) continue
    const s = data[i]!
    posn[i] = count[s]!
    count[s] = count[s]! + 1
  }
  let last = 1
  for (let i = 0; i < 256; i++) {
    const n = count[i]!
    count[i] = last
    last += n
  }
  if (last !== size) throw new BzzError('BZZ block is inconsistent')
  const out = new Uint8Array(size - 1)
  let k = 0
  for (let at = size - 1; at > 0; ) {
    at--
    const s = data[k]!
    out[at] = s
    k = count[s]! + posn[k]!
  }
  if (k !== marker) throw new BzzError('BZZ block is inconsistent')
  return out
}
