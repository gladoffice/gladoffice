// SPDX-License-Identifier: Apache-2.0
// The sun (docs/spec/living-photo.md, 4.3): the brightest local maxima, each flooded into a
// core and checked for compactness, contrast with a ring around it, sky in that ring, a
// lit ring (lamps at night have a dark one), a halo that fades in every direction and is
// warm (a snow peak's bright edge stops short in some directions and is cold), and size;
// a candidate below the horizon counts × 0.3, and nothing counts under a dark sky. Pure: no DOM.
import { boxBlur, clamp01, neighbours, smooth, type Grid } from './planes'

export interface SunFound {
  /** grid px */
  x: number
  y: number
  r: number
  confidence: number
}

export function findSun(
  G: Grid,
  sky: Uint8Array,
  below: (x: number, y: number) => boolean,
  above: (x: number, y: number) => boolean,
  notes: string[],
): SunFound | null {
  const { w, h } = G
  const n = w * h
  const Ls = boxBlur(G.L, w, h, 1)
  // a sun lights its sky: lamps under a night sky fail here
  let skyL = 0
  let skyN = 0
  for (let i = 0; i < n; i++)
    if (sky[i]) {
      skyL += Ls[i]!
      skyN++
    }
  const lit = skyN ? smooth(0.15, 0.25, skyL / skyN) : 1
  const peaks: number[] = []
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const v = Ls[i]!
      if (v >= 0.6 && v >= Ls[i - 1]! && v >= Ls[i + 1]! && v >= Ls[i - w]! && v >= Ls[i + w]!)
        peaks.push(i)
    }
  peaks.sort((a, b) => Ls[b]! - Ls[a]!)
  const sample = (plane: Float32Array, x: number, y: number) =>
    plane[
      Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))
    ]!
  let best: SunFound | null = null
  const seenNotes: string[] = []
  const tried: number[] = []
  const seen = new Uint8Array(n)
  const stack = new Int32Array(n)
  const nb = new Int32Array(4)
  for (const p of peaks.slice(0, 60)) {
    const px = p % w
    const py = (p - px) / w
    if (tried.some((q) => Math.hypot((q % w) - px, Math.floor(q / w) - py) < w * 0.04)) continue
    tried.push(p)
    if (tried.length > 8) break
    const peak = Ls[p]!
    // its brightness: the largest channel on the raw grid (a small sun is dimmed by the
    // blur, and a sunset sun is orange, so its luma stays low)
    let raw = 0
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const q = p + dy * w + dx
        raw = Math.max(raw, G.r[q]!, G.g[q]!, G.b[q]!)
      }
    const thr = peak >= 0.97 ? 0.965 : peak - 0.025
    // flood the core
    seen.fill(0)
    let top = 0
    stack[top++] = p
    seen[p] = 1
    let area = 0
    let cx = 0
    let cy = 0
    const core: number[] = []
    while (top && area < n * 0.05) {
      const q = stack[--top]!
      const x = q % w
      const y = (q - x) / w
      area++
      cx += x
      cy += y
      core.push(q)
      for (let j = neighbours(q, w, n, nb); j--;) {
        const k = nb[j]!
        if (!seen[k] && Ls[k]! >= thr) {
          seen[k] = 1
          stack[top++] = k
        }
      }
    }
    if (area >= n * 0.05) continue
    cx /= area
    cy /= area
    let maxD = 0
    for (const q of core) maxD = Math.max(maxD, Math.hypot((q % w) - cx, Math.floor(q / w) - cy))
    const rad = Math.max(1, maxD)
    const compact = clamp01(area / (Math.PI * rad * rad))
    // a ring 3–5 radii out: contrast, sky share, its own brightness
    let ringL = 0
    let ringN = 0
    let ringSky = 0
    const r0 = Math.max(3, rad * 3)
    const r1 = Math.max(6, rad * 5)
    for (let a = 0; a < 48; a++)
      for (const rr of [r0, (r0 + r1) / 2, r1]) {
        const x = Math.round(cx + Math.cos((a / 48) * 2 * Math.PI) * rr)
        const y = Math.round(cy + Math.sin((a / 48) * 2 * Math.PI) * rr)
        if (x < 0 || y < 0 || x >= w || y >= h) continue
        ringL += Ls[y * w + x]!
        ringSky += sky[y * w + x]! || above(x, y) ? 1 : 0
        ringN++
      }
    if (!ringN) continue
    ringL /= ringN
    const contrast = peak - ringL
    const skyShare = ringSky / ringN
    // the halo: in how many of 16 directions the light fades outwards, and its warmth
    const h1 = Math.max(2, rad * 1.5)
    const h2 = Math.max(4, rad * 3)
    const h3 = Math.max(8, rad * 6)
    let fading = 0
    let dirs = 0
    let warm = 0
    for (let a = 0; a < 16; a++) {
      const c = Math.cos((a / 16) * 2 * Math.PI)
      const s = Math.sin((a / 16) * 2 * Math.PI)
      const x3 = cx + c * h3
      const y3 = cy + s * h3
      if (x3 < 0 || y3 < 0 || x3 > w - 1 || y3 > h - 1) continue
      dirs++
      const l1 = sample(Ls, cx + c * h1, cy + s * h1)
      const l2 = sample(Ls, cx + c * h2, cy + s * h2)
      const l3 = sample(Ls, x3, y3)
      if (l1 >= l2 - 0.01 && l2 >= l3 - 0.01 && l1 > l3 + 0.02) fading++
      warm += sample(G.r, cx + c * h2, cy + s * h2) - sample(G.b, cx + c * h2, cy + s * h2)
    }
    const halo = dirs ? fading / dirs : 0
    const warmth = dirs ? warm / dirs : 0
    const size = 1 - smooth(0.004, 0.02, area / n)
    const confidence =
      smooth(0.05, 0.2, contrast) *
      smooth(0.25, 0.6, compact) *
      smooth(0.1, 0.4, skyShare) *
      smooth(0.1, 0.25, ringL) *
      smooth(0.35, 0.8, halo) *
      (0.3 + 0.7 * smooth(0.05, 0.3, warmth)) *
      size *
      smooth(0.75, 0.92, raw) *
      lit *
      (below(cx, cy + 1) ? 0.3 : 1)
    seenNotes.push(
      `(${cx.toFixed(0)},${cy.toFixed(0)}) ${confidence.toFixed(2)}: contrast ${contrast.toFixed(2)} compact ${compact.toFixed(2)} sky ${skyShare.toFixed(2)} ring ${ringL.toFixed(2)} halo ${halo.toFixed(2)} warm ${warmth.toFixed(2)} area ${((area / n) * 100).toFixed(2)}%`,
    )
    if (!best || confidence > best.confidence) best = { x: cx, y: cy, r: rad, confidence }
  }
  notes.push(`sun candidates ${seenNotes.join(' | ') || 'none'}`)
  return best
}
