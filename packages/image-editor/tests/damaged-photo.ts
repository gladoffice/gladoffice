// SPDX-License-Identifier: Apache-2.0
// Remove Scratches & Dust's fixtures (docs/spec/image-editor.md, Blur Background and Remove
// Scratches & Dust): a photo-like scene drawn here (our own, no outside picture) and scripted
// damage on it, with where the damage is, and the measures the tests use.
import { blank, type Pixels } from '../src/pixels'

/** a deterministic random source (xorshift), so every run draws the same pictures */
function random(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

export const PW = 160
export const PH = 120

/**
 * a sky gradient, rolling ground, a dark building with sharp edges, a red disc, a soft bright
 * cloud and a little sensor noise
 */
export function scene(seed = 7): Pixels {
  const next = random(seed)
  const p = blank(PW, PH)
  // Gaussian noise of σ 2 (Box–Muller)
  const noise = () => 2 * Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next())
  for (let y = 0; y < PH; y++)
    for (let x = 0; x < PW; x++) {
      const t = y / PH
      let rgb =
        y < PH * 0.55
          ? [100 + 100 * t, 150 + 70 * t, 210 + 30 * t]
          : [90 + 12 * Math.sin(x / 13) * Math.sin(y / 7), 110 + 10 * Math.sin(x / 9), 60]
      const cloud = 40 * Math.exp(-((x - 80) ** 2 + (y - 25) ** 2) / 200)
      rgb = rgb.map((v) => v + cloud)
      if (x >= 20 && x < 60 && y >= 30 && y < 90) rgb = [70, 60, 55]
      if ((x - 115) ** 2 + (y - 75) ** 2 < 16 ** 2) rgb = [180, 50, 40]
      p.data.set([...rgb.map((v) => v + noise()), 255], (y * PW + x) * 4)
    }
  return p
}

/**
 * a night sky (dark blue, a little lighter near the horizon, sensor noise) over a black tree
 * line (none with `trees` off: stars up to every edge), `count` stars 1–3 px across of many
 * brightnesses, and the mask of the stars' pixels
 */
export function starField(seed = 5, w = PW, h = PH, count = 200, trees = true) {
  const next = random(seed)
  const noise = () => 2 * Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next())
  const glow = new Float32Array(w * h)
  const stars = new Uint8Array(w * h)
  const horizon = (x: number) => (trees ? h * 0.85 - 6 * Math.abs(Math.sin(x / 11)) : h)
  for (let s = 0; s < count; s++) {
    const [cx, cy] = [next() * w, next() * horizon(0)]
    const peak = 50 + next() * 200
    const sigma = 0.35 + next() * 0.45
    for (let y = Math.floor(cy) - 2; y <= Math.floor(cy) + 2; y++)
      for (let x = Math.floor(cx) - 2; x <= Math.floor(cx) + 2; x++) {
        if (x < 0 || y < 0 || x >= w || y >= horizon(x)) continue
        const v = peak * Math.exp(-((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / (2 * sigma ** 2))
        glow[y * w + x] = Math.max(glow[y * w + x]!, v)
        if (v >= 20) stars[y * w + x] = 1
      }
  }
  const p = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const t = y / h
      const sky = y < horizon(x) ? [8 + 20 * t, 12 + 25 * t, 30 + 30 * t] : [6, 8, 6]
      const g = glow[y * w + x]!
      p.data.set([...sky.map((v) => v + g + noise()), 255], (y * w + x) * 4)
    }
  return { sky: p, stars }
}

/**
 * `p` with scripted damage: thin curved scratches and `specks` round specks, light on dark and
 * dark on light, and the masks of where each kind is; a larger `p` has them at the same places
 * of the frame and the same size in pixels
 */
export function damage(p: Pixels, seed = 11, specks = 15) {
  const next = random(seed)
  const damaged = { ...p, data: p.data.slice() }
  const { width: w, height: h } = p
  const [sx, sy] = [w / PW, h / PH]
  const scratches = new Uint8Array(w * h)
  const dust = new Uint8Array(w * h)
  const mark = (x: number, y: number, into: Uint8Array) => {
    const xi = Math.round(x)
    const yi = Math.round(y)
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return
    const i = (yi * w + xi) * 4
    if (!into[yi * w + xi]) {
      const light = (p.data[i]! + p.data[i + 1]! + p.data[i + 2]!) / 3 < 128
      for (let c = 0; c < 3; c++) damaged.data[i + c] = p.data[i + c]! + (light ? 100 : -100)
    }
    into[yi * w + xi] = 1
  }
  for (let s = 0; s < 3; s++) {
    const [x0, y0] = [10 + next() * 140, 5 + next() * 30]
    const [x1, y1] = [10 + next() * 140, 85 + next() * 30]
    const [cx, cy] = [(x0 + x1) / 2 + (next() - 0.5) * 30, (y0 + y1) / 2]
    const width = 1 + Math.floor(next() * 2)
    for (let t = 0; t <= 1; t += 0.002 / Math.max(sx, sy)) {
      const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1
      const y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1
      for (let d = 0; d < width; d++) mark(x * sx + d, y * sy, scratches)
    }
  }
  for (let s = 0; s < specks; s++) {
    const [x, y] = [(5 + next() * 150) * sx, (5 + next() * 110) * sy]
    const r = 1 + next() * 1.5
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) if (dx * dx + dy * dy <= r * r) mark(x + dx, y + dy, dust)
  }
  return { damaged, scratches, dust }
}

/** the share of the pixels of `truth` that `found` holds */
export const share = (found: Uint8Array, truth: Uint8Array) => {
  let hit = 0
  let all = 0
  for (let q = 0; q < truth.length; q++)
    if (truth[q]) {
      all++
      if (found[q]) hit++
    }
  return hit / all
}

/** the peak signal-to-noise ratio of `a` against `b` over RGB, in dB */
export function psnr(a: Pixels, b: Pixels): number {
  let sum = 0
  let n = 0
  for (let i = 0; i < a.data.length; i += 4)
    for (let c = 0; c < 3; c++) {
      sum += (a.data[i + c]! - b.data[i + c]!) ** 2
      n++
    }
  return 10 * Math.log10((255 * 255) / (sum / n || 1e-12))
}
