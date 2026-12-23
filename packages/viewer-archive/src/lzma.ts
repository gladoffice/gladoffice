// SPDX-License-Identifier: Apache-2.0
/**
 * LZMA and LZMA2 decoders and the x86 BCJ and Delta filters, for 7z archives
 * (docs/spec/viewers.md, Archive). Our own TypeScript, written after the public-domain
 * reference decoder of the LZMA SDK (LzmaSpec.cpp, Lzma2Dec.c, Bra86.c, Delta.c by
 * Igor Pavlov). The whole output is one buffer of the size the archive declares, which
 * is also the dictionary: a stream can never write past it.
 */

export class CorruptError extends Error {
  constructor() {
    super('The compressed data is damaged')
  }
}

class RangeDecoder {
  private range = 0xffffffff
  private code = 0
  pos: number

  constructor(
    private input: Uint8Array,
    start: number,
  ) {
    if (input[start] !== 0) throw new CorruptError()
    this.pos = start + 1
    for (let i = 0; i < 4; i++) this.code = this.code * 256 + (input[this.pos++] ?? 0)
    if (this.code === this.range) throw new CorruptError()
  }

  private normalize() {
    if (this.range < 0x1000000) {
      this.range = this.range * 256
      this.code = this.code * 256 + (this.input[this.pos++] ?? 0)
    }
  }

  bit(probs: Uint16Array, i: number): number {
    const p = probs[i]!
    const bound = (this.range >>> 11) * p
    let bit: number
    if (this.code < bound) {
      this.range = bound
      probs[i] = p + ((2048 - p) >>> 5)
      bit = 0
    } else {
      this.range -= bound
      this.code -= bound
      probs[i] = p - (p >>> 5)
      bit = 1
    }
    this.normalize()
    return bit
  }

  direct(count: number): number {
    let result = 0
    for (let i = 0; i < count; i++) {
      this.range = this.range >>> 1
      let bit = 0
      if (this.code >= this.range) {
        this.code -= this.range
        bit = 1
      }
      result = result * 2 + bit
      this.normalize()
    }
    return result
  }

  tree(probs: Uint16Array, base: number, bits: number): number {
    let m = 1
    for (let i = 0; i < bits; i++) m = (m << 1) + this.bit(probs, base + m)
    return m - (1 << bits)
  }

  reverse(probs: Uint16Array, base: number, bits: number): number {
    let m = 1
    let symbol = 0
    for (let i = 0; i < bits; i++) {
      const bit = this.bit(probs, base + m)
      m = (m << 1) + bit
      symbol |= bit << i
    }
    return symbol
  }

  get finished() {
    return this.code === 0
  }
}

const LEN_LOW = 2
const LEN_MID = 2 + 16 * 8
const LEN_HIGH = 2 + 32 * 8

function decodeLength(rc: RangeDecoder, probs: Uint16Array, posState: number): number {
  if (rc.bit(probs, 0) === 0) return rc.tree(probs, LEN_LOW + posState * 8, 3)
  if (rc.bit(probs, 1) === 0) return 8 + rc.tree(probs, LEN_MID + posState * 8, 3)
  return 16 + rc.tree(probs, LEN_HIGH, 8)
}

const END_MARKER = 0xffffffff
/** bytes decoded between two yields: a few milliseconds */
const STEP = 0x8000

class LzmaDecoder {
  private lc = 0
  private lp = 0
  private pb = 0
  private literal = new Uint16Array(0)
  private isMatch = new Uint16Array(192)
  private isRep = new Uint16Array(12)
  private isRepG0 = new Uint16Array(12)
  private isRepG1 = new Uint16Array(12)
  private isRepG2 = new Uint16Array(12)
  private isRep0Long = new Uint16Array(192)
  private posSlot = new Uint16Array(4 * 64)
  private posSpecial = new Uint16Array(115)
  private align = new Uint16Array(16)
  private lenProbs = new Uint16Array(514)
  private repLenProbs = new Uint16Array(514)
  private state = 0
  private rep0 = 0
  private rep1 = 0
  private rep2 = 0
  private rep3 = 0
  /** where the dictionary starts (LZMA2 resets it) */
  dictStart = 0
  /** where the last state reset was: positions count from there */
  private posBase = 0
  pos = 0

  constructor(readonly out: Uint8Array) {}

  setProps(props: number) {
    if (props >= 9 * 5 * 5) throw new CorruptError()
    this.lc = props % 9
    props = Math.floor(props / 9)
    this.lp = props % 5
    this.pb = Math.floor(props / 5)
    this.literal = new Uint16Array(0x300 << (this.lc + this.lp))
  }

  resetState() {
    for (const probs of [
      this.literal,
      this.isMatch,
      this.isRep,
      this.isRepG0,
      this.isRepG1,
      this.isRepG2,
      this.isRep0Long,
      this.posSlot,
      this.posSpecial,
      this.align,
      this.lenProbs,
      this.repLenProbs,
    ])
      probs.fill(1024)
    this.state = this.rep0 = this.rep1 = this.rep2 = this.rep3 = 0
    this.posBase = this.pos
  }

  private distance(rc: RangeDecoder, len: number): number {
    const slot = rc.tree(this.posSlot, Math.min(len, 3) * 64, 6)
    if (slot < 4) return slot
    const directBits = (slot >>> 1) - 1
    let dist = (2 | (slot & 1)) * 2 ** directBits
    if (slot < 14) return dist + rc.reverse(this.posSpecial, dist - slot, directBits)
    dist += rc.direct(directBits - 4) * 16
    return dist + rc.reverse(this.align, 0, 4)
  }

  /** decode until `limit` bytes are out (or the end marker, where allowed), a step at a time */
  *decode(rc: RangeDecoder, limit: number, endMarker: boolean): Generator<void, void> {
    if (limit > this.out.length) throw new CorruptError()
    while (this.pos < limit) {
      if (this.step(rc, limit, endMarker, Math.min(limit, this.pos + STEP))) return
      yield
    }
  }

  /** decode up to `limit`, stopping at the first symbol past `until`; true at the end marker */
  private step(rc: RangeDecoder, limit: number, endMarker: boolean, until: number): boolean {
    const out = this.out
    const pbMask = (1 << this.pb) - 1
    const lpMask = (1 << this.lp) - 1
    while (this.pos < until) {
      const posState = (this.pos - this.posBase) & pbMask
      const state = this.state
      if (rc.bit(this.isMatch, (state << 4) + posState) === 0) {
        const prev = this.pos > this.dictStart ? out[this.pos - 1]! : 0
        const base =
          0x300 * ((((this.pos - this.posBase) & lpMask) << this.lc) + (prev >>> (8 - this.lc)))
        let symbol = 1
        if (state >= 7) {
          let matchByte = out[this.pos - this.rep0 - 1]!
          do {
            const matchBit = (matchByte >>> 7) & 1
            matchByte <<= 1
            const bit = rc.bit(this.literal, base + ((1 + matchBit) << 8) + symbol)
            symbol = (symbol << 1) | bit
            if (matchBit !== bit) break
          } while (symbol < 0x100)
        }
        while (symbol < 0x100) symbol = (symbol << 1) | rc.bit(this.literal, base + symbol)
        out[this.pos++] = symbol - 0x100
        this.state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6
        continue
      }
      let len: number
      if (rc.bit(this.isRep, state) !== 0) {
        if (this.pos === this.dictStart) throw new CorruptError()
        if (rc.bit(this.isRepG0, state) === 0) {
          if (rc.bit(this.isRep0Long, (state << 4) + posState) === 0) {
            this.state = state < 7 ? 9 : 11
            out[this.pos] = out[this.pos - this.rep0 - 1]!
            this.pos++
            continue
          }
        } else {
          let dist: number
          if (rc.bit(this.isRepG1, state) === 0) dist = this.rep1
          else {
            if (rc.bit(this.isRepG2, state) === 0) dist = this.rep2
            else {
              dist = this.rep3
              this.rep3 = this.rep2
            }
            this.rep2 = this.rep1
          }
          this.rep1 = this.rep0
          this.rep0 = dist
        }
        len = decodeLength(rc, this.repLenProbs, posState)
        this.state = state < 7 ? 8 : 11
      } else {
        this.rep3 = this.rep2
        this.rep2 = this.rep1
        this.rep1 = this.rep0
        len = decodeLength(rc, this.lenProbs, posState)
        this.state = state < 7 ? 7 : 10
        this.rep0 = this.distance(rc, len)
        if (this.rep0 === END_MARKER) {
          if (!endMarker || !rc.finished) throw new CorruptError()
          return true
        }
        if (this.rep0 >= this.pos - this.dictStart) throw new CorruptError()
      }
      len += 2
      if (this.pos + len > limit) throw new CorruptError()
      const from = this.pos - this.rep0 - 1
      for (let i = 0; i < len; i++) out[this.pos + i] = out[from + i]!
      this.pos += len
    }
    return false
  }
}

/** an LZMA stream (7z's coder `030101`, 5 property bytes) into `size` bytes */
export function* lzma(
  input: Uint8Array,
  props: Uint8Array,
  size: number,
): Generator<void, Uint8Array> {
  const decoder = new LzmaDecoder(new Uint8Array(size))
  decoder.setProps(props[0] ?? 0)
  decoder.resetState()
  yield* decoder.decode(new RangeDecoder(input, 0), size, true)
  return decoder.out
}

/** an LZMA2 stream (7z's coder `21`) into `size` bytes */
export function* lzma2(input: Uint8Array, size: number): Generator<void, Uint8Array> {
  const decoder = new LzmaDecoder(new Uint8Array(size))
  let at = 0
  let hasProps = false
  for (;;) {
    const control = input[at++]
    if (control === undefined) throw new CorruptError()
    if (control === 0) break
    if (control === 1 || control === 2) {
      const length = ((input[at]! << 8) | input[at + 1]!) + 1
      at += 2
      if (control === 1) decoder.dictStart = decoder.pos
      if (decoder.pos + length > size || at + length > input.length) throw new CorruptError()
      decoder.out.set(input.subarray(at, at + length), decoder.pos)
      decoder.pos += length
      at += length
      continue
    }
    if (control < 0x80) throw new CorruptError()
    const unpacked = ((control & 0x1f) << 16) + (input[at]! << 8) + input[at + 1]! + 1
    const packed = (input[at + 2]! << 8) + input[at + 3]! + 1
    at += 4
    const mode = (control >>> 5) & 3
    if (mode === 3) decoder.dictStart = decoder.pos
    if (mode >= 2) {
      decoder.setProps(input[at++]!)
      hasProps = true
    }
    if (!hasProps) throw new CorruptError()
    if (mode >= 1) decoder.resetState()
    yield* decoder.decode(new RangeDecoder(input, at), decoder.pos + unpacked, false)
    at += packed
  }
  if (decoder.pos !== size) throw new CorruptError()
  return decoder.out
}

const isMsByte = (b: number) => b === 0 || b === 0xff
const MASK_ALLOWED = [true, true, true, false, true, false, false, false]
const MASK_BIT = [0, 1, 2, 2, 3, 3, 3, 3]

/** undo the x86 branch filter (7z's coder `03030103`), in place */
export function bcjX86(data: Uint8Array): Uint8Array {
  const size = data.length
  if (size < 5) return data
  let pos = 0
  let prevPos = -1
  let prevMask = 0
  const limit = size - 4
  for (;;) {
    while (pos < limit && (data[pos]! & 0xfe) !== 0xe8) pos++
    if (pos >= limit) break
    const gap = pos - prevPos
    if (gap > 3) prevMask = 0
    else {
      prevMask = (prevMask << (gap - 1)) & 7
      if (prevMask !== 0) {
        const b = data[pos + 4 - MASK_BIT[prevMask]!]!
        if (!MASK_ALLOWED[prevMask] || isMsByte(b)) {
          prevPos = pos
          prevMask = ((prevMask << 1) & 7) | 1
          pos++
          continue
        }
      }
    }
    prevPos = pos
    if (isMsByte(data[pos + 4]!)) {
      let src =
        ((data[pos + 4]! << 24) |
          (data[pos + 3]! << 16) |
          (data[pos + 2]! << 8) |
          data[pos + 1]!) >>>
        0
      let dest: number
      for (;;) {
        dest = (src - (pos + 5)) >>> 0
        if (prevMask === 0) break
        const index = MASK_BIT[prevMask]! * 8
        if (!isMsByte((dest >>> (24 - index)) & 0xff)) break
        src = (dest ^ (2 ** (32 - index) - 1)) >>> 0
      }
      data[pos + 4] = (dest >>> 24) & 1 ? 0xff : 0
      data[pos + 3] = (dest >>> 16) & 0xff
      data[pos + 2] = (dest >>> 8) & 0xff
      data[pos + 1] = dest & 0xff
      pos += 5
    } else {
      prevMask = ((prevMask << 1) & 7) | 1
      pos++
    }
  }
  return data
}

/** undo the Delta filter (7z's coder `03`), in place */
export function delta(data: Uint8Array, props: Uint8Array): Uint8Array {
  const distance = (props[0] ?? 0) + 1
  for (let i = distance; i < data.length; i++) data[i] = (data[i]! + data[i - distance]!) & 0xff
  return data
}
