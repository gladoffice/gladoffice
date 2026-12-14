// SPDX-License-Identifier: Apache-2.0
// The brush's tip masks and paper grains, drawn from seeds (docs/spec/image-editor.md, Brush
// engine › Tip masks, Paper grain): our own pictures, no third-party source. The files in
// ./media/ are these maps (scripts/brush-media.ts writes them under Node; another engine's
// Math.sin may differ in the last bit and move a byte), and the command line, which has no
// WebP decoder, draws them here instead of reading the files (`drawnBrushMedia`).
// A tip mask's x is the tip's long axis, y its short one; the bristle masks keep a hair's
// value the same down y, so a tip turned across the stroke leaves streaks along it.
import type { GrayMap } from './grain'
import { isTipId, readyMedia, type PaperId, type TipId } from './ids'

/** uniform in [0, 1) for integer lattice coordinates and a seed */
function hash(x: number, y: number, seed: number): number {
  let h =
    (Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed + 1, 0x9e3779b1)) >>> 0
  h ^= h >>> 15
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

function stream(seed: number): () => number {
  let i = 0
  return () => hash(i++, 7, seed)
}

const smooth = (t: number) => t * t * (3 - 2 * t)
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const wrap = (n: number, m: number) => ((n % m) + m) % m

/** value noise with `period` cells across [0, 1), periodic, at (u, v) in [0, 1) */
function noise(u: number, v: number, period: number, seed: number): number {
  const x = u * period
  const y = v * period
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = smooth(x - x0)
  const fy = smooth(y - y0)
  const at = (i: number, j: number) => hash(wrap(i, period), wrap(j, period), seed)
  const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx
  const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx
  return top + (bottom - top) * fy
}

/** `octaves` of noise from `period` up, each twice as fine and half as strong; 0–1 */
function fbm(u: number, v: number, period: number, octaves: number, seed: number): number {
  let sum = 0
  let weight = 0
  for (let o = 0, a = 1; o < octaves; o++, a /= 2) {
    sum += a * noise(u, v, period << o, seed + o)
    weight += a
  }
  return sum / weight
}

function map(n: number, value: (u: number, v: number, x: number, y: number) => number): GrayMap {
  const data = new Uint8Array(n * n)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      data[y * n + x] = Math.round(
        255 * clamp01(value(((x + 0.5) / n) * 2 - 1, ((y + 0.5) / n) * 2 - 1, x, y)),
      )
  return { width: n, height: n, data }
}

/** a soft edge: 1 inside `d` < 1 − `soft`, 0 from 1 on */
const edge = (d: number, soft: number) => clamp01((1 - d) / soft)

/**
 * The hairs' strengths along the long axis, `n` samples over −1…1: `count` hairs of random
 * strength (a share `weak` of them weak), in `clumps` groups with gaps between when given.
 */
function hairs(n: number, seed: number, count: number, weak: number, clumps = 0): Float32Array {
  const r = stream(seed)
  const out = new Float32Array(n)
  // clump borders as shares of the width, with the gaps between them
  const groups: [number, number][] = []
  if (clumps) {
    let at = 0.02
    const widths = Array.from({ length: clumps }, () => 0.5 + r())
    const total = widths.reduce((a, b) => a + b, 0)
    for (const w of widths) {
      const share = (w / total) * 0.62
      groups.push([at, at + share])
      at += share + 0.36 / clumps
    }
  }
  for (let k = 0; k < count; k++) {
    let c = r()
    if (clumps) {
      const [a, b] = groups[Math.floor(r() * clumps)]!
      c = a + (b - a) * c
    }
    // the weak hairs spread over a range, so a drying brush loses them one by one
    const strength = r() < weak ? 0.25 + 0.5 * r() : 0.95 + 0.05 * r()
    const sigma = (1 + 1.2 * r()) / n
    for (let i = 0; i < n; i++) {
      const d = ((i + 0.5) / n - c) / sigma
      if (Math.abs(d) < 4) out[i] = Math.max(out[i]!, strength * Math.exp(-0.5 * d * d))
    }
  }
  return out
}

function bristleRound(): GrayMap {
  const n = 128
  const h = hairs(n, 11, 90, 0.25)
  return map(n, (u, v, x) => {
    // the bundle's density thins unevenly towards one side
    const density = 0.8 + 0.2 * noise((u + 1) / 2, 0.5, 6, 12)
    return edge(Math.hypot(u, v) / 0.94, 0.12) * h[x]! * density
  })
}

function bristleSplit(): GrayMap {
  const n = 128
  const h = hairs(n, 21, 120, 0.5, 6)
  // between the clumps a wet brush still paints (the ink bridges the hairs); a dry one does not
  return map(n, (u, v, x) => {
    const bridge = 0.15 + 0.15 * noise((u + 1) / 2, 0.5, 16, 22)
    const d = Math.pow(Math.pow(Math.abs(u) / 0.96, 4) + Math.pow(Math.abs(v) / 0.72, 4), 1 / 4)
    return edge(d, 0.2) * Math.max(bridge, h[x]!)
  })
}

function bristleFlat(): GrayMap {
  const n = 128
  const h = hairs(n, 31, 140, 0.12)
  return map(n, (u, v, x) => {
    const d = Math.pow(Math.pow(Math.abs(u) / 0.92, 6) + Math.pow(Math.abs(v) / 0.34, 6), 1 / 6)
    return edge(d, 0.15) * (0.25 + 0.75 * h[x]!)
  })
}

function knife(): GrayMap {
  const n = 128
  const r = stream(41)
  const scratches = Array.from({ length: 6 }, () => [r() * 2 - 1, 0.3 + 0.4 * r()] as const)
  return map(n, (u, v) => {
    // a wedge: thick at u = 1, thin at u = −1, its back straight and its front a curve
    const half = 0.04 + 0.2 * ((u + 1) / 2)
    const inside = edge(Math.max(Math.abs(u) / 0.95, Math.abs(v + 0.1) / half), 0.04)
    let value = 0.85 + 0.15 * noise((u + 1) / 2, 0.5, 24, 42)
    for (const [at, depth] of scratches) value -= depth * Math.exp(-((u - at) ** 2) / 0.0002)
    return inside * value
  })
}

function rough(
  seed: number,
  w: number,
  h: number,
  soft: number,
  speckle: number,
  clumps: number,
): GrayMap {
  const n = 128
  return map(n, (u, v) => {
    const s = (u + 1) / 2
    const t = (v + 1) / 2
    const ragged = 0.18 * (fbm(s, t, 4, 3, seed) - 0.5)
    const inside = edge(Math.max(Math.abs(u) / w, Math.abs(v) / h) + ragged, soft)
    const grit = 0.3 + 0.7 * clamp01((fbm(s, t, 64, 2, seed + 5) - speckle) / 0.25 + 0.5)
    const clump = 1 - clumps + clumps * fbm(s, t, 8, 2, seed + 9)
    return inside * grit * clump
  })
}

function pencil(): GrayMap {
  const n = 64
  return map(
    n,
    (u, v) =>
      edge(Math.hypot(u, v) / 0.9, 0.12) *
      (0.45 + 0.55 * clamp01((noise((u + 1) / 2, (v + 1) / 2, 64, 71) - 0.3) / 0.2 + 0.5)),
  )
}

function splash(seed: number): GrayMap {
  const n = 256
  const r = stream(seed)
  const balls: [number, number, number][] = []
  for (let k = 0, m = 5 + Math.floor(r() * 4); k < m; k++)
    balls.push([(r() - 0.5) * 0.6, (r() - 0.5) * 0.6, 0.12 + 0.2 * r()])
  for (let k = 0, m = 12 + Math.floor(r() * 14); k < m; k++) {
    const a = 2 * Math.PI * r()
    const d = 0.45 + 0.45 * r()
    balls.push([d * Math.cos(a), d * Math.sin(a), 0.012 + 0.04 * r()])
  }
  return map(n, (u, v) => {
    let field = 0
    for (const [bx, by, br] of balls) field += (br * br) / ((u - bx) ** 2 + (v - by) ** 2 + 1e-6)
    const wobble = 0.25 * (fbm((u + 1) / 2, (v + 1) / 2, 8, 3, seed + 3) - 0.5)
    const inside = clamp01((field + wobble - 0.9) / 0.15)
    return inside * (0.92 + 0.08 * noise((u + 1) / 2, (v + 1) / 2, 6, seed + 7))
  })
}

function wash(): GrayMap {
  const n = 128
  return map(n, (u, v) => {
    const a = (Math.atan2(v, u) / (2 * Math.PI) + 1) % 1
    const radius = 0.78 + 0.16 * (fbm(a, 0.5, 6, 3, 81) - 0.5)
    const d = Math.hypot(u, v) / radius
    const body = 0.65 + 0.35 * fbm((u + 1) / 2, (v + 1) / 2, 4, 3, 82)
    return clamp01((1 - d) / 0.45) * body
  })
}

/** a tip's variants: one map, or the splashes' three */
export function drawTip(id: TipId): GrayMap[] {
  switch (id) {
    case 'bristle-round':
      return [bristleRound()]
    case 'bristle-split':
      return [bristleSplit()]
    case 'bristle-flat':
      return [bristleFlat()]
    case 'knife':
      return [knife()]
    case 'chalk':
      return [rough(51, 0.75, 0.5, 0.06, 0.32, 0.2)]
    case 'charcoal':
      return [rough(61, 0.9, 0.4, 0.15, 0.4, 0.45)]
    case 'pencil':
      return [pencil()]
    case 'splash':
      return [splash(91), splash(92), splash(93)]
    case 'wash':
      return [wash()]
  }
}

const GRAIN = 256

/**
 * `count` fibres laid into the `n` × `n` map `height` (wrapping): each a gently wandering line
 * whose width swells and thins along it, raising the paper (a few lie lower and show as faint
 * dark hairs).
 */
function fibres(
  height: Float32Array,
  n: number,
  seed: number,
  count: number,
  [wMin, wMax]: [number, number],
  [lenMin, lenMax]: [number, number],
  [liftMin, liftMax]: [number, number],
): void {
  const r = stream(seed)
  for (let k = 0; k < count; k++) {
    let x = r() * n
    let y = r() * n
    let a = 2 * Math.PI * r()
    let turn = 0
    const width = wMin + (wMax - wMin) * r()
    const lift = (r() < 0.85 ? 1 : -0.6) * (liftMin + (liftMax - liftMin) * r())
    const len = lenMin + (lenMax - lenMin) * r()
    const phase = 2 * Math.PI * r()
    const swell = 6 + 20 * r()
    for (let s = 0; s < len; s += 0.4) {
      x += 0.4 * Math.cos(a)
      y += 0.4 * Math.sin(a)
      // a slow random wander, so a long fibre bends a little and never curls
      turn = 0.97 * turn + (r() - 0.5) * 0.004
      a += turn
      // thin at both ends, swelling and thinning along the way
      const ends = Math.min(1, s / 6, (len - s) / 6)
      const half = width * (0.65 + 0.35 * Math.sin(phase + s / swell)) * ends
      if (half <= 0.05) continue
      const reach = Math.ceil(half * 2.5 + 1)
      for (let j = -reach; j <= reach; j++)
        for (let i = -reach; i <= reach; i++) {
          const px = Math.floor(x) + i
          const py = Math.floor(y) + j
          const d = Math.hypot(px + 0.5 - x, py + 0.5 - y) / half
          if (d > 2.5) continue
          const at = wrap(py, n) * n + wrap(px, n)
          // a little each step, so the tone builds along the fibre and not in beads
          height[at] = height[at]! + lift * 0.18 * Math.exp(-d * d)
        }
    }
  }
}

/**
 * Xuan paper: an uneven pulp with flocs (clumps of fibre) and fibres from fine to coarse lying
 * every way; 512 px, twice the other papers, so its long fibres do not repeat at a glance.
 */
function xuan(): GrayMap {
  const n = 2 * GRAIN
  const height = new Float32Array(n * n)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const s = x / n
      const t = y / n
      const floc = clamp01((fbm(s, t, 12, 3, 104) - 0.55) / 0.15)
      height[y * n + x] =
        0.55 +
        0.22 * (fbm(s, t, 6, 4, 101) - 0.5) +
        0.12 * floc +
        0.08 * (noise(s, t, 256, 102) - 0.5)
    }
  fibres(height, n, 103, 4500, [0.2, 0.4], [12, 45], [0.06, 0.12])
  fibres(height, n, 105, 500, [0.4, 0.8], [40, 140], [0.08, 0.15])
  fibres(height, n, 106, 70, [0.8, 1.5], [120, 300], [0.1, 0.18])
  return { width: n, height: n, data: Uint8Array.from(height, (h) => Math.round(255 * clamp01(h))) }
}

/** cold-press watercolour paper: rounded bumps (the distance to the nearest of scattered points) */
function coldPress(): GrayMap {
  const cells = 20
  const point = (i: number, j: number): [number, number] => [
    (i + hash(wrap(i, cells), wrap(j, cells), 111)) / cells,
    (j + hash(wrap(i, cells), wrap(j, cells), 112)) / cells,
  ]
  return map(GRAIN, (_u, _v, x, y) => {
    const s = (x + 0.5) / GRAIN
    const t = (y + 0.5) / GRAIN
    const ci = Math.floor(s * cells)
    const cj = Math.floor(t * cells)
    let best = Infinity
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const [px, py] = point(i, j)
        best = Math.min(best, Math.hypot(px - s, py - t) * cells)
      }
    const bump = Math.sqrt(1 - Math.min(1, best) ** 2)
    return 0.3 + 0.4 * bump + 0.45 * (fbm(s, t, 8, 4, 113) - 0.5)
  })
}

/** Ingres pastel paper: fine laid lines, faint chain lines, and tooth */
function pastel(): GrayMap {
  return map(GRAIN, (_u, _v, x, y) => {
    const laid = 0.5 + 0.5 * Math.sin((2 * Math.PI * y) / 4)
    const chain = Math.exp(-((wrap(x, 32) - 16) ** 2) / 2)
    const tooth = fbm(x / GRAIN, y / GRAIN, 32, 3, 121)
    return 0.15 + 0.3 * laid + 0.1 * chain + 0.55 * (tooth - 0.2)
  })
}

/** canvas: a plain weave, threads 8 px wide, over and under in turn, each a little uneven */
function canvas(): GrayMap {
  const t = 8
  return map(GRAIN, (_u, _v, x, y) => {
    const i = Math.floor(x / t)
    const j = Math.floor(y / t)
    const across = Math.sin((Math.PI * (wrap(y, t) + 0.5)) / t)
    const down = Math.sin((Math.PI * (wrap(x, t) + 0.5)) / t)
    const weftOnTop = (i + j) % 2 === 0
    const thread = weftOnTop
      ? across * (0.85 + 0.15 * hash(j, 0, 131))
      : down * (0.85 + 0.15 * hash(i, 0, 132))
    return 0.1 + 0.8 * thread + 0.12 * (noise(x / GRAIN, y / GRAIN, 64, 133) - 0.5)
  })
}

export function drawPaper(id: PaperId): GrayMap {
  switch (id) {
    case 'xuan':
      return xuan()
    case 'watercolour':
      return coldPress()
    case 'pastel':
      return pastel()
    case 'canvas':
      return canvas()
    case 'smooth':
      return map(
        GRAIN,
        (_u, _v, x, y) => 0.88 + 0.12 * (fbm(x / GRAIN, y / GRAIN, 64, 2, 141) - 0.5),
      )
  }
}

/** a tip's or paper's maps drawn here, kept as loaded (the command line's `ApplyEnv.brushMedia`) */
export async function drawnBrushMedia(id: TipId | PaperId): Promise<GrayMap[]> {
  const maps = readyMedia.get(id) ?? (isTipId(id) ? drawTip(id) : [drawPaper(id)])
  readyMedia.set(id, maps)
  return [...maps]
}
