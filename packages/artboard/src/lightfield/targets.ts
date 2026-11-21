// SPDX-License-Identifier: Apache-2.0
/**
 * Sampled targets of a light field's dust (docs/spec/video.md, 14, Sampled targets): a
 * text or picture described in the document (`FieldTarget`), its samples (a jittered grid
 * over its mask, one point a speck, seeded, sorted left to right) and the converge that
 * brings each speck onto its own sample, staggered by the sample's x, turning as it comes.
 * Pure and DOM-free: the page draws the masks (`sample.ts`), the drawing reads the points.
 */
import { fnv1a, mulberry32 } from '../animation/random'
import type { FieldTarget } from '../types-lightfield'

const BIG = 100_000

/** the dust's numbers for targets and flow (params.ts LAYER_PARAMS takes them in) */
export const DUST_PARAMS = {
  converge: {
    range: [0, 1, 0],
    dust: 0,
    use: 'each speck brought from its place onto its sample of `to` (1 all there)',
  },
  spiral: {
    range: [-50, 50, 0],
    dust: 0,
    use: 'radians each speck turns about its target as it converges',
  },
  curl: {
    range: [0, 5000, 0, 'fixed'],
    dust: 0,
    use: 'a seeded curl-noise flow the specks ride, units a second (0 none)',
  },
  curlScale: { range: [20, 5000, 0, 'fixed'], dust: 560, use: 'the flow’s largest whirl, units' },
  octaves: { range: [1, 3, 0, 'int'], dust: 3, use: 'the flow’s levels of detail' },
  swirl: {
    range: [-5000, 5000, 0, 'fixed'],
    dust: 0,
    use: 'a whirl about the layer’s centre, units a second at `radius` (negative clockwise)',
  },
  wind: {
    range: [0, 8, 0],
    dust: 1,
    use: 'how fast the specks ride the flow, a multiple (keyed: they speed up and stop)',
  },
  front: {
    range: [-BIG, BIG, 0],
    dust: BIG,
    use: 'specks left of this x (units from the centre) are released into the flow; right of it they are not drawn yet',
  },
  scatter: {
    range: [0, BIG, 0],
    dust: 0,
    use: 'units each speck wanders off its flow path, growing as it flows (a cloud, not a ribbon)',
  },
  trail: {
    range: [0, 0.5, 0],
    dust: 0,
    use: 'seconds of each speck’s path drawn behind it (its speed makes the length)',
  },
} as const

/** a data URL of a picture or SVG (no other address is ever read) */
const PICTURE = /^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/
const FONT = /^[\w .'-]{1,80}$/
const MAX_PICTURE = 8_000_000

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** a target from a file or an op, made safe; null without a text or a picture */
export function sanitizeTarget(raw: unknown): FieldTarget | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const out: FieldTarget = {}
  if (typeof r.text === 'string' && r.text.trim()) out.text = r.text.slice(0, 200)
  if (typeof r.font === 'string' && FONT.test(r.font)) out.font = r.font
  if (isNum(r.weight)) out.weight = Math.round(clamp(r.weight, 100, 900) / 100) * 100
  if (isNum(r.size)) out.size = clamp(r.size, 4, 2000)
  if (isNum(r.tracking)) out.tracking = clamp(r.tracking, -200, 1000)
  if (typeof r.picture === 'string' && r.picture.length <= MAX_PICTURE && PICTURE.test(r.picture))
    out.picture = r.picture
  if (isNum(r.width)) out.width = clamp(r.width, 1, BIG)
  if (isNum(r.height)) out.height = clamp(r.height, 1, BIG)
  if (isNum(r.x)) out.x = clamp(r.x, -BIG, BIG)
  if (isNum(r.y)) out.y = clamp(r.y, -BIG, BIG)
  return out.text || out.picture ? out : null
}

/** a target's samples by key (`sampleKey`): x, y in units from the layer's centre, sorted by x */
export type FieldSamples = Record<string, Float32Array>

/** the key of `n` samples of `target` (the same description and count: the same points) */
export function sampleKey(target: FieldTarget, n: number): string {
  // remembered by the target object: a picture's data URL is hashed once, not every frame
  let hash = hashes.get(target)
  if (!hash) {
    const json = JSON.stringify(target)
    hash = `${fnv1a(json).toString(36)}.${json.length.toString(36)}`
    hashes.set(target, hash)
  }
  return `${n}.${hash}`
}
const hashes = new WeakMap<FieldTarget, string>()

/**
 * `n` points of a mask on a jittered grid (cell √(area / n), one seeded point a cell kept
 * by the mask's alpha there), made exactly `n` (seeded picks, or repeats nudged within a
 * cell), sorted by x: x, y pairs in the mask's pixels. Null for an empty mask.
 */
export function jitteredSamples(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  n: number,
  seed: number,
): Float32Array | null {
  let area = 0
  for (let i = 3; i < rgba.length; i += 4) area += rgba[i]!
  area /= 255
  if (area < 0.5 || n < 1) return null
  const rnd = mulberry32(seed)
  const c = Math.sqrt(area / n)
  const kept: number[] = []
  for (let gy = 0; gy * c < h; gy++)
    for (let gx = 0; gx * c < w; gx++) {
      const x = (gx + rnd()) * c
      const y = (gy + rnd()) * c
      const a = x < w && y < h ? rgba[((y | 0) * w + (x | 0)) * 4 + 3]! : 0
      if (rnd() * 255 < a) kept.push(x, y)
    }
  if (!kept.length) return null
  const m = kept.length / 2
  const pts: [number, number][] = []
  if (m >= n) {
    // a seeded choice of n
    const idx = Array.from({ length: m }, (_, i) => i)
    for (let i = 0; i < n; i++) {
      const j = i + Math.floor(rnd() * (m - i))
      ;[idx[i], idx[j]] = [idx[j]!, idx[i]!]
      pts.push([kept[idx[i]! * 2]!, kept[idx[i]! * 2 + 1]!])
    }
  } else {
    for (let i = 0; i < m; i++) pts.push([kept[i * 2]!, kept[i * 2 + 1]!])
    while (pts.length < n) {
      const k = Math.floor(rnd() * m)
      pts.push([kept[k * 2]! + (rnd() - 0.5) * c, kept[k * 2 + 1]! + (rnd() - 0.5) * c])
    }
  }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const out = new Float32Array(n * 2)
  pts.forEach(([x, y], i) => {
    out[i * 2] = x
    out[i * 2 + 1] = y
  })
  return out
}

/**
 * Each speck's target (its rank by its own x, so the left specks go to the left samples):
 * `order[k]` is the speck that takes sample k. `xs` are the specks' x, `n` of them.
 */
export function rankByX(xs: ArrayLike<number>, n: number): Int32Array {
  const order = Int32Array.from({ length: n }, (_, i) => i)
  order.sort((a, b) => xs[a]! - xs[b]! || a - b)
  return order
}

/** a speck's converge progress (0–1) for the layer's `converge` and `stagger`, its target `v` (0 left, 1 right) and its `h` */
export function speckConverge(converge: number, stagger: number, v: number, h: number): number {
  const st = Math.min(0.999, stagger)
  const vv = clamp(v + (h - 0.5) * 0.06, 0, 1)
  const w = clamp((converge - st * vv) / (1 - st), 0, 1)
  return w * w * (3 - 2 * w)
}

/**
 * A point `e` (eased progress) of the way from `p` to target `t` on a closing spiral: the
 * offset shrinks to nothing as it turns `turn` radians about z. Writes into `p` at `o`.
 */
export function convergePoint(
  p: Float32Array,
  o: number,
  tx: number,
  ty: number,
  tz: number,
  e: number,
  turn: number,
): void {
  if (e <= 0) return
  const k = 1 - e
  const dx = p[o]! - tx
  const dy = p[o + 1]! - ty
  const a = turn * e
  const c = Math.cos(a)
  const s = Math.sin(a)
  p[o] = tx + (dx * c - dy * s) * k
  p[o + 1] = ty + (dx * s + dy * c) * k
  p[o + 2] = tz + (p[o + 2]! - tz) * k
}
