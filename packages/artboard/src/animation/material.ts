// SPDX-License-Identifier: Apache-2.0
// The material reveal engine (docs/spec/motion.md, 2.6 and 9.9): one generator of arrival
// maps for an element, from its seed and the mask's size. Each pattern imitates how a
// medium puts colour on a surface; a frame at progress p shows the pixels that have
// arrived (maskAlpha), so every pattern is fully covered exactly at p = 1.
import { fnSource } from './source'

/** the patterns the engine draws */
export const MATERIAL_PATTERNS = [
  'ink-roll',
  'brush-reveal',
  'hatch-in',
  'scribble-in',
  'ink-bleed',
] as const

/** the soft edge of the threshold, as a share of the run */
const MASK_SOFT = 0.08

/** a mask pixel's opacity at progress `p` (0–1) given its arrival time */
export const maskAlpha = (arrival: number, p: number) =>
  Math.min(1, Math.max(0, (p * (1 + MASK_SOFT) - arrival) / MASK_SOFT))

/**
 * The arrival map of a pattern (row by row, `w` × `h`, each 0–1): when each pixel of the
 * mask is covered. A pure function of its arguments.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body.
 */
export function materialMask(
  pattern: string,
  seed: number,
  w: number,
  h: number,
  q: Record<string, string | number | boolean>,
): Float32Array {
  const out = new Float32Array(w * h)
  const hash = (a: number, b: number, c: number) => {
    let t = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2246822519)) | 0
    t = Math.imul(t ^ (t >>> 13), 1274126177)
    return ((t ^ (t >>> 16)) >>> 0) / 4294967296
  }
  /** smooth value noise in [0, 1] */
  const noise = (x: number, y: number, s: number) => {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const fx = x - ix
    const fy = y - iy
    const kx = fx * fx * (3 - 2 * fx)
    const ky = fy * fy * (3 - 2 * fy)
    const a = hash(ix, iy, s)
    const b = hash(ix + 1, iy, s)
    const c = hash(ix, iy + 1, s)
    const d = hash(ix + 1, iy + 1, s)
    return a + (b - a) * kx + (c - a + (a - b + d - c) * kx) * ky
  }
  const clamp = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n)
  const wide = w >= h
  // a pixel's place along the element's long axis and across it, 0–1
  const along = (x: number, y: number) => (wide ? x / Math.max(1, w - 1) : y / Math.max(1, h - 1))
  const across = (x: number, y: number) => (wide ? y / Math.max(1, h - 1) : x / Math.max(1, w - 1))
  const L = wide ? w : h
  const C = wide ? h : w
  const s = seed | 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / Math.max(1, w - 1)
      const v = y / Math.max(1, h - 1)
      let A = 1
      if (pattern === 'ink-roll') {
        // a brayer from `from`: a ragged leading edge inks the speckle, a second pass fills it
        const from = q.from
        const d = from === 'right' ? 1 - u : from === 'top' ? v : from === 'bottom' ? 1 - v : u
        const c = from === 'top' || from === 'bottom' ? u : v
        const e = clamp(d + 0.05 * (noise(c * 14, 0, s) - 0.5) + 0.02 * (noise(c * 55, 3, s) - 0.5))
        const n = 0.6 * noise(x / 2.2, y / 2.2, s + 1) + 0.4 * noise(x / 8, y / 8, s + 2)
        A =
          Number(q.passes) <= 1
            ? 0.9 * e + 0.1 * n
            : n < 0.45
              ? 0.55 * e
              : 0.55 + 0.45 * clamp(0.6 * e + 0.4 * ((n - 0.45) / 0.55))
      } else if (pattern === 'brush-reveal') {
        // broad strokes along the long axis, one after another, dry at their tails
        const S = Math.max(1, Math.min(8, Math.round(Number(q.strokes) || 3)))
        const dry = q.edge === 'dry' ? 1 : q.edge === 'impasto' ? 0.15 : 0.35
        const a = along(x, y)
        const c = across(x, y)
        const D = S > 1 ? 0.55 : 0.92
        let best = -1
        let near = 9
        for (let k = 0; k < S; k++) {
          const centre =
            (k + 0.5) / S + (hash(k, 1, s) - 0.5) * (0.3 / S) + 0.05 * (noise(a * 3, k, s) - 0.5)
          const dist = Math.abs(c - centre) - (0.68 / S) * (0.9 + 0.2 * hash(k, 2, s))
          if (dist < 0) {
            best = k
            break
          }
          if (dist < near) [near, best] = [dist, k]
        }
        const k = best
        const ak = k % 2 ? 1 - a : a
        const t0 = S > 1 ? (k * (1 - D)) / (S - 1) : 0
        const bristle = noise(c * C * 0.35 + k * 17, 0.5, s + 3)
        const tail = Math.max(0, ak - 0.55) / 0.45
        A = clamp(t0 + D * (0.8 * ak + 0.1 * bristle + 0.1 * dry * tail * bristle))
      } else if (pattern === 'hatch-in') {
        // hatching at `angle`, then cross-hatching, then the full tone
        const line = Math.max(1, Number(q.line) || 2)
        const gap = line * 2.2
        const layers = Number(q.layers) || 2
        const ang = ((Number(q.angle) || 45) * Math.PI) / 180
        const pass = (th: number, k: number) => {
          const t = x * Math.cos(th) + y * Math.sin(th) + 4096
          const i = Math.floor(t / gap)
          if (t - i * gap >= line) return 9
          const along2 = (-x * Math.sin(th) + y * Math.cos(th)) / (w + h) + 0.5
          return 0.75 * hash(i, k, s) + 0.25 * clamp(along2)
        }
        const tone = noise(x / 3, y / 3, s + 4)
        A = layers > 1 ? 0.75 + 0.25 * tone : 0.5 + 0.5 * tone
        A = Math.min(A, 0.5 * pass(ang, 1))
        if (layers > 1) A = Math.min(A, 0.5 + 0.25 * pass(-ang, 2))
      } else if (pattern === 'scribble-in') {
        // a thick zigzag sweeps along the long axis, a little outside the lines
        const Z = Math.max(6, Math.round((Number(q.density) || 1.2) * 14 * (L / C)))
        const px = along(x, y) * L
        const py = across(x, y) * C
        const step = (1.1 * L) / Z
        const r = 0.6 * step
        const pen = (j: number) => [-0.05 * L + j * step, j % 2 ? C : 0]
        const j0 = Math.floor((px + 0.05 * L) / step)
        let t = 2
        for (let j = Math.max(0, j0 - 3); j < Math.min(Z, j0 + 3); j++) {
          const [ax, ay] = pen(j)
          const [bx, by] = pen(j + 1)
          const dx = bx! - ax!
          const dy = by! - ay!
          const k = clamp(((px - ax!) * dx + (py - ay!) * dy) / (dx * dx + dy * dy))
          const dist = Math.hypot(px - ax! - k * dx, py - ay! - k * dy)
          if (dist <= r && (j + k) / Z < t) t = (j + k) / Z
        }
        // the zigzag first, then the gaps fill in waxy patches behind it
        const fill = Math.max(0, along(x, y) * 1.05 - 0.05)
        A = t <= 1 ? clamp(0.7 * t) : clamp(0.7 * fill + 0.12 + 0.18 * noise(x / 3, y / 3, s + 5))
      } else if (pattern === 'ink-bleed') {
        // ink spreading from one to three points through the fibres of wet paper
        const n = Math.max(1, Math.min(3, Number(q.origins) || 1 + Math.floor(hash(0, 9, s) * 3)))
        const wx = (noise(x / 14, y / 14, s + 6) - 0.5) * 0.35 * Math.min(w, h)
        const wy = (noise(x / 14, y / 14, s + 7) - 0.5) * 0.35 * Math.min(w, h)
        let d = 9e9
        for (let i = 0; i < n; i++) {
          const ox = (0.2 + 0.6 * hash(i, 3, s)) * w
          const oy = (0.2 + 0.6 * hash(i, 4, s)) * h
          d = Math.min(d, Math.hypot(x + wx - ox, y + wy - oy))
        }
        A = d / Math.hypot(w, h) + 0.04 * noise(x / 2, y / 2, s + 8)
      }
      out[y * w + x] = A
    }
  if (pattern === 'ink-bleed') {
    // spread to the last pixel exactly at the end
    let max = 0
    for (let i = 0; i < out.length; i++) max = Math.max(max, out[i]!)
    for (let i = 0; i < out.length; i++) out[i] = out[i]! / (max || 1)
  }
  return out
}

/** the engine's source, embedded in exported HTML whose pages reveal by material */
export const MATERIAL_SOURCE = fnSource(materialMask)
