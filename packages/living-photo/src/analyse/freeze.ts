// SPDX-License-Identifier: Apache-2.0
// Freeze subject (docs/spec/living-photo.md, 4.2): the subject mask U²-Net gives
// (`@gladoffice/cutout`'s `findSubject`, 0–255 a pixel) is kept only where it matters, the
// parts of the subject next to water or sky; a subject far inland would freeze nothing that
// moves. Whole parts are kept or dropped, so a rock stack stays one piece. Pure: no DOM.
import { boxBlur, components } from './planes'

/**
 * The connected parts of `freeze` (0–255, w × h) that come within `radius` px of water or
 * sky (each 0–255, set from 128), at their own soft values; everything else 0. The default
 * radius is the long side / 32.
 */
export function freezeNear(
  freeze: ArrayLike<number>,
  water: ArrayLike<number>,
  sky: ArrayLike<number>,
  w: number,
  h: number,
  radius = Math.max(2, Math.round(Math.max(w, h) / 32)),
): Uint8ClampedArray {
  const n = w * h
  const moving = new Float32Array(n)
  for (let i = 0; i < n; i++) moving[i] = water[i]! >= 128 || sky[i]! >= 128 ? 1 : 0
  const near = boxBlur(moving, w, h, radius)
  const { label, sizes } = components(freeze, w, h)
  const keep = new Uint8Array(sizes.length)
  for (let i = 0; i < n; i++) if (label[i]! >= 0 && near[i]! > 1e-4) keep[label[i]!] = 1
  const out = new Uint8ClampedArray(n)
  for (let i = 0; i < n; i++) if (label[i]! >= 0 && keep[label[i]!]) out[i] = freeze[i]!
  return out
}
