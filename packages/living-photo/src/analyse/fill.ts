// SPDX-License-Identifier: Apache-2.0
// "Click to fill" (docs/spec/living-photo.md, 4.2 and 4.3): a 4-connected region grown
// from the clicked pixel while each pixel's L*a*b* colour stays within `tolerance` of the
// running mean of the pixels taken so far, then guided-feathered. Pure: no DOM.
import { guidedFeather } from './feather'
import { boxBlur, luminance, neighbours, toBytes, toLab, type RgbaBytes } from './planes'

/** the default tolerance, ΔE (CIE76) */
export const FILL_TOLERANCE = 12

/**
 * The region of similar colour around (x, y) in an RGBA photo of w × h: 0–255 a pixel,
 * feathered along the photo's edges. `tolerance` is a ΔE (CIE76) from the running mean.
 */
export function fillRegion(
  rgba: RgbaBytes,
  w: number,
  h: number,
  x: number,
  y: number,
  tolerance = FILL_TOLERANCE,
): Uint8ClampedArray {
  const n = w * h
  const seed =
    Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))
  // a little blur so ripples and grain do not stop the growth
  const lab = toLab(rgba, w, h)
  const r = Math.max(1, Math.round(Math.max(w, h) / 256))
  const planes = [0, 1, 2].map((c) => {
    const plane = new Float32Array(n)
    for (let i = 0; i < n; i++) plane[i] = lab[i * 3 + c]!
    return boxBlur(plane, w, h, r)
  })
  const [pl, pa, pb] = planes as [Float32Array, Float32Array, Float32Array]
  const region = new Uint8Array(n)
  const queue = new Int32Array(n)
  let head = 0
  let tail = 0
  let sl = pl[seed]!
  let sa = pa[seed]!
  let sb = pb[seed]!
  let count = 1
  region[seed] = 1
  queue[tail++] = seed
  const tol2 = tolerance * tolerance
  const nb = new Int32Array(4)
  while (head < tail) {
    const p = queue[head++]!
    for (let k = neighbours(p, w, n, nb); k--;) {
      const q = nb[k]!
      if (region[q]) continue
      const dl = pl[q]! - sl / count
      const da = pa[q]! - sa / count
      const db = pb[q]! - sb / count
      if (dl * dl + da * da + db * db > tol2) continue
      region[q] = 1
      queue[tail++] = q
      sl += pl[q]!
      sa += pa[q]!
      sb += pb[q]!
      count++
    }
  }
  return toBytes(guidedFeather(luminance(rgba, w, h), region, w, h))
}
