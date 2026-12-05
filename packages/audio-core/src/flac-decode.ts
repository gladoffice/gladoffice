// SPDX-License-Identifier: Apache-2.0
/**
 * A minimal FLAC decoder (the CLI's FLAC input, where Node has no audio decoder, and the
 * tests): STREAMINFO, then every frame with its CRC-8 and CRC-16 checked; CONSTANT,
 * VERBATIM, FIXED and LPC subframes, partitioned Rice residuals and the stereo
 * decorrelation modes. Every stream is read to the end of the file (zero padding and an
 * ID3v1 tag after the last frame ignored) and its frames are trusted: frames whose channels
 * or length disagree with STREAMINFO, other bytes after the frames, and a cut or damaged
 * file, throw.
 */

class Bits {
  /** the byte being read, a plain number (no 32-bit narrowing, so past 256 MiB too) */
  at = 0
  /** the next bit within it, 0 (the highest) to 7 */
  #bit = 0
  constructor(readonly bytes: Uint8Array) {}
  bit(): number {
    // a damaged or cut file fails here, never reads zeros past its end
    if (this.at >= this.bytes.length) throw new Error('FLAC: past the end of the file')
    const b = (this.bytes[this.at]! >> (7 - this.#bit)) & 1
    if (++this.#bit === 8) {
      this.#bit = 0
      this.at++
    }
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
    if (!this.#bit) return
    this.#bit = 0
    this.at++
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

/**
 * Limits checked from STREAMINFO and again while decoding, before the samples are held (a
 * FLAC compresses silence far below its decoded size).
 */
export interface FlacLimits {
  /** refuse a stream longer than this */
  maxSeconds?: number
  /** refuse a stream with more samples than this, every channel counted */
  maxSamples?: number
}

/** every channel's samples; throws on a bad CRC */
export function decodeFlac(
  file: Uint8Array,
  limits: FlacLimits = {},
): {
  info: StreamInfo
  channels: Int32Array[]
  frames: number
} {
  const count = streamInfo(file).channels
  let channels: Int32Array[] = []
  const { info, done, frames } = decodeBlocks(
    file,
    limits,
    (capacity) =>
      (channels = Array.from({ length: count }, (_, c) =>
        grown(Int32Array, channels[c], capacity),
      )),
    (sub, _n, at) => sub.forEach((s, c) => channels[c]!.set(s, at)),
  )
  return {
    info,
    channels: Array.from({ length: count }, (_, c) =>
      (channels[c] ?? new Int32Array(0)).subarray(0, done),
    ),
    frames,
  }
}

/** `old`'s samples in a new array of `capacity` */
function grown<T extends Int32Array | Float32Array>(
  Kind: new (length: number) => T,
  old: T | undefined,
  capacity: number,
): T {
  const out = new Kind(capacity)
  if (old) out.set(old)
  return out
}

/**
 * The frames in order into the caller's arrays: `grow` is told the frames they must hold
 * before a block lands past them (from at most 2^20 frames, doubling up to the limit and the
 * stated length; never STREAMINFO's length at once), so no array per frame is ever kept.
 */
function decodeBlocks(
  file: Uint8Array,
  { maxSeconds = Infinity, maxSamples = Infinity }: FlacLimits,
  grow: (capacity: number) => void,
  put: (sub: Int32Array[], n: number, at: number) => void,
): { info: StreamInfo; done: number; frames: number; end: number } {
  const info = streamInfo(file)
  const bySamples = maxSamples / info.channels < maxSeconds * info.sampleRate
  const maxFrames = bySamples ? maxSamples / info.channels : maxSeconds * info.sampleRate
  const tooLong = () =>
    new RangeError(
      bySamples
        ? `the FLAC stream holds more than ${maxSamples} samples (${info.channels} channels at ${info.sampleRate} Hz)`
        : `the FLAC stream is longer than ${maxSeconds} s`,
    )
  if (info.total > maxFrames) throw tooLong()
  // skip the metadata blocks
  let at = 4
  for (;;) {
    if (at + 4 > file.length) throw new Error('FLAC: the metadata runs past the end of the file')
    const last = file[at]! & 0x80
    const size = (file[at + 1]! << 16) | (file[at + 2]! << 8) | file[at + 3]!
    at += 4 + size
    if (at > file.length) throw new Error('truncated metadata')
    if (last) break
  }
  // the frames are trusted, not STREAMINFO: every stream is read to the end of the file,
  // every byte left must be whole frames (a cut last frame throws), each frame's samples are
  // counted against the limits from its header before it is decoded, and frames that
  // disagree with STREAMINFO (channels, or a stated length) throw
  const known = info.total > 0
  const mismatch = (what: string) =>
    new Error(`the FLAC frames hold ${what} than STREAMINFO states`)
  // what common files carry after the last frame is ignored: zero padding, then an ID3v1
  // tag (the last 128 bytes, starting "TAG"); any other byte there must start a frame
  const trailing = (from: number) => {
    let to = file.length
    if (to - from >= 128 && file[to - 128] === 0x54 && file[to - 127] === 0x41)
      if (file[to - 126] === 0x47) to -= 128
    for (let i = from; i < to; i++) if (file[i] !== 0) return false
    return true
  }
  const r = new Bits(file)
  r.at = at
  let done = 0
  let frames = 0
  let capacity = 0
  // between frames the reader is on a byte boundary
  while (r.at < file.length && !trailing(r.at)) {
    const start = r.at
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
    const n =
      sizeCode === 1
        ? 192
        : sizeCode <= 5
          ? 576 * 2 ** (sizeCode - 2)
          : sizeCode === 6
            ? r.read(8) + 1
            : sizeCode === 7
              ? r.read(16) + 1
              : 256 * 2 ** (sizeCode - 8)
    // a frame's own sample rate or bit depth must be the stream's: the samples are heard
    // at STREAMINFO's rate, so another would put every pitch and length wrong
    const rate =
      rateCode === 12
        ? r.read(8) * 1000
        : rateCode === 13
          ? r.read(16)
          : rateCode === 14
            ? r.read(16) * 10
            : rateCode === 0
              ? info.sampleRate
              : (RATES[rateCode] ?? -1)
    if (rate !== info.sampleRate)
      throw new Error(
        `a FLAC frame's sample rate is not the ${info.sampleRate} Hz STREAMINFO states`,
      )
    const bits = bitsCode ? SIZES[bitsCode]! : info.bits
    if (bits !== info.bits)
      throw new Error(`a FLAC frame's bit depth is not the ${info.bits} bits STREAMINFO states`)
    // the header is whole bytes
    const headerEnd = r.at
    if (r.read(8) !== crc8(file.subarray(start, headerEnd))) throw new Error('header CRC-8')
    const count = assignment < 8 ? assignment + 1 : 2
    if (count !== info.channels)
      throw new Error(`a FLAC frame has ${count} channels; STREAMINFO states ${info.channels}`)
    if (done + n > maxFrames) throw tooLong()
    if (known && done + n > info.total) throw mismatch('more samples')
    // never made from STREAMINFO alone (a cut file may declare hours): from at most 2^20
    // frames, doubled as the frames decode, up to the limit and the stated length
    if (done + n > capacity) {
      const most = Math.min(maxFrames, known ? info.total : Infinity)
      capacity = Math.floor(Math.min(most, Math.max(done + n, 2 * capacity, 2 ** 20)))
      grow(capacity)
    }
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
    const end = r.at
    if (r.read(16) !== crc16(file.subarray(start, end))) throw new Error('frame CRC-16')
    put(sub, n, done)
    done += n
    frames++
  }
  if (known && done < info.total) throw mismatch('fewer samples')
  return { info: known ? info : { ...info, total: done }, done, frames, end: r.at }
}

/**
 * The audio frames, every one decoded and checked as decodeFlac does but no sample kept:
 * how many, and where the last ends (less than the file's length when zero padding or an
 * ID3v1 tag follows).
 */
export function flacFrames(file: Uint8Array): { end: number; frames: number } {
  const { end, frames } = decodeBlocks(
    file,
    {},
    () => {},
    () => {},
  )
  return { end, frames }
}

/**
 * A FLAC file as float channels (-1 to 1), like `readWav`; with `mono`, one channel mixed
 * block by block, so no copy of every channel is ever held.
 */
export function readFlac(
  file: Uint8Array,
  { mono = false, ...limits }: FlacLimits & { mono?: boolean } = {},
): {
  channels: Float32Array[]
  sampleRate: number
  bits: number
} {
  if (!mono) {
    const { info, channels } = decodeFlac(file, limits)
    const scale = 2 ** (info.bits - 1)
    return {
      channels: channels.map((c) => Float32Array.from(c, (v) => v / scale)),
      sampleRate: info.sampleRate,
      bits: info.bits,
    }
  }
  const head = streamInfo(file)
  const scale = 2 ** (head.bits - 1) * head.channels
  let out = new Float32Array(0)
  const { done } = decodeBlocks(
    file,
    limits,
    (capacity) => (out = grown(Float32Array, out, capacity)),
    (sub, n, at) => {
      for (const s of sub) for (let i = 0; i < n; i++) out[at + i] = out[at + i]! + s[i]! / scale
    },
  )
  return { channels: [out.subarray(0, done)], sampleRate: head.sampleRate, bits: head.bits }
}
