// SPDX-License-Identifier: Apache-2.0
// The signature masks (docs/spec/motion.md, 9.17): the arrival maps of the signature
// effects that need a mask (tile-flip, halftone-develop, dab-in, spray-in, contour-rise), with the same
// contract as the material engine (material.ts): a pure function of pattern, seed, mask
// size and parameters; a frame at progress p shows the pixels that have arrived. An
// optional module: an export carries it only when one of its pages plays one of them.
import { materialMask } from './material'

/** the patterns this module draws */
export const SIGNATURE_PATTERNS = [
  'tile-flip',
  'halftone-develop',
  'dab-in',
  'spray-in',
  'contour-rise',
] as const

/**
 * The arrival map of a signature pattern (row by row, `w` × `h`, each 0–1).
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body.
 */
export function signatureMask(
  pattern: string,
  seed: number,
  w: number,
  h: number,
  q: Record<string, string | number | boolean>,
): Float32Array {
  const out = new Float32Array(w * h).fill(1)
  const s = seed | 0
  const hash = (a: number, b: number, c: number) => {
    let t = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2246822519)) | 0
    t = Math.imul(t ^ (t >>> 13), 1274126177)
    return ((t ^ (t >>> 16)) >>> 0) / 4294967296
  }
  const noise = (x: number, y: number, k: number) => {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const fx = x - ix
    const fy = y - iy
    const kx = fx * fx * (3 - 2 * fx)
    const ky = fy * fy * (3 - 2 * fy)
    const a = hash(ix, iy, k)
    const b = hash(ix + 1, iy, k)
    const c = hash(ix, iy + 1, k)
    const d = hash(ix + 1, iy + 1, k)
    return a + (b - a) * kx + (c - a + (a - b + d - c) * kx) * ky
  }
  const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && v !== '' ? Number(v) : d)
  if (pattern === 'tile-flip') {
    // square tiles turning from edge-on to face-on: each opens from its vertical centre
    // line; `tiles` across the shorter side (docs/spec/motion.md, 9.22)
    const T = Math.max(2, Math.min(16, Math.round(n(q.tiles, 8))))
    const X = w < h ? T : Math.min(24, Math.round((T * w) / h))
    const Y = w < h ? Math.min(24, Math.round((T * h) / w)) : T
    const order = String(q.order)
    const F = 0.35
    const delays: number[] = []
    for (let j = 0; j < Y; j++)
      for (let i = 0; i < X; i++) {
        const cx = (X - 1) / 2
        const cy = (Y - 1) / 2
        const d =
          order === 'rows'
            ? (j * X + i) / (X * Y - 1)
            : order === 'random'
              ? hash(i, j, s)
              : order === 'spiral'
                ? Math.hypot(i - cx, j - cy) / Math.hypot(cx, cy) +
                  (Math.atan2(j - cy, i - cx) / Math.PI + 1) * 0.04
                : (i + j) / (X + Y - 2)
        delays.push(d + 0.06 * hash(i, j, s + 1))
      }
    const top = Math.max(...delays)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const fx = ((x + 0.5) / w) * X
        const fy = ((y + 0.5) / h) * Y
        const i = Math.min(X - 1, Math.floor(fx))
        const j = Math.min(Y - 1, Math.floor(fy))
        const d = delays[j * X + i]! / top
        out[y * w + x] = d * (1 - F) + F * Math.min(1, Math.abs(fx - i - 0.5) * 2)
      }
  } else if (pattern === 'halftone-develop') {
    // a halftone screen at `angle` whose dots grow from their centres until they merge
    const c = Math.max(2, n(q.cell, 4))
    const a = (n(q.angle, 45) * Math.PI) / 180
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const rx = (x * ca + y * sa) / c + 4096
        const ry = (-x * sa + y * ca) / c + 4096
        const d = Math.hypot(rx - Math.floor(rx) - 0.5, ry - Math.floor(ry) - 0.5)
        out[y * w + x] = Math.min(1, (d / Math.SQRT1_2) * 0.97 + 0.03 * hash(x, y, s))
      }
  } else if (pattern === 'dab-in') {
    // seeded dabs (or dots, or petals: teardrops at any angle) on a jittered grid, each at
    // its own moment
    const L = Math.max(2, (n(q.size, 2.5) / 100) * w)
    const dot = q.shape === 'dot'
    const petal = q.shape === 'petal'
    const g = L * (dot ? 0.55 : 0.5)
    const main = hash(1, 2, s) * Math.PI
    const cols = Math.ceil(w / g) + 1
    const rows = Math.ceil(h / g) + 1
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const t = 0.96 * hash(i, j, s + 3)
        const cx = (i + hash(i, j, s + 4) - 0.5) * g
        const cy = (j + hash(i, j, s + 5) - 0.5) * g
        const th = petal ? hash(i, j, s + 6) * 2 * Math.PI : main + (hash(i, j, s + 6) - 0.5) * 1.4
        const rl = dot ? L * 0.42 : L * 0.55
        const rw = dot ? rl : L * 0.24
        const co = Math.cos(th)
        const si = Math.sin(th)
        const R = Math.ceil(rl)
        for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(h - 1, cy + R); y++)
          for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(w - 1, cx + R); x++) {
            const dx = x - cx
            const dy = y - cy
            const u = (dx * co + dy * si) / rl
            // a petal narrows to a point at its base (u = −1)
            const v =
              (-dx * si + dy * co) / (petal ? rw * (0.15 + 0.85 * Math.sqrt((1 + u) / 2 || 0)) : rw)
            if (u * u + v * v <= 1 && t < out[y * w + x]!) out[y * w + x] = t
          }
      }
  } else if (pattern === 'spray-in') {
    // a spray cone in three serpentine bands from `from`, speckled; a stencil fills at once
    const from = String(q.from)
    const stencil = q.stencil === true || q.stencil === 'true'
    let top = 0
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const u = x / Math.max(1, w - 1)
        const v = y / Math.max(1, h - 1)
        const vertical = from === 'top' || from === 'bottom'
        const along = vertical ? (from === 'bottom' ? 1 - v : v) : from === 'right' ? 1 - u : u
        const across = vertical ? u : v
        const speck = 0.55 * hash(x, y, s) + 0.45 * noise(x / 3, y / 3, s + 1)
        let A: number
        if (stencil) A = 0.2 * along + 0.8 * speck
        else {
          const B = 3
          const b = Math.min(B - 1, Math.floor(across * B))
          const a = b % 2 ? 1 - along : along
          const off = Math.abs(across * B - b - 0.5)
          A = (0.72 * (b + a)) / B + 0.18 * speck + 0.2 * off
        }
        out[y * w + x] = A
        if (A > top) top = A
      }
    for (let i = 0; i < out.length; i++) out[i] = out[i]! / (top || 1)
  } else if (pattern === 'contour-rise') {
    // a seeded relief in eight levels, the lowest first, each drawn round its middle
    const k = 4 / Math.max(w, h)
    let lo = 1
    let hi = 0
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = 0.7 * noise(x * k, y * k, s) + 0.3 * noise(x * k * 2, y * k * 2, s + 1)
        out[y * w + x] = v
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = ((out[y * w + x]! - lo) / (hi - lo || 1)) * 7.999
        const turn = Math.atan2(y - h / 2, x - w / 2) / (2 * Math.PI) + 0.5
        out[y * w + x] = (Math.max(0, Math.floor(v)) + 0.95 * turn) / 8
      }
  }
  return out
}

/** the module's source, embedded in exported HTML whose pages play a signature mask */
export const SIGNATURE_MASK_SOURCE = signatureMask.toString()

const SIGNATURE = new Set<string>(SIGNATURE_PATTERNS)

/** any mask: a signature pattern here, else the material engine's (the live players, video) */
export const anyMask: typeof materialMask = (pattern, seed, w, h, q) =>
  SIGNATURE.has(pattern)
    ? signatureMask(pattern, seed, w, h, q)
    : materialMask(pattern, seed, w, h, q)

/**
 * The mask engine an export's pieces get (pieces.ts): the material engine, the signature
 * masks, or both behind one function, as its pages use them; `null` when none plays.
 */
export function maskSource(patterns: readonly string[], material: string): string {
  const sig = patterns.some((p) => SIGNATURE.has(p))
  const mat = patterns.some((p) => !SIGNATURE.has(p))
  if (sig && mat)
    return `(function (m, g) { return function (p, s, w, h, q) { return (${JSON.stringify([...SIGNATURE])}.indexOf(p) < 0 ? m : g)(p, s, w, h, q); }; })(${material}, ${SIGNATURE_MASK_SOURCE})`
  if (sig) return SIGNATURE_MASK_SOURCE
  if (mat) return material
  return 'null'
}
