// SPDX-License-Identifier: Apache-2.0
// Content-aware fill (docs/spec/picture-editor.md, Tools): PatchMatch (Barnes,
// Shechtman, Finkelstein and Goldman, 2009) with Wexler-style voting, coarse to fine. Each
// pixel of the hole takes the weighted average of the patches from the rest of the picture
// that best match the patches around it, each shifted by the small difference of mean
// colour between the two; the last pass at full size copies each pixel's own match
// instead, so texture stays sharp. Runs in a worker (patch.worker.ts); tuned by
// bench/patch-quality.ts.

export interface Picture {
  width: number
  height: number
  data: Uint8ClampedArray
}

const R = 3 // 7 × 7 patches
/** how far a patch's mean colour may differ from its match's, per channel (0–255) */
const BIAS = 12
/** vote weight: exp(−(cost − best cost) / SIGMA), cost a mean squared RGB difference */
const SIGMA = 500

/** a deterministic random source, so a fill is the same every time */
function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

interface Level {
  w: number
  h: number
  /** RGB as floats */
  img: Float32Array
  hole: Uint8Array
}

function down(l: Level): Level {
  const w = Math.max(1, l.w >> 1)
  const h = Math.max(1, l.h >> 1)
  const img = new Float32Array(w * h * 3)
  const hole = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let n = 0
      const sum = [0, 0, 0]
      let any = 0
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++) {
          const sx = Math.min(l.w - 1, 2 * x + i)
          const sy = Math.min(l.h - 1, 2 * y + j)
          const q = sy * l.w + sx
          if (l.hole[q]) {
            any = 1
            continue
          }
          for (let c = 0; c < 3; c++) sum[c]! += l.img[q * 3 + c]!
          n++
        }
      hole[y * w + x] = any
      for (let c = 0; c < 3; c++) img[(y * w + x) * 3 + c] = n ? sum[c]! / n : 0
    }
  return { w, h, img, hole }
}

/** marks every pixel within R of a hole pixel */
function dilate(hole: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!hole[y * w + x]) continue
      for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++)
        out.fill(1, j * w + Math.max(0, x - r), j * w + Math.min(w - 1, x + r) + 1)
    }
  return out
}

/** fills the hole of the coarsest level from its edge inwards (onion peel) */
function peel(l: Level): void {
  const { w, h, img } = l
  const unknown = new Uint8Array(l.hole)
  let left = unknown.reduce((s, v) => s + v, 0)
  while (left > 0) {
    const fill: [number, number[]][] = []
    for (let q = 0; q < w * h; q++) {
      if (!unknown[q]) continue
      const x = q % w
      const sum = [0, 0, 0]
      let n = 0
      for (const n2 of [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, q - w, q + w]) {
        if (n2 < 0 || n2 >= w * h || unknown[n2]) continue
        for (let c = 0; c < 3; c++) sum[c]! += img[n2 * 3 + c]!
        n++
      }
      if (n) fill.push([q, sum.map((v) => v / n)])
    }
    if (!fill.length) break
    for (const [q, c] of fill) {
      img.set(c, q * 3)
      unknown[q] = 0
      left--
    }
  }
}

function solve(
  l: Level,
  nnf: Int32Array | null,
  iterations: number,
  random: () => number,
  sharp = false,
) {
  const { w, h, img, hole } = l
  // the patches that touch the hole: they are filled, and never a source
  const target = dilate(hole, w, h, R)
  const invalid = target
  const sources: number[] = []
  for (let y = R; y < h - R; y++)
    for (let x = R; x < w - R; x++) if (!invalid[y * w + x]) sources.push(y * w + x)
  if (!sources.length) return null
  const valid = (q: number) => {
    const x = q % w
    const y = (q / w) | 0
    return x >= R && y >= R && x < w - R && y < h - R && !invalid[q]
  }
  const map = new Int32Array(w * h).fill(-1)
  const cost = new Float64Array(w * h)
  // the mean colour of the patch round each pixel (pixels inside the picture)
  const mean = new Float32Array(w * h * 3)
  const means = () => {
    const sat = new Float64Array((w + 1) * (h + 1) * 3)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let c = 0; c < 3; c++)
          sat[((y + 1) * (w + 1) + x + 1) * 3 + c] =
            img[(y * w + x) * 3 + c]! +
            sat[(y * (w + 1) + x + 1) * 3 + c]! +
            sat[((y + 1) * (w + 1) + x) * 3 + c]! -
            sat[(y * (w + 1) + x) * 3 + c]!
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - R)
        const x1 = Math.min(w, x + R + 1)
        const y0 = Math.max(0, y - R)
        const y1 = Math.min(h, y + R + 1)
        const n = (x1 - x0) * (y1 - y0)
        for (let c = 0; c < 3; c++)
          mean[(y * w + x) * 3 + c] =
            (sat[(y1 * (w + 1) + x1) * 3 + c]! -
              sat[(y0 * (w + 1) + x1) * 3 + c]! -
              sat[(y1 * (w + 1) + x0) * 3 + c]! +
              sat[(y0 * (w + 1) + x0) * 3 + c]!) /
            n
      }
  }
  means()
  const bias = [0, 0, 0]
  const offset = (p: number, q: number) => {
    for (let c = 0; c < 3; c++)
      bias[c] = Math.max(-BIAS, Math.min(BIAS, mean[p * 3 + c]! - mean[q * 3 + c]!))
  }
  const distance = (p: number, q: number, best: number) => {
    const px = p % w
    const py = (p / w) | 0
    const qx = q % w
    const qy = (q / w) | 0
    offset(p, q)
    const [b0, b1, b2] = bias as [number, number, number]
    const nx = Math.min(w - 1, px + R) - Math.max(0, px - R) + 1
    const ny = Math.min(h - 1, py + R) - Math.max(0, py - R) + 1
    const limit = best * nx * ny
    let d = 0
    for (let j = -R; j <= R; j++) {
      const ty = py + j
      if (ty < 0 || ty >= h) continue
      for (let i = -R; i <= R; i++) {
        const tx = px + i
        if (tx < 0 || tx >= w) continue
        const a = (ty * w + tx) * 3
        const b = ((qy + j) * w + qx + i) * 3
        const d0 = img[a]! - img[b]! - b0
        const d1 = img[a + 1]! - img[b + 1]! - b1
        const d2 = img[a + 2]! - img[b + 2]! - b2
        d += d0 * d0 + d1 * d1 + d2 * d2
      }
      if (d > limit) return Infinity
    }
    return d / (nx * ny)
  }
  const targets: number[] = []
  for (let q = 0; q < w * h; q++) {
    if (!target[q]) continue
    targets.push(q)
    let s = nnf && nnf[q]! >= 0 && valid(nnf[q]!) ? nnf[q]! : -1
    if (s < 0) s = sources[Math.floor(random() * sources.length)]!
    map[q] = s
    cost[q] = distance(q, s, Infinity)
  }
  const tryMatch = (p: number, q: number) => {
    if (!valid(q) || q === map[p]) return
    const d = distance(p, q, cost[p]!)
    if (d < cost[p]!) {
      cost[p] = d
      map[p] = q
    }
  }
  // vote: each hole pixel averages what the matches around it say
  const vote = (last: boolean) => {
    const next = new Float32Array(img)
    for (let q = 0; q < w * h; q++) {
      if (!hole[q]) continue
      const x = q % w
      const y = (q / w) | 0
      const sum = [0, 0, 0]
      let weight = 0
      let d0 = Infinity
      for (let j = -R; j <= R; j++)
        for (let i = -R; i <= R; i++) {
          const px = x - i
          const py = y - j
          if (px < 0 || py < 0 || px >= w || py >= h) continue
          const p = py * w + px
          if (map[p]! >= 0 && cost[p]! < d0) d0 = cost[p]!
        }
      for (let j = -R; j <= R; j++)
        for (let i = -R; i <= R; i++) {
          const px = x - i
          const py = y - j
          if (px < 0 || py < 0 || px >= w || py >= h) continue
          const p = py * w + px
          const s = map[p]!
          if (s < 0) continue
          const src = s + j * w + i
          const wt = Math.exp(-(cost[p]! - d0) / SIGMA)
          offset(p, s)
          for (let c = 0; c < 3; c++) sum[c]! += (img[src * 3 + c]! + bias[c]!) * wt
          weight += wt
        }
      if (weight > 0) for (let c = 0; c < 3; c++) next[q * 3 + c] = sum[c]! / weight
      // the last pass copies the pixel its own patch matched, keeping the texture sharp
      if (last && map[q]! >= 0) {
        offset(q, map[q]!)
        for (let c = 0; c < 3; c++) next[q * 3 + c] = img[map[q]! * 3 + c]! + bias[c]!
      }
    }
    img.set(next)
    means()
    for (const p of targets) cost[p] = distance(p, map[p]!, Infinity)
  }
  // a level started from the coarser one's matches takes its first colours from them,
  // copied from this level's pixels, rather than the coarser level's blurred colours
  if (nnf) vote(false)
  for (let it = 0; it < iterations; it++) {
    const forward = it % 2 === 0
    const step = forward ? 1 : -1
    for (let k = 0; k < targets.length; k++) {
      const p = targets[forward ? k : targets.length - 1 - k]!
      const x = p % w
      // propagation: the neighbour's match, shifted
      const nx = x - step
      if (nx >= 0 && nx < w && map[p - step]! >= 0) tryMatch(p, map[p - step]! + step)
      const ny = p - step * w
      if (ny >= 0 && ny < w * h && map[ny]! >= 0) tryMatch(p, map[ny]! + step * w)
      // random search in shrinking windows
      const m = map[p]!
      const mx = m % w
      const my = (m / w) | 0
      for (let rad = Math.max(w, h); rad >= 1; rad >>= 1) {
        const rx = Math.round(mx + (random() * 2 - 1) * rad)
        const ry = Math.round(my + (random() * 2 - 1) * rad)
        if (rx < 0 || ry < 0 || rx >= w || ry >= h) continue
        tryMatch(p, ry * w + rx)
      }
    }
    vote(sharp && it === iterations - 1)
  }
  return map
}

/**
 * Fills the pixels of `picture` where `hole` is set from the rest of it, in place. Alpha
 * inside the hole becomes that of the surrounding pixels (opaque in a photo).
 */
export function inpaint(picture: Picture, hole: Uint8Array, seed = 1): void {
  const { width: w, height: h, data } = picture
  const random = rng(seed)
  const img = new Float32Array(w * h * 3)
  for (let q = 0; q < w * h; q++)
    for (let c = 0; c < 3; c++) img[q * 3 + c] = data[q * 4 + c]!
  const levels: Level[] = [{ w, h, img, hole: Uint8Array.from(hole, (v) => (v ? 1 : 0)) }]
  while (Math.min(levels.at(-1)!.w, levels.at(-1)!.h) > 4 * (2 * R + 1)) {
    const next = down(levels.at(-1)!)
    if (next.hole.every((v) => v)) break
    levels.push(next)
  }
  peel(levels.at(-1)!)
  let nnf: Int32Array | null = null
  for (let k = levels.length - 1; k >= 0; k--) {
    const l = levels[k]!
    if (k < levels.length - 1) {
      // start from the coarser fill and its matches, scaled up
      const c = levels[k + 1]!
      const up = new Int32Array(l.w * l.h).fill(-1)
      for (let y = 0; y < l.h; y++)
        for (let x = 0; x < l.w; x++) {
          const cq = Math.min(c.h - 1, y >> 1) * c.w + Math.min(c.w - 1, x >> 1)
          if (l.hole[y * l.w + x]) l.img.set(c.img.subarray(cq * 3, cq * 3 + 3), (y * l.w + x) * 3)
          const m = nnf ? nnf[cq]! : -1
          if (m >= 0) {
            const mx = Math.min(l.w - 1, (m % c.w) * 2 + (x & 1))
            const my = Math.min(l.h - 1, ((m / c.w) | 0) * 2 + (y & 1))
            up[y * l.w + x] = my * l.w + mx
          }
        }
      nnf = up
    }
    nnf = solve(l, nnf, k === 0 ? 3 : 5, random, k === 0) ?? nnf
  }
  // alpha: the mean of the known pixels around the hole
  let alpha = 0
  let n = 0
  const ring = dilate(hole, w, h, 1)
  for (let q = 0; q < w * h; q++)
    if (ring[q] && !hole[q]) {
      alpha += data[q * 4 + 3]!
      n++
    }
  const a = n ? alpha / n : 255
  for (let q = 0; q < w * h; q++) {
    if (!hole[q]) continue
    for (let c = 0; c < 3; c++) data[q * 4 + c] = img[q * 3 + c]!
    data[q * 4 + 3] = a
  }
}
