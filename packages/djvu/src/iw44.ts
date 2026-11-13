// SPDX-License-Identifier: Apache-2.0
/**
 * IW44, the wavelet coder of DjVu backgrounds and foregrounds (BG44, FG44, TH44), decoded as
 * the public DjVu 3 specification describes it in Appendix 1: progressive slices of coefficient
 * updates in 32 x 32 blocks, then an interpolating (4, 4) wavelet transform and YCbCr to RGB.
 */
import { ZpDecoder } from './zp'

/** Thrown when an IW44 chunk is not well formed. */
class Iw44Error extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Iw44Error'
  }
}

/* Table 2: the first and last bucket of each band. */
const BAND_FIRST = [0, 1, 2, 3, 4, 8, 12, 16, 32, 48]
const BAND_LAST = [0, 1, 2, 3, 7, 11, 15, 31, 47, 63]
/* Table 4: the initial step sizes. */
const INITIAL_STEP = [
  0x4000, 0x8000, 0x8000, 0x10000, 0x10000, 0x10000, 0x20000, 0x20000, 0x20000, 0x40000, 0x40000,
  0x40000, 0x80000, 0x40000, 0x40000, 0x80000,
]
/* Table 5: the step sizes halved at the end of a slice of each band. */
const BAND_STEPS = [[0, 1, 2, 3, 4, 5, 6], [7], [8], [9], [10], [11], [12], [13], [14], [15]]

/* Table 3: the step size of each coefficient index. */
const STEP_INDEX = new Uint8Array(1024)
for (let i = 0; i < 1024; i++) {
  STEP_INDEX[i] =
    i < 4
      ? i
      : i < 8
        ? 4
        : i < 12
          ? 5
          : i < 16
            ? 6
            : i < 32
              ? 7
              : i < 48
                ? 8
                : i < 64
                  ? 9
                  : i < 128
                    ? 10
                    : i < 192
                      ? 11
                      : i < 256
                        ? 12
                        : i < 512
                          ? 13
                          : i < 768
                            ? 14
                            : 15
}

/* Section 10.6.3: the position (row and column from the lower left) of each coefficient. */
const COEF_ROW = new Uint8Array(1024)
const COEF_COL = new Uint8Array(1024)
for (let i = 0; i < 1024; i++) {
  let r = 0
  let c = 0
  for (let k = 0; k < 5; k++) {
    // Row bits b1 b3 b5 b7 b9 (b1 most significant), column bits b0 b2 b4 b6 b8.
    r |= ((i >> (2 * k + 1)) & 1) << (4 - k)
    c |= ((i >> (2 * k)) & 1) << (4 - k)
  }
  COEF_ROW[i] = r
  COEF_COL[i] = c
}

/** One colour component's coefficients and coding state. */
class Component {
  readonly coef: Int32Array
  /** 1 for a coefficient activated and not refined since (see `reconstruct`) */
  readonly fresh: Uint8Array
  readonly step = Int32Array.from(INITIAL_STEP)
  band = 0
  readonly bucketCtx = new Uint8Array(1)
  readonly coefCtx = new Uint8Array(80)
  readonly activateCtx = new Uint8Array(16)
  readonly increaseCtx = new Uint8Array(1)

  constructor(blocks: number) {
    this.coef = new Int32Array(blocks * 1024)
    this.fresh = new Uint8Array(blocks * 1024)
  }
}

/** The decoding state of one layer (all its chunks of one kind, in order). */
export class Iw44Decoder {
  width = 0
  height = 0
  grey = false
  private delay = 0
  /** chroma at half resolution (the delay byte's top bit clear; see `render`) */
  private halfChroma = false
  private serial = 0
  private comps: Component[] = []
  private blocksWide = 0
  private blocksHigh = 0

  /** Adds one chunk's bytes; chunks must come in order. */
  decodeChunk(data: Uint8Array, start: number, end: number): void {
    if (end - start < 2) throw new Iw44Error('IW44 chunk too short')
    const serial = data[start]!
    const slices = data[start + 1]!
    let at = start + 2
    if (serial !== this.serial) throw new Iw44Error('IW44 chunk out of order')
    if (serial === 0) {
      if (end - at < 7) throw new Iw44Error('IW44 chunk too short')
      const major = data[at]!
      this.grey = (major & 0x80) !== 0
      if ((major & 0x7f) > 1) throw new Iw44Error('IW44 version not supported')
      this.width = (data[at + 2]! << 8) | data[at + 3]!
      this.height = (data[at + 4]! << 8) | data[at + 5]!
      this.delay = data[at + 6]! & 0x7f
      this.halfChroma = (data[at + 6]! & 0x80) === 0
      at += 7
      if (this.width === 0 || this.height === 0) throw new Iw44Error('IW44 image is empty')
      this.blocksWide = (this.width + 31) >> 5
      this.blocksHigh = (this.height + 31) >> 5
      const blocks = this.blocksWide * this.blocksHigh
      this.comps = []
      for (let c = 0; c < (this.grey ? 1 : 3); c++) this.comps.push(new Component(blocks))
    } else if (this.comps.length === 0) throw new Iw44Error('IW44 chunk out of order')
    this.serial++
    const zp = new ZpDecoder(data, at, end)
    for (let s = 0; s < slices; s++) {
      const all = !this.grey && this.delay === 0
      const n = all ? 3 : 1
      for (let c = 0; c < n; c++) this.decodeBand(zp, this.comps[c]!)
      for (let c = 0; c < n; c++) {
        const comp = this.comps[c]!
        for (const i of BAND_STEPS[comp.band]!) comp.step[i] = comp.step[i]! >> 1
        comp.band = comp.band === 9 ? 0 : comp.band + 1
      }
      if (this.delay > 0) this.delay--
    }
  }

  /** Decodes one colour band of a component: a block band for every block. */
  private decodeBand(zp: ZpDecoder, comp: Component): void {
    const band = comp.band
    const first = BAND_FIRST[band]!
    const last = BAND_LAST[band]!
    const nb = last - first + 1
    const coef = comp.coef
    const step = comp.step
    const blocks = this.blocksWide * this.blocksHigh
    const coefState = this.coefState // 1 = active, 2 = potential, for this block band
    const bucketState = this.bucketState
    // Bands 1 to 9 have one step size each; when it is out of range nothing is coded.
    const bandStep = band === 0 ? 0 : step[STEP_INDEX[first * 16]!]!
    if (band !== 0 && (bandStep <= 0 || bandStep >= 0x8000)) return
    for (let b = 0; b < blocks; b++) {
      const base = b * 1024
      // Preliminary flags.
      let blockState = 0
      for (let k = 0; k < nb; k++) {
        const at = base + (first + k) * 16
        let bs = 0
        for (let j = 0; j < 16; j++) {
          let f: number
          if (band !== 0) f = coef[at + j] !== 0 ? 1 : 2
          else {
            const s = step[STEP_INDEX[(first + k) * 16 + j]!]!
            f = s > 0 && s < 0x8000 ? (coef[at + j] !== 0 ? 1 : 2) : 0
          }
          coefState[k * 16 + j] = f
          bs |= f
        }
        bucketState[k] = bs
        blockState |= bs
      }
      if (blockState === 0) continue
      const blockActive = (blockState & 1) !== 0
      // Pass 1: the decode-buckets decision.
      let doBuckets = true
      if (nb === 16 && !blockActive) {
        if (blockState & 2) doBuckets = zp.decode(comp.bucketCtx, 0) === 1
        else doBuckets = false
      }
      if (doBuckets) {
        // Pass 2: the decode-coefficients decision of every potential bucket.
        const decodeFlags = this.decodeFlags
        for (let k = 0; k < nb; k++) {
          decodeFlags[k] = 0
          if (!(bucketState[k]! & 2)) continue
          let n = 0
          if (band !== 0) {
            const t = (first + k) * 4
            for (let j = 0; j < 4; j++) if (coef[base + t + j] !== 0) n++
            if (n > 3) n = 3
          }
          const ctx = band * 8 + (blockActive ? 4 : 0) + n
          decodeFlags[k] = zp.decode(comp.coefCtx, ctx)
        }
        // Pass 3: activate coefficients of the buckets flagged.
        for (let k = 0; k < nb; k++) {
          if (!decodeFlags[k]) continue
          let np = 0
          for (let j = 0; j < 16; j++) if (coefState[k * 16 + j] === 2) np++
          const actx = (bucketState[k]! & 1) !== 0 ? 8 : 0
          for (let j = 0; j < 16; j++) {
            if (coefState[k * 16 + j] !== 2) continue
            const ip = np < 7 ? np : 7
            const i = (first + k) * 16 + j
            if (zp.decode(comp.activateCtx, actx + ip)) {
              const st = step[STEP_INDEX[i]!]!
              const v = st + (st >> 1)
              coef[base + i] = zp.passThrough() ? -v : v
              comp.fresh[base + i] = 1
              np = 0
            }
            if (np > 0) np--
          }
        }
      }
      this.refineActive(zp, comp, base, first, nb, blockActive, coefState, bucketState)
    }
  }

  private readonly decodeFlags = new Uint8Array(16)
  private readonly coefState = new Uint8Array(256)
  private readonly bucketState = new Uint8Array(16)

  /** Pass 4: refines the coefficients that were already active. */
  private refineActive(
    zp: ZpDecoder,
    comp: Component,
    base: number,
    first: number,
    nb: number,
    blockActive: boolean,
    coefState: Uint8Array,
    bucketState: Uint8Array,
  ): void {
    if (!blockActive) return
    const coef = comp.coef
    const step = comp.step
    for (let k = 0; k < nb; k++) {
      if (!(bucketState[k]! & 1)) continue
      for (let j = 0; j < 16; j++) {
        if (coefState[k * 16 + j] !== 1) continue
        const i = (first + k) * 16 + j
        const s = step[STEP_INDEX[i]!]!
        const v = coef[base + i]!
        const a = v < 0 ? -v : v
        const up = a <= 3 * s ? zp.decode(comp.increaseCtx, 0) : zp.passThrough()
        let na: number
        if (s === 1) na = up ? a : a - 1
        else na = up ? a + (s >> 1) : a - (s >> 1)
        coef[base + i] = v < 0 ? -na : na
        comp.fresh[base + i] = 0
      }
    }
  }

  /**
   * Reconstructs the picture: RGBA rows from the top, at the layer's own size or reduced by
   * `subsample` (1, 2, 4, 8, 16 or 32: the transform stops early, coarser scales only).
   */
  render(subsample = 1): { width: number; height: number; rgba: Uint8Array } {
    if (this.comps.length === 0) throw new Iw44Error('IW44 layer has no data')
    const sub = subsample
    const w = this.width
    const h = this.height
    const ow = Math.ceil(w / sub)
    const oh = Math.ceil(h / sub)
    // As built (found by experiment; the specification says the delay byte's top bit is
    // ignored): with the top bit clear, as c44 -crcbhalf writes it, DjVuLibre's decoder
    // stops the chroma transform at scale 2 and repeats each sample over 2 x 2 pixels.
    const planes = this.comps.map((c, k) =>
      k > 0 && this.halfChroma && sub === 1
        ? this.doubled(this.reconstruct(c, 2))
        : this.reconstruct(c, sub),
    )
    const rgba = new Uint8Array(ow * oh * 4)
    const y = planes[0]!
    for (let r = 0; r < oh; r++) {
      // Rows of the planes count from the bottom.
      const src = (oh - 1 - r) * ow
      let o = r * ow * 4
      for (let c = 0; c < ow; c++, o += 4) {
        const yy = clampSigned(y[src + c]!)
        if (this.grey) {
          const g = 127 - yy
          rgba[o] = g
          rgba[o + 1] = g
          rgba[o + 2] = g
        } else {
          const cb = clampSigned(planes[1]![src + c]!)
          const cr = clampSigned(planes[2]![src + c]!)
          const t = yy + 128
          // Section 10.6.7, with the integer rounding of DjVuLibre's decoder (found by experiment).
          rgba[o] = clamp255(t + ((cr * 3) >> 1))
          rgba[o + 1] = clamp255(t - (cb >> 2) - ((cr * 3) >> 2))
          rgba[o + 2] = clamp255(t + 2 * cb - (cb >> 2))
        }
        rgba[o + 3] = 255
      }
    }
    return { width: ow, height: oh, rgba }
  }

  /** A plane reconstructed at half resolution, each sample repeated over 2 x 2 pixels. */
  private doubled(half: Int32Array): Int32Array {
    const w = this.width
    const h = this.height
    const hw = Math.ceil(w / 2)
    const out = new Int32Array(w * h)
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) out[r * w + c] = half[(r >> 1) * hw + (c >> 1)]!
    return out
  }

  /** Places the coefficients and runs the inverse transform; returns the plane at `sub`. */
  private reconstruct(comp: Component, sub: number): Int32Array {
    const w = this.width
    const h = this.height
    const bw = this.blocksWide
    const stride = bw * 32
    const rows = this.blocksHigh * 32
    // One more row, all zeros: the columns' transform reads it for a missing neighbour.
    const plane = new Int32Array(stride * (rows + 1))
    for (let by = 0; by < this.blocksHigh; by++)
      for (let bx = 0; bx < bw; bx++) {
        const base = (by * bw + bx) * 1024
        const origin = by * 32 * stride + bx * 32
        for (let i = 0; i < 1024; i++) {
          let v = comp.coef[base + i]!
          if (v === 0) continue
          // As built: a coefficient activated but not yet refined is drawn an eighth of its
          // activation step nearer zero than 1.5 steps (what DjVuLibre's decoder gives; found
          // by experiment); its coding state keeps the 1.5 steps the refinements build on.
          if (comp.fresh[base + i]) {
            const a = v < 0 ? -v : v
            const d = (1 << (31 - Math.clz32(a))) >> 3
            v = v < 0 ? v + d : v - d
          }
          plane[origin + COEF_ROW[i]! * stride + COEF_COL[i]!] = v
        }
      }
    for (let s = 16; s >= sub; s >>= 1) {
      // Columns, then rows, over the samples whose indices are multiples of s.
      const kmaxRow = Math.floor((h - 1) / s)
      const kmaxCol = Math.floor((w - 1) / s)
      liftColumns(plane, stride, rows * stride, w, s, kmaxRow)
      for (let y = 0; y < h; y += s) lift(plane, y * stride, s, kmaxCol)
    }
    const ow = Math.ceil(w / sub)
    const oh = Math.ceil(h / sub)
    const out = new Int32Array(ow * oh)
    for (let r = 0; r < oh; r++)
      for (let c = 0; c < ow; c++) out[r * ow + c] = plane[r * sub * stride + c * sub]!
    return out
  }
}

/** Scratch line for the transform: the samples of one row or column with 3 zeros each side. */
let line = new Int32Array(64)

/**
 * The inverse transform of every column at scale s (section 10.6.4), a whole row of samples at
 * a time so the plane is read in order: rows k * s for k = 0..kmax, columns 0, s, 2s, ... below
 * w. `zero` is the offset of a row of zeros, read for a neighbour past either end.
 */
function liftColumns(
  p: Int32Array,
  stride: number,
  zero: number,
  w: number,
  s: number,
  kmax: number,
): void {
  if (kmax < 1) return
  const row = (k: number) => (k < 0 || k > kmax ? zero : k * s * stride)
  // Lifting of the even rows; missing neighbours count as 0.
  for (let k = 0; k <= kmax; k += 2) {
    const o = row(k)
    const a = row(k - 1)
    const b = row(k + 1)
    const c = row(k - 3)
    const d = row(k + 3)
    for (let x = 0; x < w; x += s)
      p[o + x] = p[o + x]! - ((9 * (p[a + x]! + p[b + x]!) - (p[c + x]! + p[d + x]!) + 16) >> 5)
  }
  // Prediction of the odd rows.
  for (let k = 1; k <= kmax; k += 2) {
    const o = row(k)
    const a = row(k - 1)
    if (k - 3 >= 0 && k + 3 <= kmax) {
      const b = row(k + 1)
      const c = row(k - 3)
      const d = row(k + 3)
      for (let x = 0; x < w; x += s)
        p[o + x] = p[o + x]! + ((9 * (p[a + x]! + p[b + x]!) - (p[c + x]! + p[d + x]!) + 8) >> 4)
    } else if (k + 1 <= kmax) {
      const b = row(k + 1)
      for (let x = 0; x < w; x += s) p[o + x] = p[o + x]! + ((p[a + x]! + p[b + x]! + 1) >> 1)
    } else for (let x = 0; x < w; x += s) p[o + x] = p[o + x]! + p[a + x]!
  }
}

/** One inverse lifting step on the row samples p[start + k * step], k = 0..kmax (section 10.6.4). */
function lift(p: Int32Array, start: number, step: number, kmax: number): void {
  if (kmax < 1) return
  if (line.length < kmax + 8) line = new Int32Array((kmax + 8) * 2)
  const c = line
  c.fill(0, 0, kmax + 8)
  for (let k = 0; k <= kmax; k++) c[k + 3] = p[start + k * step]!
  // Lifting of the even samples; missing neighbours count as 0, as the specification says.
  // As built (found by experiment against DjVuLibre's decoder): along a row of 4 to 7 samples
  // (kmax 3 to 6), the odd neighbours past the end up to c7 take the last odd sample's value;
  // columns, and longer or shorter rows, use 0.
  if (kmax >= 3 && kmax <= 6) {
    const last = c[(kmax % 2 ? kmax : kmax - 1) + 3]!
    for (let j = kmax + 1; j <= 7; j++) c[j + 3] = last
  }
  for (let k = 0; k <= kmax; k += 2) {
    const v = 9 * (c[k + 2]! + c[k + 4]!) - (c[k]! + c[k + 6]!)
    c[k + 3] = c[k + 3]! - ((v + 16) >> 5)
  }
  // Prediction of the odd samples.
  for (let k = 1; k <= kmax; k += 2) {
    let d: number
    if (k - 3 >= 0 && k + 3 <= kmax)
      d = (9 * (c[k + 2]! + c[k + 4]!) - (c[k]! + c[k + 6]!) + 8) >> 4
    else if (k + 1 <= kmax) d = (c[k + 2]! + c[k + 4]! + 1) >> 1
    else d = c[k + 2]!
    c[k + 3] = c[k + 3]! + d
  }
  for (let k = 0; k <= kmax; k++) p[start + k * step] = c[k + 3]!
}

function clampSigned(v: number): number {
  const r = (v + 32) >> 6
  return r < -128 ? -128 : r > 127 ? 127 : r
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v
}
