// SPDX-License-Identifier: Apache-2.0
// docs/spec/living-photo.md, 4.3 Detect: synthetic photos built here.
import { describe, expect, it } from 'vitest'
import { detect, fillRegion, freezeNear, guidedFeather, luminance } from '../src/analyse'

type Rgb = [number, number, number]

/** a deterministic noise in −1…1 */
function noise(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 31 - 1
  }
}

function image(w: number, h: number, colour: (x: number, y: number) => Rgb, grain = 3) {
  const rand = noise(7)
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = colour(x, y)
      const i = (y * w + x) * 4
      for (let k = 0; k < 3; k++) data[i + k] = c[k]! + rand() * grain
      data[i + 3] = 255
    }
  return data
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb =>
  [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * t) as Rgb

const W = 400
const H = 300
const HORIZON = 120

/** a sky gradient over sea with horizontal ripples; optionally a sun with a warm halo */
function seascape(sun?: [number, number]) {
  return image(W, H, (x, y) => {
    if (y >= HORIZON) {
      const ripple = 14 * Math.sin(y * 1.7 + 0.6 * Math.sin(x * 0.04))
      return mix([40, 110, 130], [25, 85, 110], (y - HORIZON) / (H - HORIZON)).map(
        (v) => v + ripple,
      ) as Rgb
    }
    let c = mix([80, 120, 200], [215, 175, 160], y / HORIZON)
    if (sun) {
      const d = Math.hypot(x - sun[0], y - sun[1])
      const glow = Math.exp(-(d * d) / (2 * 26 * 26))
      c = c.map((v, k) => v + glow * [110, 60, -40][k]!) as Rgb
      if (d < 7) c = [255, 252, 235]
    }
    return c
  })
}

const mean = (plane: ArrayLike<number>, x0: number, y0: number, x1: number, y1: number, w = W) => {
  let s = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += plane[y * w + x]!
  return s / ((x1 - x0) * (y1 - y0)) / 255
}

describe('detect', () => {
  it('the horizon of a two-band image is found within 1 % of the height', () => {
    const d = detect(seascape(), W, H)
    expect(d.horizon).not.toBeNull()
    expect(Math.abs(d.horizon! - HORIZON / H)).toBeLessThan(0.01)
    expect(d.confidence.horizon).toBeGreaterThan(0.6)
  })

  it('a bright disc in the sky is the sun', () => {
    const d = detect(seascape([260, 60]), W, H)
    expect(d.sun).not.toBeNull()
    expect(Math.abs(d.sun![0] - 260 / W)).toBeLessThan(0.02)
    expect(Math.abs(d.sun![1] - 60 / H)).toBeLessThan(0.02)
    expect(d.confidence.sun).toBeGreaterThanOrEqual(0.5)
  })

  it('a photo without a bright disc has no sun', () => {
    const d = detect(seascape(), W, H)
    expect(d.sun).toBeNull()
    expect(d.confidence.sun).toBeLessThan(0.5)
  })

  it('sky grows from the top and stops at the horizon', () => {
    const { masks, confidence } = detect(seascape(), W, H)
    expect(confidence.sky).toBeGreaterThan(0.3)
    expect(mean(masks.sky, 0, 0, W, HORIZON - 4)).toBeGreaterThan(0.95)
    expect(mean(masks.sky, 0, HORIZON + 4, W, H)).toBeLessThan(0.02)
  })

  it('the sea under a confident horizon is water', () => {
    const { masks, confidence } = detect(seascape(), W, H)
    expect(confidence.water).toBeGreaterThanOrEqual(0.5)
    expect(mean(masks.water, 0, HORIZON + 6, W, H)).toBeGreaterThan(0.9)
    expect(mean(masks.water, 0, 0, W, HORIZON - 4)).toBeLessThan(0.02)
  })

  it('water stays empty when the horizon is not confident', () => {
    // a soft haze: the same colours fade into each other with no line between them
    const haze = image(W, H, (x, y) => mix([150, 170, 200], [60, 110, 140], y / H))
    const d = detect(haze, W, H)
    expect(d.confidence.horizon).toBeLessThan(0.6)
    expect(d.confidence.water).toBe(0)
    expect(d.masks.water.every((v) => v === 0)).toBe(true)
  })
})

describe('fill and feather', () => {
  it('fill grows a uniform region and stops at an edge', () => {
    // a reddish rock on the right of a blue-green field, both grainy
    const photo = image(W, H, (x) => (x < 250 ? [40, 120, 150] : [150, 90, 70]), 8)
    const region = fillRegion(photo, W, H, 60, 150, 12)
    expect(mean(region, 0, 0, 240, H)).toBeGreaterThan(0.97)
    expect(mean(region, 260, 0, W, H)).toBeLessThan(0.02)
  })

  it('the guided feather keeps an edge sharp', () => {
    // the photo steps at x = 200; the rough mask (a grid mask grown to full size) ramps
    // over 10 px around it
    const photo = image(W, H, (x) => (x < 200 ? [30, 60, 90] : [220, 210, 190]), 0)
    const rough = new Float32Array(W * H)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) rough[y * W + x] = Math.min(1, Math.max(0, (205 - x) / 10))
    const out = guidedFeather(luminance(photo, W, H), rough, W, H)
    const at = (x: number) => out[150 * W + x]!
    // the rough mask changes by 0.1 a pixel; the feathered one jumps at the photo's edge
    expect(at(199)).toBeGreaterThan(0.5)
    expect(at(200)).toBeLessThan(0.5)
    expect(at(199) - at(200)).toBeGreaterThan(0.4)
    expect(at(190)).toBeGreaterThan(0.95)
    expect(at(210)).toBeLessThan(0.05)
  })
})

describe('freezeNear', () => {
  it('freezeNear keeps only the subject next to water or sky', () => {
    const w = 200
    const h = 100
    const water = new Uint8ClampedArray(w * h)
    const sky = new Uint8ClampedArray(w * h)
    const freeze = new Uint8ClampedArray(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        if (y < 30) sky[i] = 255
        if (x < 80 && y >= 30) water[i] = 255
        // a rock standing in the water, its top in the sky, and a hut far inland
        if (x >= 30 && x < 50 && y >= 20 && y < 60) freeze[i] = 255
        if (x >= 150 && x < 180 && y >= 60 && y < 90) freeze[i] = 200
      }
    const out = freezeNear(freeze, water, sky, w, h, 6)
    expect(out[40 * w + 40]).toBe(255)
    expect(out[25 * w + 40]).toBe(255)
    expect(out[75 * w + 165]).toBe(0)
  })
})
