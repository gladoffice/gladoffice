// SPDX-License-Identifier: Apache-2.0
// The guided feather (docs/spec/living-photo.md, 4.3): He et al.'s guided filter with the
// photo's luma as the guide, so a rough mask takes the photo's own edges (rock, skyline)
// and stays soft only where the photo is soft. Used for every mask the analysis or the fill
// produces. Pure: no DOM.
import { boxBlur, clamp01 } from './planes'

/** the default radius: the long side / 96, at least 2 px */
export const featherRadius = (w: number, h: number) => Math.max(2, Math.round(Math.max(w, h) / 96))

/**
 * `mask` (0–1, w × h) feathered along the edges of `guide` (luma 0–1, w × h): a box of
 * `radius` px, `eps` the smoothing (larger: softer across weak edges). Returns 0–1.
 */
export function guidedFeather(
  guide: Float32Array,
  mask: ArrayLike<number>,
  w: number,
  h: number,
  radius = featherRadius(w, h),
  eps = 2e-3,
): Float32Array {
  return featherer(guide, w, h, radius, eps)(mask)
}

/** the guided feather for several masks of one photo: the guide's statistics are shared */
export function featherer(
  guide: Float32Array,
  w: number,
  h: number,
  radius = featherRadius(w, h),
  eps = 2e-3,
): (mask: ArrayLike<number>) => Float32Array {
  const n = w * h
  const ii = new Float32Array(n)
  for (let i = 0; i < n; i++) ii[i] = guide[i]! * guide[i]!
  const mI = boxBlur(guide, w, h, radius)
  const mII = boxBlur(ii, w, h, radius)
  return (mask) => {
    const ip = new Float32Array(n)
    for (let i = 0; i < n; i++) ip[i] = guide[i]! * mask[i]!
    const mP = boxBlur(mask, w, h, radius)
    const mIP = boxBlur(ip, w, h, radius)
    // reuse the buffers: ip holds a, mP becomes b
    for (let i = 0; i < n; i++) {
      const a = (mIP[i]! - mI[i]! * mP[i]!) / (mII[i]! - mI[i]! * mI[i]! + eps)
      ip[i] = a
      mP[i] = mP[i]! - a * mI[i]!
    }
    const mA = boxBlur(ip, w, h, radius)
    const mB = boxBlur(mP, w, h, radius)
    for (let i = 0; i < n; i++) mA[i] = clamp01(mA[i]! * guide[i]! + mB[i]!)
    return mA
  }
}
