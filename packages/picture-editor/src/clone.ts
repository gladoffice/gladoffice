// SPDX-License-Identifier: Apache-2.0
// The patch tool's blend (docs/spec/picture-editor.md, Tools › Patch): the selection takes
// the texture of the area (dx, dy) away, and the difference between the two along the
// selection's edge is spread over the inside as a membrane (a harmonic function, i.e. a
// Poisson-style seamless clone), so colour and light match the surroundings. The healing
// brush (Retouch tools) blends its stroke the same way.
import type { Pixels } from './pixels'
import { bounds } from './selection'

/**
 * Solves Laplace's equation for the `unknown` cells of `u` (three channels a cell), the
 * other cells holding the boundary values; cells off the grid are left out (no flow).
 * Coarse to fine: each level starts from the solution of the level half its size.
 */
function harmonic(
  u: Float32Array,
  unknown: Uint8Array,
  w: number,
  h: number,
  sweeps = 12,
  swept?: (cells: number) => void,
): void {
  if (w * h > 256) {
    const cw = (w + 1) >> 1
    const ch = (h + 1) >> 1
    const cu = new Float32Array(cw * ch * 3)
    const known = new Uint8Array(cw * ch)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const q = y * w + x
        if (unknown[q]) continue
        const c = (y >> 1) * cw + (x >> 1)
        known[c]!++
        for (let k = 0; k < 3; k++) cu[c * 3 + k]! += u[q * 3 + k]!
      }
    const cun = new Uint8Array(cw * ch)
    for (let c = 0; c < cw * ch; c++) {
      if (!known[c]) cun[c] = 1
      else for (let k = 0; k < 3; k++) cu[c * 3 + k]! /= known[c]!
    }
    harmonic(cu, cun, cw, ch, sweeps, swept)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const q = y * w + x
        if (!unknown[q]) continue
        const c = (y >> 1) * cw + (x >> 1)
        for (let k = 0; k < 3; k++) u[q * 3 + k] = cu[c * 3 + k]!
      }
  } else sweeps = 4 * (w + h)
  // successive over-relaxation
  for (let it = 0; it < sweeps; it++) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const q = y * w + x
        if (!unknown[q]) continue
        const n = +(x > 0) + +(x < w - 1) + +(y > 0) + +(y < h - 1)
        if (!n) continue
        for (let k = 0; k < 3; k++) {
          let sum = 0
          if (x > 0) sum += u[(q - 1) * 3 + k]!
          if (x < w - 1) sum += u[(q + 1) * 3 + k]!
          if (y > 0) sum += u[(q - w) * 3 + k]!
          if (y < h - 1) sum += u[(q + w) * 3 + k]!
          u[q * 3 + k]! += 1.6 * (sum / n - u[q * 3 + k]!)
        }
      }
    swept?.(w * h)
  }
}

/** the cells `harmonic` visits in all: its sweeps over each level's grid */
function harmonicWork(w: number, h: number, sweeps = 12): number {
  return w * h > 256 ? harmonicWork((w + 1) >> 1, (h + 1) >> 1, sweeps) + sweeps * w * h : 4 * (w + h) * w * h
}

/**
 * Patches the selected pixels of `p` (in place) with the texture (dx, dy) away, blended
 * at the edge; a soft mask mixes the result in by its value. `progress` hears the share of
 * the blend done (0–1) after each sweep. The changed box, or null.
 */
export function patchFrom(
  p: Pixels,
  mask: Uint8Array,
  dx: number,
  dy: number,
  progress?: (share: number) => void,
): [number, number, number, number] | null {
  return cloneFrom(p, mask, p, dx, dy, progress)
}

/**
 * The same blend with the texture taken from `src` (a picture of the same size, e.g. the
 * flattened picture for the healing brush's All layers), (dx, dy) away.
 */
export function cloneFrom(
  p: Pixels,
  mask: Uint8Array,
  src: Pixels,
  dx: number,
  dy: number,
  progress?: (share: number) => void,
): [number, number, number, number] | null {
  const { width: W, height: H, data } = p
  const box = bounds(mask, W, H)
  if (!box) return null
  dx = Math.round(dx)
  dy = Math.round(dy)
  // the selection's box and a ring of one pixel round it: the boundary
  const x0 = Math.max(0, box[0] - 1)
  const y0 = Math.max(0, box[1] - 1)
  const w = Math.min(W, box[2] + 1) - x0
  const h = Math.min(H, box[3] + 1) - y0
  const source = new Float32Array(w * h * 4)
  const u = new Float32Array(w * h * 3)
  const unknown = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const q = y * w + x
      const from =
        (Math.min(H - 1, Math.max(0, y0 + y + dy)) * W +
          Math.min(W - 1, Math.max(0, x0 + x + dx))) *
        4
      const to = ((y0 + y) * W + x0 + x) * 4
      for (let k = 0; k < 4; k++) source[q * 4 + k] = src.data[from + k]!
      if (mask[(y0 + y) * W + x0 + x]) unknown[q] = 1
      else for (let k = 0; k < 3; k++) u[q * 3 + k] = data[to + k]! - src.data[from + k]!
    }
  let swept = 0
  const total = harmonicWork(w, h)
  harmonic(u, unknown, w, h, 12, progress && ((cells) => progress(Math.min(1, (swept += cells) / total))))
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const q = y * w + x
      const m = mask[(y0 + y) * W + x0 + x]! / 255
      if (!m) continue
      const to = ((y0 + y) * W + x0 + x) * 4
      for (let k = 0; k < 4; k++) {
        const v = source[q * 4 + k]! + (k < 3 ? u[q * 3 + k]! : 0)
        data[to + k] = Math.round(
          data[to + k]! + (Math.max(0, Math.min(255, v)) - data[to + k]!) * m,
        )
      }
    }
  return box
}
