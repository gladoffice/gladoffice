// SPDX-License-Identifier: Apache-2.0
// Colorize's page-side maths with a fake model (docs/spec/image-editor.md, Colorize).
import { describe, expect, it, vi } from 'vitest'
import { COLORIZE_SIZE, colorizeInput, lightness, mergeChroma } from '../src/colorize'

const N = COLORIZE_SIZE
const picture = (width: number, height: number, at: (x: number, y: number) => number[]) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 4)
  return { width, height, data }
}
/** a fake model: a* and b* from a function of the grid position */
const fakeAb = (ab: (x: number, y: number) => [number, number]) => {
  const out = new Float32Array(2 * N * N)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const [a, b] = ab(x, y)
      out[y * N + x] = a
      out[N * N + y * N + x] = b
    }
  return out
}
/** L* by the formulas (CIE, D65), the reference the tables must match */
const exactLightness = (r: number, g: number, b: number) => {
  const lin = (c: number) =>
    c <= 0.04045 * 255 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4
  const y = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y
}
const chroma = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b)

describe('colorize', () => {
  it('the model input is the picture as grey, 3 × 512 × 512', () => {
    const p = picture(1000, 300, (x) => [x % 256, 40, 200, 255])
    const input = colorizeInput(p)
    expect(input.length).toBe(3 * N * N)
    for (const i of [0, 1234, N * N - 1]) {
      expect(input[i]).toBe(input[N * N + i])
      expect(input[i]).toBe(input[2 * N * N + i])
      expect(input[i]).toBeGreaterThanOrEqual(0)
      expect(input[i]).toBeLessThanOrEqual(1)
    }
  })

  it('a small picture is grown to the model size', () => {
    const p = picture(3, 2, () => [128, 128, 128, 255])
    const input = colorizeInput(p)
    expect(input[N * N - 1]).toBeCloseTo(128 / 255, 2)
  })

  it('colorize keeps the luma within one level', () => {
    const p = picture(700, 450, (x, y) => {
      const v = (x * 3 + y * 5) % 256
      return [v, v, v, 255]
    })
    const out = mergeChroma(
      p,
      fakeAb((x, y) => [(x / N) * 40 - 20, (y / N) * 50 - 10]),
    )
    let worst = 0
    for (let i = 0; i < out.length; i += 4) {
      // L* in-gamut colours round-trip; the byte rounding moves L* by less than half a level
      const before = lightness(p.data[i]!, p.data[i + 1]!, p.data[i + 2]!)
      const after = lightness(out[i]!, out[i + 1]!, out[i + 2]!)
      worst = Math.max(worst, Math.abs(before - after) * 2.55)
    }
    expect(worst).toBeLessThanOrEqual(1)
  })

  it('colorize gives colour, scaled by strength, and keeps alpha', () => {
    const p = picture(64, 64, (x) => [128, 128, 128, x * 4])
    const ab = fakeAb(() => [30, 30])
    const at = (data: Uint8ClampedArray, i: number) => chroma(data[i]!, data[i + 1]!, data[i + 2]!)
    const grey = mergeChroma(p, ab, 0)
    const full = mergeChroma(p, ab, 1)
    const strong = mergeChroma(p, ab, 1.5)
    expect(at(grey, 0)).toBeLessThanOrEqual(1)
    expect(at(full, 0)).toBeGreaterThan(30)
    expect(at(strong, 0)).toBeGreaterThan(at(full, 0))
    expect(full[0]).toBeGreaterThan(full[2]!) // a* and b* > 0: warm
    for (let x = 0; x < 64; x++) expect(full[x * 4 + 3]).toBe(x * 4)
  })

  it('colorize keeps the exact luma within one level, also far out of gamut', () => {
    // dark and light noise under strong colour: most of it is outside sRGB
    const p = picture(300, 200, (x, y) => {
      const v = (x * 37 + y * 101) % 256
      return [v, v, v, 255]
    })
    const out = mergeChroma(
      p,
      fakeAb((x, y) => [((x * 7) % 160) - 80, ((y * 11) % 160) - 80]),
      1.5,
    )
    let worst = 0
    for (let i = 0; i < out.length; i += 4) {
      const before = exactLightness(p.data[i]!, p.data[i + 1]!, p.data[i + 2]!)
      const after = exactLightness(out[i]!, out[i + 1]!, out[i + 2]!)
      worst = Math.max(worst, Math.abs(before - after) * 2.55)
    }
    expect(worst).toBeLessThanOrEqual(1)
  })

  it('colorize reads tables per pixel, not cube roots', () => {
    const cbrt = vi.spyOn(Math, 'cbrt')
    const p = picture(200, 100, (x) => [x, x, x, 255])
    mergeChroma(
      p,
      fakeAb(() => [60, -60]),
      1.5,
    )
    expect(cbrt.mock.calls.length).toBeLessThan(100)
    cbrt.mockRestore()
    // and so it is fast: 4 MP of out-of-gamut noise in well under the seconds it took
    const big = picture(2000, 2000, (x, y) => {
      const v = (x * 37 + y * 101) % 256
      return [v, v, v, 255]
    })
    const start = performance.now()
    mergeChroma(
      big,
      fakeAb((x) => [x % 2 ? 80 : -80, 70]),
      1.5,
    )
    expect(performance.now() - start).toBeLessThan(4000)
  })

  it('the colour is sampled where the pixel is', () => {
    const p = picture(1024, 8, () => [128, 128, 128, 255])
    const out = mergeChroma(
      p,
      fakeAb((x) => (x < N / 2 ? [40, 0] : [-40, 0])),
    )
    expect(out[0]).toBeGreaterThan(out[1]!) // left: red
    const right = 1023 * 4
    expect(out[right + 1]).toBeGreaterThan(out[right]!) // right: green
  })
})
