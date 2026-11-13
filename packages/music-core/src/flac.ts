// SPDX-License-Identifier: Apache-2.0
/**
 * FLAC export (docs/spec/music.md): our own synchronous encoder, usable in a Worker. A
 * fixed-blocksize stream of 4096-sample frames; each subframe is the smallest of CONSTANT,
 * VERBATIM, FIXED (orders 0-4) and LPC (Tukey(0.5) window, Levinson-Durbin, order up to 12),
 * with partitioned Rice residuals; stereo frames keep the smallest of left/right, left/side,
 * right/side and mid/side. STREAMINFO is the only metadata block and carries the PCM's MD5.
 */
import type { StereoBuffer } from './synth/render'

const BLOCK = 4096
const MAX_LPC_ORDER = 12
const MAX_PARTITION_ORDER = 8
/** residuals stay well inside 32 bits, as every decoder expects */
const RESIDUAL_LIMIT = 2 ** 30

const CONSTANT = 0
const VERBATIM = 1
const FIXED = 2
const LPC = 3

// ---- CRC-8 (poly 0x07) and CRC-16 (poly 0x8005) ----

const CRC8 = new Uint8Array(256)
const CRC16 = new Uint16Array(256)
for (let i = 0; i < 256; i++) {
  let c8 = i
  let c16 = i << 8
  for (let b = 0; b < 8; b++) {
    c8 = c8 & 0x80 ? (c8 << 1) ^ 0x07 : c8 << 1
    c16 = c16 & 0x8000 ? (c16 << 1) ^ 0x8005 : c16 << 1
  }
  CRC8[i] = c8
  CRC16[i] = c16
}

// ---- MD5 (RFC 1321), streaming ----

const MD5_K = new Int32Array(64)
for (let i = 0; i < 64; i++) MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0
const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]

class Md5 {
  private h = new Int32Array([0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476])
  private block = new Uint8Array(64)
  private words = new Int32Array(16)
  private used = 0
  private length = 0

  update(data: Uint8Array, end = data.length): void {
    this.length += end
    let at = 0
    while (at < end) {
      const take = Math.min(64 - this.used, end - at)
      this.block.set(data.subarray(at, at + take), this.used)
      this.used += take
      at += take
      if (this.used === 64) {
        this.compress()
        this.used = 0
      }
    }
  }

  digest(): Uint8Array {
    const bits = this.length * 8
    const tail = new Uint8Array((this.used < 56 ? 64 : 128) - this.used)
    tail[0] = 0x80
    const n = tail.length
    for (let i = 0; i < 4; i++) {
      tail[n - 8 + i] = ((bits % 2 ** 32) >>> (8 * i)) & 0xff
      tail[n - 4 + i] = (Math.floor(bits / 2 ** 32) >>> (8 * i)) & 0xff
    }
    this.update(tail)
    const out = new Uint8Array(16)
    for (let i = 0; i < 16; i++) out[i] = this.h[i >> 2]! >>> (8 * (i & 3))
    return out
  }

  private compress(): void {
    const m = this.words
    const b8 = this.block
    for (let i = 0; i < 16; i++)
      m[i] = b8[i * 4]! | (b8[i * 4 + 1]! << 8) | (b8[i * 4 + 2]! << 16) | (b8[i * 4 + 3]! << 24)
    const h = this.h
    let a = h[0]!,
      b = h[1]!,
      c = h[2]!,
      d = h[3]!
    for (let i = 0; i < 64; i++) {
      let f: number, g: number
      if (i < 16) {
        f = (b & c) | (~b & d)
        g = i
      } else if (i < 32) {
        f = (d & b) | (~d & c)
        g = (5 * i + 1) & 15
      } else if (i < 48) {
        f = b ^ c ^ d
        g = (3 * i + 5) & 15
      } else {
        f = c ^ (b | ~d)
        g = (7 * i) & 15
      }
      f = (f + a + MD5_K[i]! + m[g]!) | 0
      a = d
      d = c
      c = b
      const s = MD5_S[(i >> 4) * 4 + (i & 3)]!
      b = (b + ((f << s) | (f >>> (32 - s)))) | 0
    }
    h[0] = (h[0]! + a) | 0
    h[1] = (h[1]! + b) | 0
    h[2] = (h[2]! + c) | 0
    h[3] = (h[3]! + d) | 0
  }
}

// ---- bit writer ----

class BitWriter {
  bytes: Uint8Array
  pos = 0
  private acc = 0
  private count = 0

  constructor(size: number) {
    this.bytes = new Uint8Array(Math.max(64, size))
  }

  /** writes the low `bits` (0-32) bits of a non-negative integer */
  write(value: number, bits: number): void {
    if (bits > 24) {
      this.write(Math.floor(value / 65536), bits - 16)
      value &= 0xffff
      bits = 16
    }
    this.acc = (this.acc << bits) | (value & ((1 << bits) - 1))
    this.count += bits
    while (this.count >= 8) {
      this.count -= 8
      if (this.pos === this.bytes.length) {
        const next = new Uint8Array(this.bytes.length * 2)
        next.set(this.bytes)
        this.bytes = next
      }
      this.bytes[this.pos++] = this.acc >>> this.count
    }
    this.acc &= (1 << this.count) - 1
  }

  signed(value: number, bits: number): void {
    this.write(value < 0 ? value + 2 ** bits : value, bits)
  }

  /** one Rice code: the quotient in unary (zeros, then a one), then the low k bits */
  rice(u: number, k: number): void {
    let q = u >>> k
    while (q > 24) {
      this.write(0, 24)
      q -= 24
    }
    if (q) this.write(0, q)
    this.write((1 << k) | (u & ((1 << k) - 1)), k + 1)
  }

  align(): void {
    if (this.count) this.write(0, 8 - this.count)
  }
}

// ---- residual coding ----

const riceSums = new Float64Array(1 << MAX_PARTITION_ORDER)
const riceTry = new Uint8Array(1 << MAX_PARTITION_ORDER)
/** the result of the last `riceSearch` */
const riceBest = { bits: 0, order: 0, method: 0, params: new Uint8Array(1 << MAX_PARTITION_ORDER) }

/** estimated bits of `count` Rice codes with parameter k whose zigzag values sum to `sum` */
function riceBits(sum: number, count: number, k: number): number {
  const scale = 1 << k
  return count * (k + 1) + Math.max(0, (sum - (count * (scale - 1)) / 2) / scale)
}

/** chooses the partition order and parameters; sets `riceBest` and returns its bits */
function riceSearch(residual: Int32Array, n: number, predictor: number): number {
  let top = 0
  while (top < MAX_PARTITION_ORDER && n % (2 << top) === 0 && n >> (top + 1) > predictor) top++
  const size = n >> top
  for (let p = 0, i = predictor; p < 1 << top; p++) {
    let sum = 0
    for (const end = (p + 1) * size; i < end; i++) {
      const r = residual[i]!
      sum += r < 0 ? -2 * r - 1 : 2 * r
    }
    riceSums[p] = sum
  }
  riceBest.bits = Infinity
  for (let order = top; order >= 0; order--) {
    const parts = 1 << order
    const partSize = n >> order
    let bits = 0,
      maxK = 0
    for (let p = 0; p < parts; p++) {
      const count = partSize - (p === 0 ? predictor : 0)
      const sum = riceSums[p]!
      let k = 0
      if (count > 0 && sum > count) {
        const guess = Math.min(30, 31 - Math.clz32(sum / count))
        let best = Infinity
        for (let t = Math.max(0, guess - 1); t <= Math.min(30, guess + 1); t++) {
          const cost = riceBits(sum, count, t)
          if (cost < best) {
            best = cost
            k = t
          }
        }
        bits += best
      } else bits += count > 0 ? riceBits(sum, count, 0) : 0
      riceTry[p] = k
      if (k > maxK) maxK = k
    }
    const method = maxK > 14 ? 1 : 0
    bits += 6 + parts * (method ? 5 : 4)
    if (bits < riceBest.bits) {
      riceBest.bits = bits
      riceBest.order = order
      riceBest.method = method
      riceBest.params.set(riceTry.subarray(0, parts))
    }
    for (let p = 0; p < parts >> 1; p++) riceSums[p] = riceSums[2 * p]! + riceSums[2 * p + 1]!
  }
  return Math.ceil(riceBest.bits)
}

// ---- subframes ----

let windowLength = -1
let windowValues = new Float64Array(0)
/** Tukey(0.5) window */
function tukey(n: number): Float64Array {
  if (n === windowLength) return windowValues
  const w = new Float64Array(n).fill(1)
  const taper = Math.floor((0.5 * n) / 2)
  for (let i = 0; i < taper; i++) {
    const v = 0.5 * (1 - Math.cos((Math.PI * i) / taper))
    w[i] = v
    w[n - 1 - i] = v
  }
  windowLength = n
  windowValues = w
  return w
}

const windowed = new Float64Array(BLOCK)
const autoc = new Float64Array(MAX_LPC_ORDER + 1)
/** predictor coefficients of every order, row m-1 holds order m */
const lpcRows = new Float64Array(MAX_LPC_ORDER * MAX_LPC_ORDER)
const lpcErrors = new Float64Array(MAX_LPC_ORDER + 1)
const lpcTemp = new Float64Array(MAX_LPC_ORDER)
const quantized = new Int32Array(MAX_LPC_ORDER)

class Subframe {
  kind = VERBATIM
  bits = 0
  order = 0
  precision = 0
  shift = 0
  value = 0
  coefs = new Int32Array(MAX_LPC_ORDER)
  partitionOrder = 0
  method = 0
  params = new Uint8Array(1 << MAX_PARTITION_ORDER)
  residual = new Int32Array(BLOCK)
  scratch = new Int32Array(BLOCK)
  x: Int32Array = new Int32Array(0)
  n = 0
  bps = 0

  /** keeps the residual in `scratch` if `bits` is smaller than the current choice */
  private offer(kind: number, order: number, bits: number): void {
    if (bits >= this.bits) return
    this.kind = kind
    this.order = order
    this.bits = bits
    this.partitionOrder = riceBest.order
    this.method = riceBest.method
    this.params.set(riceBest.params.subarray(0, 1 << riceBest.order))
    const t = this.residual
    this.residual = this.scratch
    this.scratch = t
  }

  analyze(x: Int32Array, n: number, bps: number): void {
    this.x = x
    this.n = n
    this.bps = bps
    const first = x[0]!
    let constant = true
    for (let i = 1; i < n && constant; i++) constant = x[i] === first
    if (constant) {
      this.kind = CONSTANT
      this.value = first
      this.bits = 8 + bps
      return
    }
    this.kind = VERBATIM
    this.bits = 8 + n * bps
    this.fixed()
    if (n > 2 * MAX_LPC_ORDER) this.lpc()
  }

  private fixed(): void {
    const { x, n, bps } = this
    const top = Math.min(4, n - 1)
    // pick the order with the smallest absolute residual sum, as libFLAC does
    let s0 = 0,
      s1 = 0,
      s2 = 0,
      s3 = 0,
      s4 = 0
    for (let i = top; i < n; i++) {
      const e0 = x[i]!
      const e1 = e0 - x[i - 1]!
      const e2 = e1 - (x[i - 1]! - x[i - 2]!)
      const e3 = e2 - (x[i - 1]! - 2 * x[i - 2]! + x[i - 3]!)
      const e4 = e3 - (x[i - 1]! - 3 * x[i - 2]! + 3 * x[i - 3]! - x[i - 4]!)
      s0 += Math.abs(e0)
      s1 += Math.abs(e1)
      s2 += Math.abs(e2)
      s3 += Math.abs(e3)
      s4 += Math.abs(e4)
    }
    const sums = [s0, s1, s2, s3, s4]
    let order = 0
    for (let o = 1; o <= top; o++) if (sums[o]! < sums[order]!) order = o
    const r = this.scratch
    for (let i = order; i < n; i++) {
      const a = x[i]!
      if (order === 0) r[i] = a
      else if (order === 1) r[i] = a - x[i - 1]!
      else if (order === 2) r[i] = a - 2 * x[i - 1]! + x[i - 2]!
      else if (order === 3) r[i] = a - 3 * x[i - 1]! + 3 * x[i - 2]! - x[i - 3]!
      else r[i] = a - 4 * x[i - 1]! + 6 * x[i - 2]! - 4 * x[i - 3]! + x[i - 4]!
    }
    this.offer(FIXED, order, 8 + order * bps + riceSearch(r, n, order))
  }

  private lpc(): void {
    const { x, n, bps } = this
    const w = tukey(n)
    let weight = 0
    for (let i = 0; i < n; i++) {
      windowed[i] = x[i]! * w[i]!
      weight += w[i]! * w[i]!
    }
    const top = Math.min(MAX_LPC_ORDER, n - 1)
    for (let lag = 0; lag <= top; lag++) {
      let sum = 0
      for (let i = lag; i < n; i++) sum += windowed[i]! * windowed[i - lag]!
      autoc[lag] = sum
    }
    if (!(autoc[0]! > 0)) return
    // Levinson-Durbin: x[i] ~ sum a[j] * x[i - 1 - j]
    const a = lpcTemp.fill(0)
    let error = autoc[0]!
    let orders = 0
    for (let m = 1; m <= top; m++) {
      let acc = autoc[m]!
      for (let j = 0; j < m - 1; j++) acc -= a[j]! * autoc[m - 1 - j]!
      const k = acc / error
      for (let j = 0; j < (m - 1) >> 1; j++) {
        const lo = a[j]!,
          hi = a[m - 2 - j]!
        a[j] = lo - k * hi
        a[m - 2 - j] = hi - k * lo
      }
      if ((m - 1) & 1) a[(m - 1) >> 1] = a[(m - 1) >> 1]! * (1 - k)
      a[m - 1] = k
      error *= 1 - k * k
      lpcRows.set(a.subarray(0, m), (m - 1) * MAX_LPC_ORDER)
      orders = m
      if (!(error > autoc[0]! * 1e-12)) {
        error = autoc[0]! * 1e-12
        lpcErrors[m] = error
        break
      }
      lpcErrors[m] = error
    }
    // estimate each order's size from its prediction error, then encode the best two
    const precision = bps > 17 ? 15 : 14
    let best = 0,
      second = 0,
      bestBits = Infinity,
      secondBits = Infinity
    for (let m = 1; m <= orders; m++) {
      const perSample = Math.max(0, 0.5 * Math.log2(lpcErrors[m]! / weight)) + 1
      const bits = (n - m) * perSample + m * (bps + precision)
      if (bits < bestBits) {
        second = best
        secondBits = bestBits
        best = m
        bestBits = bits
      } else if (bits < secondBits) {
        second = m
        secondBits = bits
      }
    }
    if (best) this.tryLpc(best, precision)
    if (second) this.tryLpc(second, precision)
  }

  private tryLpc(order: number, precision: number): void {
    const { x, n, bps } = this
    const row = (order - 1) * MAX_LPC_ORDER
    let cmax = 0
    for (let j = 0; j < order; j++) cmax = Math.max(cmax, Math.abs(lpcRows[row + j]!))
    if (!(cmax > 0) || !Number.isFinite(cmax)) return
    const qmax = (1 << (precision - 1)) - 1
    const shift = Math.min(15, precision - 2 - Math.floor(Math.log2(cmax)))
    if (shift < 0) return
    const scale = 2 ** shift
    let carry = 0
    for (let j = 0; j < order; j++) {
      carry += lpcRows[row + j]! * scale
      const q = Math.max(-qmax - 1, Math.min(qmax, Math.round(carry)))
      carry -= q
      quantized[j] = q
    }
    // sums stay below 2^53 (|q| < 2^15, |x| < 2^25, 12 terms), so Float64 is exact
    const r = this.scratch
    for (let i = order; i < n; i++) {
      let sum = 0
      for (let j = 0; j < order; j++) sum += quantized[j]! * x[i - 1 - j]!
      const e = x[i]! - Math.floor(sum / scale)
      if (e >= RESIDUAL_LIMIT || e <= -RESIDUAL_LIMIT) return
      r[i] = e
    }
    const bits = 8 + order * bps + 4 + 5 + order * precision + riceSearch(r, n, order)
    if (bits >= this.bits) return
    this.offer(LPC, order, bits)
    this.precision = precision
    this.shift = shift
    this.coefs.set(quantized.subarray(0, order))
  }

  write(out: BitWriter): void {
    const { x, n, bps, order } = this
    const type =
      this.kind === CONSTANT
        ? 0
        : this.kind === VERBATIM
          ? 1
          : this.kind === FIXED
            ? 8 | order
            : 32 | (order - 1)
    out.write(type << 1, 8) // zero pad bit, type, no wasted bits
    if (this.kind === CONSTANT) return out.signed(this.value, bps)
    if (this.kind === VERBATIM) {
      for (let i = 0; i < n; i++) out.signed(x[i]!, bps)
      return
    }
    for (let i = 0; i < order; i++) out.signed(x[i]!, bps)
    if (this.kind === LPC) {
      out.write(this.precision - 1, 4)
      out.signed(this.shift, 5)
      for (let j = 0; j < order; j++) out.signed(this.coefs[j]!, this.precision)
    }
    const method = this.method
    out.write(method, 2)
    out.write(this.partitionOrder, 4)
    const parts = 1 << this.partitionOrder
    const size = n >> this.partitionOrder
    const r = this.residual
    for (let p = 0, i = order; p < parts; p++) {
      const k = this.params[p]!
      out.write(k, method ? 5 : 4)
      for (const end = (p + 1) * size; i < end; i++) {
        const e = r[i]!
        out.rice(e < 0 ? -2 * e - 1 : 2 * e, k)
      }
    }
  }
}

// ---- frames ----

const BLOCK_CODES = new Map([
  [192, 1],
  [576, 2],
  [1152, 3],
  [2304, 4],
  [4608, 5],
  [256, 8],
  [512, 9],
  [1024, 10],
  [2048, 11],
  [4096, 12],
  [8192, 13],
  [16384, 14],
  [32768, 15],
])
const RATE_CODES = new Map([
  [88200, 1],
  [176400, 2],
  [192000, 3],
  [8000, 4],
  [16000, 5],
  [22050, 6],
  [24000, 7],
  [32000, 8],
  [44100, 9],
  [48000, 10],
  [96000, 11],
])
const SIZE_CODES: Record<number, number> = { 8: 1, 12: 2, 16: 4, 20: 5, 24: 6 }

function rateCode(rate: number): number {
  const code = RATE_CODES.get(rate)
  if (code) return code
  if (rate % 1000 === 0 && rate / 1000 <= 255) return 12
  if (rate <= 65535) return 13
  if (rate % 10 === 0 && rate / 10 <= 65535) return 14
  return 0
}

function frameHeader(
  out: BitWriter,
  n: number,
  rate: number,
  assignment: number,
  bits: number,
  frame: number,
): void {
  const start = out.pos
  const blockCode = BLOCK_CODES.get(n) ?? (n <= 256 ? 6 : 7)
  const sampleRateCode = rateCode(rate)
  out.write(0xfff8, 16) // sync code, fixed block size
  out.write((blockCode << 4) | sampleRateCode, 8)
  out.write((assignment << 4) | (SIZE_CODES[bits]! << 1), 8)
  // frame number in the extended UTF-8 coding
  if (frame < 0x80) out.write(frame, 8)
  else {
    let extra = 1
    while (frame >= 2 ** (6 + 5 * extra) && extra < 5) extra++
    out.write(((0xff00 >> (extra + 1)) & 0xff) | (frame >>> (6 * extra)), 8)
    for (let i = extra - 1; i >= 0; i--) out.write(0x80 | ((frame >>> (6 * i)) & 0x3f), 8)
  }
  if (blockCode === 6) out.write(n - 1, 8)
  else if (blockCode === 7) out.write(n - 1, 16)
  if (sampleRateCode === 12) out.write(rate / 1000, 8)
  else if (sampleRateCode === 13) out.write(rate, 16)
  else if (sampleRateCode === 14) out.write(rate / 10, 16)
  let crc = 0
  for (let i = start; i < out.pos; i++) crc = CRC8[crc ^ out.bytes[i]!]!
  out.write(crc, 8)
}

/**
 * Integer PCM in, a complete .flac file out. `channels` (1-8, equal lengths) hold signed
 * samples within `bits`. `progress` hears the share encoded after each block.
 */
export function encodeFlac(
  channels: Int32Array[],
  sampleRate: number,
  bits: 16 | 24,
  progress?: (share: number) => void,
): Uint8Array {
  const count = channels.length
  const total = channels[0]?.length ?? 0
  if (count < 1 || count > 8) throw new RangeError('FLAC supports 1 to 8 channels.')
  if (channels.some((c) => c.length !== total)) throw new RangeError('Channels differ in length.')
  if (!Number.isInteger(sampleRate) || sampleRate < 1 || sampleRate >= 2 ** 20)
    throw new RangeError('Unsupported FLAC sample rate.')
  if (bits !== 16 && bits !== 24) throw new RangeError('FLAC export writes 16 or 24 bits.')
  const bytesPerSample = bits / 8
  const low = -(2 ** (bits - 1)),
    high = 2 ** (bits - 1) - 1

  const out = new BitWriter(Math.ceil(total * count * bytesPerSample * 0.7) + 1024)
  const md5 = new Md5()
  const pcm = new Uint8Array(BLOCK * count * bytesPerSample)
  const subframes = Array.from({ length: count === 2 ? 4 : count }, () => new Subframe())
  const mid = new Int32Array(BLOCK)
  const side = new Int32Array(BLOCK)
  let minFrame = Infinity,
    maxFrame = 0

  for (let start = 0, frame = 0; start < total; start += BLOCK, frame++) {
    const n = Math.min(BLOCK, total - start)
    const block = channels.map((c) => c.subarray(start, start + n))
    // MD5 of interleaved little-endian signed samples
    let at = 0
    for (let i = 0; i < n; i++)
      for (let c = 0; c < count; c++) {
        const v = block[c]![i]!
        if (v < low || v > high) throw new RangeError(`Sample out of the ${bits}-bit range.`)
        pcm[at++] = v & 0xff
        pcm[at++] = (v >> 8) & 0xff
        if (bytesPerSample === 3) pcm[at++] = (v >> 16) & 0xff
      }
    md5.update(pcm, at)

    let assignment = count - 1
    let chosen = subframes
    if (count === 2) {
      const [l, r] = block as [Int32Array, Int32Array]
      for (let i = 0; i < n; i++) {
        mid[i] = (l[i]! + r[i]!) >> 1
        side[i] = l[i]! - r[i]!
      }
      const [sl, sr, sm, ss] = subframes as [Subframe, Subframe, Subframe, Subframe]
      sl.analyze(l, n, bits)
      sr.analyze(r, n, bits)
      sm.analyze(mid.subarray(0, n), n, bits)
      ss.analyze(side.subarray(0, n), n, bits + 1)
      const options: [number, Subframe[]][] = [
        [1, [sl, sr]],
        [8, [sl, ss]],
        [9, [ss, sr]],
        [10, [sm, ss]],
      ]
      let best = Infinity
      for (const [code, pair] of options) {
        const size = pair[0]!.bits + pair[1]!.bits
        if (size < best) {
          best = size
          assignment = code
          chosen = pair
        }
      }
    } else for (let c = 0; c < count; c++) subframes[c]!.analyze(block[c]!, n, bits)

    const begin = out.pos
    frameHeader(out, n, sampleRate, assignment, bits, frame)
    for (const s of chosen) s.write(out)
    out.align()
    let crc = 0
    const bytes = out.bytes
    for (let i = begin; i < out.pos; i++)
      crc = ((crc << 8) & 0xffff) ^ CRC16[(crc >>> 8) ^ bytes[i]!]!
    out.write(crc, 16)
    const size = out.pos - begin
    minFrame = Math.min(minFrame, size)
    maxFrame = Math.max(maxFrame, size)
    progress?.((start + n) / total)
  }

  const head = new BitWriter(42)
  head.write(0x664c6143, 32) // fLaC
  head.write(0x80, 8) // last metadata block, STREAMINFO
  head.write(34, 24)
  head.write(BLOCK, 16)
  head.write(BLOCK, 16)
  head.write(maxFrame ? minFrame : 0, 24)
  head.write(maxFrame, 24)
  head.write(sampleRate, 20)
  head.write(count - 1, 3)
  head.write(bits - 1, 5)
  head.write(Math.floor(total / 2 ** 32), 4)
  head.write(total % 2 ** 32, 32)
  const file = new Uint8Array(42 + out.pos)
  file.set(head.bytes.subarray(0, 26))
  file.set(md5.digest(), 26)
  file.set(out.bytes.subarray(0, out.pos), 42)
  return file
}

/** The WAV export's quantisation (`encodeWav`): clamp to ±1, round, NaN as 0. */
export function quantize(buffer: StereoBuffer, bits: 16 | 24): Int32Array[] {
  const max = bits === 16 ? 32767 : 8388607
  const frames = buffer.left.length
  return [buffer.left, buffer.right].map((channel) => {
    const out = new Int32Array(frames)
    for (let i = 0; i < frames; i++) {
      const value = Math.round(Math.max(-1, Math.min(1, channel[i]!)) * max)
      out[i] = value === value ? value : 0
    }
    return out
  })
}

export function encodeFlacAudio(
  buffer: StereoBuffer,
  bits: 16 | 24 = 24,
  progress?: (share: number) => void,
): Uint8Array {
  return encodeFlac(quantize(buffer, bits), buffer.sampleRate, bits, progress)
}
