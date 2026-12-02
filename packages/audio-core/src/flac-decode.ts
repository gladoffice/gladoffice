// SPDX-License-Identifier: Apache-2.0
/**
 * A minimal FLAC decoder (the CLI's FLAC input, where Node has no audio decoder, and the
 * tests): STREAMINFO, then every frame with its CRC-8 and CRC-16 checked; CONSTANT,
 * VERBATIM, FIXED and LPC subframes, partitioned Rice residuals and the stereo
 * decorrelation modes. A stream that states no length in STREAMINFO is read to the end of
 * the file; a cut or damaged file throws.
 */

class Bits {
  pos = 0
  constructor(readonly bytes: Uint8Array) {}
  bit(): number {
    // a damaged or cut file ends here instead of reading zeros for ever
    if (this.pos >= this.bytes.length * 8) throw new Error('unexpected end of the FLAC file')
    const b = (this.bytes[this.pos >> 3]! >> (7 - (this.pos & 7))) & 1
    this.pos++
    return b
  }
  read(n: number): number {
    let v = 0
    for (let i = 0; i < n; i++) v = v * 2 + this.bit()
    return v
  }
  signed(n: number): number {
    const v = this.read(n)
    return n && v >= 2 ** (n - 1) ? v - 2 ** n : v
  }
  unary(): number {
    let n = 0
    while (!this.bit()) n++
    return n
  }
  align(): void {
    this.pos = (this.pos + 7) & ~7
  }
}

function crc8(bytes: Uint8Array): number {
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff
  }
  return crc
}

function crc16(bytes: Uint8Array): number {
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x8005) & 0xffff : (crc << 1) & 0xffff
  }
  return crc
}

export interface StreamInfo {
  minBlock: number
  maxBlock: number
  minFrame: number
  maxFrame: number
  sampleRate: number
  channels: number
  bits: number
  total: number
  md5: Uint8Array
}

export function streamInfo(file: Uint8Array): StreamInfo {
  const r = new Bits(file)
  if (r.read(32) !== 0x664c6143) throw new Error('not FLAC')
  r.read(1) // last block
  if (r.read(7) !== 0) throw new Error('STREAMINFO is not first')
  if (r.read(24) !== 34) throw new Error('STREAMINFO length')
  return {
    minBlock: r.read(16),
    maxBlock: r.read(16),
    minFrame: r.read(24),
    maxFrame: r.read(24),
    sampleRate: r.read(20),
    channels: r.read(3) + 1,
    bits: r.read(5) + 1,
    total: r.read(36),
    md5: file.slice(26, 42),
  }
}

function residual(r: Bits, n: number, order: number, out: Int32Array): void {
  const method = r.read(2)
  const paramBits = method === 0 ? 4 : 5
  const escape = method === 0 ? 15 : 31
  const partitions = r.read(4)
  let at = order
  for (let p = 0; p < 1 << partitions; p++) {
    const count = (n >> partitions) - (p === 0 ? order : 0)
    const k = r.read(paramBits)
    if (k === escape) {
      const width = r.read(5)
      for (let i = 0; i < count; i++) out[at++] = r.signed(width)
    } else
      for (let i = 0; i < count; i++) {
        const v = r.unary() * 2 ** k + r.read(k)
        out[at++] = v % 2 ? -(v + 1) / 2 : v / 2
      }
  }
}

const FIXED = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]]

function subframe(r: Bits, n: number, bps: number): Int32Array {
  r.read(1)
  const type = r.read(6)
  let wasted = 0
  if (r.bit()) wasted = r.unary() + 1
  bps -= wasted
  const out = new Int32Array(n)
  if (type === 0) out.fill(r.signed(bps))
  else if (type === 1) for (let i = 0; i < n; i++) out[i] = r.signed(bps)
  else {
    let coefs: number[]
    let shift = 0
    let order: number
    if (type >= 8 && type <= 12) {
      order = type - 8
      for (let i = 0; i < order; i++) out[i] = r.signed(bps)
      coefs = FIXED[order]!
    } else if (type >= 32) {
      order = type - 31
      for (let i = 0; i < order; i++) out[i] = r.signed(bps)
      const precision = r.read(4) + 1
      shift = r.signed(5)
      coefs = Array.from({ length: order }, () => r.signed(precision))
    } else throw new Error(`reserved subframe type ${type}`)
    residual(r, n, order, out)
    for (let i = order; i < n; i++) {
      let sum = 0
      for (let j = 0; j < order; j++) sum += coefs[j]! * out[i - 1 - j]!
      out[i] = out[i]! + Math.floor(sum / 2 ** shift)
    }
  }
  if (wasted) for (let i = 0; i < n; i++) out[i] = out[i]! * 2 ** wasted
  return out
}

const RATES = [0, 88200, 176400, 192000, 8000, 16000, 22050, 24000, 32000, 44100, 48000, 96000]
const SIZES = [0, 8, 12, 0, 16, 20, 24, 32]

/** every channel's samples; throws on a bad CRC */
export function decodeFlac(
  file: Uint8Array,
  {
    maxSeconds = Infinity,
  }: {
    /** refuse a stream longer than this, from STREAMINFO or while decoding, before holding it */
    maxSeconds?: number
  } = {},
): {
  info: StreamInfo
  channels: Int32Array[]
  frames: number
} {
  const info = streamInfo(file)
  const maxFrames = maxSeconds * info.sampleRate
  const tooLong = () => new RangeError(`the FLAC stream is longer than ${maxSeconds} s`)
  if (info.total > maxFrames) throw tooLong()
  // skip the metadata blocks
  let at = 4
  for (;;) {
    if (at + 4 > file.length) throw new Error('truncated metadata')
    const last = file[at]! & 0x80
    const size = (file[at + 1]! << 16) | (file[at + 2]! << 8) | file[at + 3]!
    at += 4 + size
    if (at > file.length) throw new Error('truncated metadata')
    if (last) break
  }
  // a stream that states no length (a live encoder's) is read to the end of the file: every
  // byte left must be whole frames, so a cut last frame throws
  const known = info.total > 0
  const parts: Int32Array[][] = Array.from({ length: info.channels }, () => [])
  const r = new Bits(file)
  r.pos = at * 8
  let done = 0
  let frames = 0
  while (known ? done < info.total : r.pos >> 3 < file.length) {
    const start = r.pos >> 3
    if (r.read(14) !== 0x3ffe) throw new Error('frame sync')
    r.read(2)
    const sizeCode = r.read(4)
    const rateCode = r.read(4)
    const assignment = r.read(4)
    const bitsCode = r.read(3)
    r.read(1)
    // UTF-8 coded frame number
    const first = r.read(8)
    let extra = 0
    for (let m = 0x80; first & m && m > 1; m >>= 1) extra++
    for (let i = 1; i < extra; i++) r.read(8)
    let n =
      sizeCode === 1
        ? 192
        : sizeCode <= 5
          ? 576 * 2 ** (sizeCode - 2)
          : sizeCode === 6
            ? r.read(8) + 1
            : sizeCode === 7
              ? r.read(16) + 1
              : 256 * 2 ** (sizeCode - 8)
    if (rateCode === 12) r.read(8)
    else if (rateCode === 13 || rateCode === 14) r.read(16)
    else if (rateCode && RATES[rateCode] !== info.sampleRate) throw new Error('frame rate')
    const bits = bitsCode ? SIZES[bitsCode]! : info.bits
    const headerEnd = r.pos >> 3
    if (r.read(8) !== crc8(file.subarray(start, headerEnd))) throw new Error('header CRC-8')
    const count = assignment < 8 ? assignment + 1 : 2
    const sub: Int32Array[] = []
    for (let c = 0; c < count; c++) {
      const side =
        (assignment === 8 && c === 1) ||
        (assignment === 9 && c === 0) ||
        (assignment === 10 && c === 1)
      sub.push(subframe(r, n, bits + (side ? 1 : 0)))
    }
    if (assignment >= 8) {
      const [a, b] = sub as [Int32Array, Int32Array]
      for (let i = 0; i < n; i++) {
        if (assignment === 8) b[i] = a[i]! - b[i]!
        else if (assignment === 9) a[i] = a[i]! + b[i]!
        else {
          const mid = a[i]! * 2 + (b[i]! & 1)
          a[i] = (mid + b[i]!) >> 1
          b[i] = (mid - b[i]!) >> 1
        }
      }
    }
    r.align()
    const end = r.pos >> 3
    if (r.read(16) !== crc16(file.subarray(start, end))) throw new Error('frame CRC-16')
    if (known) n = Math.min(n, info.total - done)
    sub.forEach((s, c) => parts[c]!.push(n < s.length ? s.subarray(0, n) : s))
    done += n
    if (done > maxFrames) throw tooLong()
    frames++
  }
  const channels = parts.map((list) => {
    const out = new Int32Array(done)
    let to = 0
    for (const part of list) {
      out.set(part, to)
      to += part.length
    }
    return out
  })
  return { info: known ? info : { ...info, total: done }, channels, frames }
}

/** a FLAC file as float channels (-1 to 1), like `readWav` */
export function readFlac(
  file: Uint8Array,
  options: { maxSeconds?: number } = {},
): {
  channels: Float32Array[]
  sampleRate: number
  bits: number
} {
  const { info, channels } = decodeFlac(file, options)
  const scale = 2 ** (info.bits - 1)
  return {
    channels: channels.map((c) => Float32Array.from(c, (v) => v / scale)),
    sampleRate: info.sampleRate,
    bits: info.bits,
  }
}
