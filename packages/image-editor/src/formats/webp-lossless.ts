// SPDX-License-Identifier: Apache-2.0
// Lossless WebP (docs/spec/image-editor.md, Save options): our own small writer of the VP8L
// bitstream (RFC 9649), in the format worker. The canvas writes lossy WebP only, and
// jSquash's encoder would be a new dependency with a large WebAssembly file. The picture
// goes through the subtract-green and predictor transforms (a predictor a 16 × 16 tile, the
// one with the smallest residuals), then LZ77 back references and one set of prefix codes.
import type { Pixels } from '../pixels'

/** the tiles of the predictor transform are 2^TILE_BITS pixels a side */
const TILE_BITS = 4
/** the longest back reference, and the farthest (in pixels; distance codes above 120) */
const MAX_LENGTH = 4096
const MAX_DISTANCE = (1 << 20) - 120
/** back references shorter than this are written as literals */
const MIN_MATCH = 3
/** how many earlier places with the same two pixels are tried */
const CHAIN = 16
/** the order the code length code's lengths are written in */
const CODE_LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

/** a WebP file holding `p` without loss */
export function webpLossless(p: Pixels): Uint8Array {
  const { width, height } = p
  const argb = new Uint32Array(width * height)
  let alpha = false
  for (let i = 0, at = 0; i < argb.length; i++, at += 4) {
    const a = p.data[at + 3]!
    if (a !== 255) alpha = true
    argb[i] = ((a << 24) | (p.data[at]! << 16) | (p.data[at + 1]! << 8) | p.data[at + 2]!) >>> 0
  }
  const out = new Bits()
  out.put(0x2f, 8)
  out.put(width - 1, 14)
  out.put(height - 1, 14)
  out.put(alpha ? 1 : 0, 1)
  out.put(0, 3)
  // subtract green: red and blue less green (the decoder adds it back last)
  out.put(1, 1)
  out.put(2, 2)
  for (let i = 0; i < argb.length; i++) {
    const v = argb[i]!
    const g = (v >>> 8) & 0xff
    argb[i] =
      ((v & 0xff00ff00) | ((((v >>> 16) - g) & 0xff) << 16) | (((v & 0xff) - g) & 0xff)) >>> 0
  }
  // the predictor transform
  out.put(1, 1)
  out.put(0, 2)
  out.put(TILE_BITS - 2, 3)
  const { modes, tilesX, tilesY, residuals } = predict(argb, width, height)
  writeImage(out, modes, tilesX, tilesY, false)
  out.put(0, 1)
  writeImage(out, residuals, width, height, true)
  const data = out.bytes()
  const padded = data.length + (data.length & 1)
  const file = new Uint8Array(20 + padded)
  const view = new DataView(file.buffer)
  file.set([0x52, 0x49, 0x46, 0x46], 0)
  view.setUint32(4, 12 + padded, true)
  file.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c], 8)
  view.setUint32(16, data.length, true)
  file.set(data, 20)
  return file
}

/** bits written low bit first */
class Bits {
  private buffer = new Uint8Array(1 << 16)
  private length = 0
  private held = 0
  private count = 0
  put(value: number, bits: number): void {
    if (bits > 16) {
      this.put(value & 0xffff, 16)
      this.put(value >>> 16, bits - 16)
      return
    }
    this.held |= value << this.count
    this.count += bits
    while (this.count >= 8) {
      if (this.length === this.buffer.length) {
        const grown = new Uint8Array(this.buffer.length * 2)
        grown.set(this.buffer)
        this.buffer = grown
      }
      this.buffer[this.length++] = this.held & 0xff
      this.held >>>= 8
      this.count -= 8
    }
  }
  bytes(): Uint8Array {
    const tail = this.count ? [this.held & 0xff] : []
    const out = new Uint8Array(this.length + tail.length)
    out.set(this.buffer.subarray(0, this.length))
    out.set(tail, this.length)
    return out
  }
}

// ---- predictor transform ----

const avg = (a: number, b: number) => ((((a ^ b) & 0xfefefefe) >>> 1) + (a & b)) >>> 0
const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)
function select(l: number, t: number, tl: number): number {
  let fromL = 0
  let fromT = 0
  for (let s = 0; s < 32; s += 8) {
    const c = (tl >>> s) & 0xff
    fromL += Math.abs(((l >>> s) & 0xff) - c)
    fromT += Math.abs(((t >>> s) & 0xff) - c)
  }
  // RFC 9649: the left pixel when the top one is closer to the gradient's estimate
  return fromT < fromL ? l : t
}
/** predictor 12: each channel L + T - TL, clamped */
function addSubtractFull(l: number, t: number, tl: number): number {
  let out = 0
  for (let s = 0; s < 32; s += 8)
    out |= clampByte(((l >>> s) & 0xff) + ((t >>> s) & 0xff) - ((tl >>> s) & 0xff)) << s
  return out >>> 0
}
/** predictor 13: each channel a + (a - TL) / 2 (rounded toward zero), clamped, a the average of L and T */
function addSubtractHalf(a: number, tl: number): number {
  let out = 0
  for (let s = 0; s < 32; s += 8) {
    const c = (a >>> s) & 0xff
    out |= clampByte(c + Math.trunc((c - ((tl >>> s) & 0xff)) / 2)) << s
  }
  return out >>> 0
}

/** the 14 predictors (RFC 9649, 4.1) from the left, top, top-right and top-left pixels */
function predictor(mode: number, l: number, t: number, tr: number, tl: number): number {
  switch (mode) {
    case 0:
      return 0xff000000
    case 1:
      return l
    case 2:
      return t
    case 3:
      return tr
    case 4:
      return tl
    case 5:
      return avg(avg(l, tr), t)
    case 6:
      return avg(l, tl)
    case 7:
      return avg(l, t)
    case 8:
      return avg(tl, t)
    case 9:
      return avg(t, tr)
    case 10:
      return avg(avg(l, tl), avg(t, tr))
    case 11:
      return select(l, t, tl)
    case 12:
      return addSubtractFull(l, t, tl)
    default:
      return addSubtractHalf(avg(l, t), tl)
  }
}

/** what predicts pixel (x, y) in `mode`: the edges use black, the left or the top pixel */
function predicted(argb: Uint32Array, width: number, x: number, y: number, mode: number): number {
  const i = y * width + x
  if (y === 0) return x === 0 ? 0xff000000 : argb[i - 1]!
  if (x === 0) return argb[i - width]!
  // on the right edge the top-right pixel is the row's first (the next one in memory)
  return predictor(mode, argb[i - 1]!, argb[i - width]!, argb[i - width + 1]!, argb[i - width - 1]!)
}

/** each channel of `v` less that of `p`, modulo 256 */
const residual = (v: number, p: number) =>
  (((0x00ff00ff + (v & 0xff00ff00) - (p & 0xff00ff00)) & 0xff00ff00) |
    ((0xff00ff00 + (v & 0x00ff00ff) - (p & 0x00ff00ff)) & 0x00ff00ff)) >>>
  0
/** how far `v` is from `p`, summed over the channels (each the shorter way round) */
function cost(v: number, p: number): number {
  let sum = 0
  for (let s = 0; s < 32; s += 8) {
    const c = (((v >>> s) & 0xff) - ((p >>> s) & 0xff)) & 0xff
    sum += c < 128 ? c : 256 - c
  }
  return sum
}

function predict(argb: Uint32Array, width: number, height: number) {
  const size = 1 << TILE_BITS
  const tilesX = Math.ceil(width / size)
  const tilesY = Math.ceil(height / size)
  const modes = new Uint32Array(tilesX * tilesY)
  const residuals = new Uint32Array(argb.length)
  for (let ty = 0; ty < tilesY; ty++)
    for (let tx = 0; tx < tilesX; tx++) {
      const [x0, y0] = [tx * size, ty * size]
      const [x1, y1] = [Math.min(width, x0 + size), Math.min(height, y0 + size)]
      let best = 0
      let bestCost = Infinity
      for (let mode = 0; mode < 14; mode++) {
        let sum = 0
        // judged on every other pixel of every other row: a quarter of the work, nearly the same choice
        for (let y = y0; y < y1 && sum < bestCost; y += 2)
          for (let x = x0 + (y & 1); x < x1; x += 2)
            sum += cost(argb[y * width + x]!, predicted(argb, width, x, y, mode))
        if (sum < bestCost) {
          bestCost = sum
          best = mode
        }
      }
      modes[ty * tilesX + tx] = best << 8
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++)
          residuals[y * width + x] = residual(
            argb[y * width + x]!,
            predicted(argb, width, x, y, best),
          )
    }
  return { modes, tilesX, tilesY, residuals }
}

// ---- entropy coding ----

/** a back reference (length, distance in pixels) or a literal pixel (length 0) */
interface Tokens {
  /** the pixel, or the length of a back reference */
  values: Uint32Array
  /** 0 for a literal, else the distance */
  distances: Uint32Array
  count: number
}

/** greedy LZ77 over whole pixels, a hash of two pixels finding earlier places */
function lz77(argb: Uint32Array): Tokens {
  const n = argb.length
  const values = new Uint32Array(n)
  const distances = new Uint32Array(n)
  let count = 0
  const HASH = 1 << 16
  const head = new Int32Array(HASH).fill(-1)
  const previous = new Int32Array(n)
  const hash = (i: number) =>
    (Math.imul(argb[i]!, 0x9e3779b1) ^ Math.imul(argb[i + 1]!, 0x85ebca6b)) >>> 16
  const insert = (i: number) => {
    if (i + 1 >= n) return
    const h = hash(i)
    previous[i] = head[h]!
    head[h] = i
  }
  let i = 0
  while (i < n) {
    let bestLength = 0
    let bestDistance = 0
    if (i + 1 < n) {
      const limit = Math.min(MAX_LENGTH, n - i)
      for (
        let j = head[hash(i)]!, tries = 0;
        j >= 0 && tries < CHAIN && i - j <= MAX_DISTANCE;
        j = previous[j]!, tries++
      ) {
        if (argb[j + bestLength] !== argb[i + bestLength]) continue
        let length = 0
        while (length < limit && argb[j + length] === argb[i + length]) length++
        if (length > bestLength) {
          bestLength = length
          bestDistance = i - j
          if (length === limit) break
        }
      }
    }
    if (bestLength >= MIN_MATCH) {
      values[count] = bestLength
      distances[count++] = bestDistance
      for (let k = 0; k < bestLength; k++) insert(i + k)
      i += bestLength
    } else {
      values[count++] = argb[i]!
      insert(i)
      i++
    }
  }
  return { values, distances, count }
}

/** a value of 1 or more as its prefix symbol, extra bit count and extra bits (RFC 9649, 5.2.2) */
function prefix(value: number): [number, number, number] {
  const d = value - 1
  if (d < 4) return [d, 0, 0]
  const high = 31 - Math.clz32(d)
  const second = (d >>> (high - 1)) & 1
  const extra = high - 1
  return [2 * high + second, extra, d & ((1 << extra) - 1)]
}

/** writes an image's pixels: no color cache, (main image) no meta prefix codes, one prefix code group */
function writeImage(
  out: Bits,
  argb: Uint32Array,
  _width: number,
  _height: number,
  main: boolean,
): void {
  out.put(0, 1)
  if (main) out.put(0, 1)
  const tokens = lz77(argb)
  const green = new Uint32Array(256 + 24)
  const red = new Uint32Array(256)
  const blue = new Uint32Array(256)
  const alpha = new Uint32Array(256)
  const distance = new Uint32Array(40)
  for (let t = 0; t < tokens.count; t++) {
    const v = tokens.values[t]!
    if (tokens.distances[t]) {
      green[256 + prefix(v)[0]]!++
      distance[prefix(tokens.distances[t]! + 120)[0]]!++
    } else {
      green[(v >>> 8) & 0xff]!++
      red[(v >>> 16) & 0xff]!++
      blue[v & 0xff]!++
      alpha[v >>> 24]!++
    }
  }
  const codes = [green, red, blue, alpha, distance].map((counts) => writeCode(out, counts))
  const [g, r, b, a, dist] = codes as [Code, Code, Code, Code, Code]
  const symbol = (code: Code, s: number) => {
    if (code.lengths[s]) out.put(code.codes[s]!, code.lengths[s]!)
  }
  for (let t = 0; t < tokens.count; t++) {
    const v = tokens.values[t]!
    if (tokens.distances[t]) {
      const [lp, lBits, lExtra] = prefix(v)
      symbol(g, 256 + lp)
      if (lBits) out.put(lExtra, lBits)
      const [dp, dBits, dExtra] = prefix(tokens.distances[t]! + 120)
      symbol(dist, dp)
      if (dBits) out.put(dExtra, dBits)
    } else {
      symbol(g, (v >>> 8) & 0xff)
      symbol(r, (v >>> 16) & 0xff)
      symbol(b, v & 0xff)
      symbol(a, v >>> 24)
    }
  }
}

interface Code {
  lengths: Uint8Array
  /** each symbol's code, its bits reversed (they are written low bit first) */
  codes: Uint16Array
}

/** Huffman code lengths of at most `limit` bits for `counts` (a symbol unused gets 0) */
function codeLengths(counts: ArrayLike<number>, limit: number): Uint8Array {
  const n = counts.length
  let weights = Array.from(counts)
  for (;;) {
    const used = weights.map((w, s) => [w, s] as [number, number]).filter(([w]) => w > 0)
    const lengths = new Uint8Array(n)
    if (used.length === 1) lengths[used[0]![1]] = 1
    if (used.length < 2) return lengths
    // the two-queue method: leaves sorted by weight, joined nodes in the order they are made
    used.sort((x, y) => x[0] - y[0] || x[1] - y[1])
    const weight: number[] = used.map(([w]) => w)
    const parent: number[] = new Array(used.length * 2 - 1).fill(-1)
    let leaf = 0
    let node = used.length
    const smallest = () =>
      leaf < used.length && (node >= weight.length || weight[leaf]! <= weight[node]!)
        ? leaf++
        : node++
    while (weight.length < used.length * 2 - 1) {
      const x = smallest()
      const y = smallest()
      parent[x] = parent[y] = weight.length
      weight.push(weight[x]! + weight[y]!)
    }
    let longest = 0
    const depth = new Array<number>(weight.length).fill(0)
    for (let k = weight.length - 2; k >= 0; k--) {
      depth[k] = depth[parent[k]!]! + 1
      if (k < used.length) {
        lengths[used[k]![1]] = depth[k]!
        longest = Math.max(longest, depth[k]!)
      }
    }
    if (longest <= limit) return lengths
    // too deep: flatten the weights and try again
    weights = weights.map((w) => (w > 0 ? Math.max(1, w >> 1) : 0))
  }
}

/** canonical codes for `lengths` (shorter codes first, then by symbol), bits reversed */
function canonical(lengths: Uint8Array): Uint16Array {
  const count = new Uint16Array(16)
  for (const l of lengths) if (l) count[l]!++
  const next = new Uint16Array(16)
  for (let l = 1, code = 0; l < 16; l++) {
    code = (code + (l > 1 ? count[l - 1]! : 0)) << 1
    next[l] = code
  }
  const codes = new Uint16Array(lengths.length)
  for (let s = 0; s < lengths.length; s++) {
    const l = lengths[s]!
    if (!l) continue
    let c = next[l]!++
    let reversed = 0
    for (let k = 0; k < l; k++) {
      reversed = (reversed << 1) | (c & 1)
      c >>= 1
    }
    codes[s] = reversed
  }
  return codes
}

/** writes the prefix code for `counts` (a simple code for up to two small symbols) and returns it */
function writeCode(out: Bits, counts: Uint32Array): Code {
  const used: number[] = []
  for (let s = 0; s < counts.length; s++) if (counts[s]) used.push(s)
  const lengths = new Uint8Array(counts.length)
  if (used.length <= 2 && used.every((s) => s < 256)) {
    // simple code: one symbol takes no bits; two take one each
    const [first = 0, second] = used
    out.put(1, 1)
    out.put(used.length === 2 ? 1 : 0, 1)
    if (first < 2) {
      out.put(0, 1)
      out.put(first, 1)
    } else {
      out.put(1, 1)
      out.put(first, 8)
    }
    if (second !== undefined) {
      out.put(second, 8)
      lengths[first] = lengths[second] = 1
    }
    return { lengths, codes: canonical(lengths) }
  }
  // a normal code needs two symbols at least
  const weights = Array.from(counts)
  if (used.length === 1) weights[used[0] === 0 ? 1 : 0] = 1
  const codeLens = codeLengths(weights, 15)
  // the lengths, run-length coded: 0–15 as they are, 17 and 18 for runs of zeros
  const runs: [number, number][] = []
  for (let s = 0; s < codeLens.length;) {
    const l = codeLens[s]!
    if (l) {
      runs.push([l, 0])
      s++
      continue
    }
    let zeros = 1
    while (s + zeros < codeLens.length && !codeLens[s + zeros] && zeros < 138) zeros++
    if (zeros >= 11) runs.push([18, zeros - 11])
    else if (zeros >= 3) runs.push([17, zeros - 3])
    else for (let k = 0; k < zeros; k++) runs.push([0, 0])
    s += zeros
  }
  const lengthCounts = new Array<number>(19).fill(0)
  for (const [symbol] of runs) lengthCounts[symbol]!++
  if (lengthCounts.filter(Boolean).length < 2) lengthCounts[lengthCounts[0] ? 1 : 0] = 1
  const lengthLens = codeLengths(lengthCounts, 7)
  const lengthCodes = canonical(lengthLens)
  let written = CODE_LENGTH_ORDER.length
  while (written > 4 && !lengthLens[CODE_LENGTH_ORDER[written - 1]!]) written--
  out.put(0, 1)
  out.put(written - 4, 4)
  for (let k = 0; k < written; k++) out.put(lengthLens[CODE_LENGTH_ORDER[k]!]!, 3)
  // max_symbol not given: lengths for the whole alphabet follow
  out.put(0, 1)
  for (const [symbol, extra] of runs) {
    out.put(lengthCodes[symbol]!, lengthLens[symbol]!)
    if (symbol === 17) out.put(extra, 3)
    if (symbol === 18) out.put(extra, 7)
  }
  return { lengths: codeLens, codes: canonical(codeLens) }
}
