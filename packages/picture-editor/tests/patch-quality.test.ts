// SPDX-License-Identifier: Apache-2.0
// Quality of the content-aware fill (docs/spec/picture-editor.md, Content-aware fill):
// small pictures, so the run stays short; packages/picture-editor/bench measures more.
import { describe, expect, it } from 'vitest'
import { inpaint, type Picture } from '../src/patchmatch'

function rng(seed: number) {
  let s = seed
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

function picture(w: number, h: number, f: (x: number, y: number) => number[]): Picture {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...f(x, y), 255], (y * w + x) * 4)
  return { width: w, height: h, data }
}

function box(w: number, h: number, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const hole = new Uint8Array(w * h)
  for (let y = y0; y < y1; y++) hole.fill(1, y * w + x0, y * w + x1)
  return hole
}

/** fills a copy of `truth` with the hole painted magenta first */
function fill(truth: Picture, hole: Uint8Array): Picture {
  const p = { ...truth, data: new Uint8ClampedArray(truth.data) }
  for (let q = 0; q < hole.length; q++) if (hole[q]) p.data.set([255, 0, 255, 255], q * 4)
  inpaint(p, hole)
  return p
}

const lum = (p: Picture, q: number) => 0.299 * p.data[q * 4]! + 0.587 * p.data[q * 4 + 1]! + 0.114 * p.data[q * 4 + 2]!

/** mean luminance step between neighbouring pixels both inside (or both outside) the hole */
function energy(p: Picture, hole: Uint8Array, inside = 1): number {
  let sum = 0
  let n = 0
  for (let q = 0; q < hole.length; q++) {
    if (hole[q] !== inside) continue
    for (const r of [q + 1, q + p.width])
      if (r < hole.length && hole[r] === inside && (r !== q + 1 || r % p.width)) {
        sum += Math.abs(lum(p, q) - lum(p, r))
        n++
      }
  }
  return sum / n
}

/** pebbles of many greys on a grainy ground */
function gravel(w: number, h: number, seed = 5): Picture {
  const random = rng(seed)
  const stones = Array.from({ length: 160 }, () => [random() * w, random() * h, 2 + random() * 4, 70 + random() * 150])
  const grain = rng(seed + 4)
  return picture(w, h, (x, y) => {
    let v = 50
    for (const [sx, sy, r, c] of stones) if (Math.hypot(x - sx!, y - sy!) < r!) v = c!
    const g = (grain() - 0.5) * 20
    return [v + g, v * 0.9 + g, v * 0.8 + g]
  })
}

describe('content-aware fill quality', () => {
  it('content-aware fill keeps the texture energy of a textured surround', () => {
    // the fill's neighbouring-pixel steps against the surround's, over four gravels (one
    // fill varies with what it happens to copy; a blurring fill scored 0.70 here)
    const hole = box(72, 72, 27, 27, 45, 45)
    let ratio = 0
    for (let seed = 1; seed <= 4; seed++) {
      const truth = gravel(72, 72, seed * 7)
      ratio += energy(fill(truth, hole), hole) / energy(truth, hole, 0) / 4
    }
    expect(ratio).toBeGreaterThan(0.78)
    expect(ratio).toBeLessThan(1.25)
  })

  it('content-aware fill keeps a smooth gradient smooth', () => {
    // the colour changes in two directions, so no other place has the same colours
    const truth = picture(64, 64, (x, y) => [40 + 2 * x, 80 + 1.5 * y, 200 - x - y])
    const hole = box(64, 64, 24, 24, 40, 40)
    const out = fill(truth, hole)
    let worst = 0
    for (let q = 0; q < hole.length; q++)
      if (hole[q]) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(out.data[q * 4 + c]! - truth.data[q * 4 + c]!))
    expect(worst).toBeLessThan(8)
    // no noise invented: neighbouring pixels differ about as much as in the truth
    expect(energy(out, hole)).toBeLessThan(2 * energy(truth, hole))
  })

  it('a straight edge continues through the hole', () => {
    // a grainy light top and a grainy dark bottom meet along y = 30 + x / 4
    const grain = rng(3)
    const edge = (x: number) => 30 + x / 4
    const truth = picture(96, 96, (x, y) => {
      const g = (grain() - 0.5) * 16
      return y < edge(x) ? [210 + g, 210 + g, 200 + g] : [60 + g, 90 + g, 50 + g]
    })
    const hole = box(96, 96, 36, 24, 60, 56)
    const out = fill(truth, hole)
    for (let x = 36; x < 60; x++) {
      // the first dark pixel from the top of the hole's column
      let y = 24
      while (y < 56 && lum(out, y * 96 + x) > 130) y++
      expect(Math.abs(y - Math.ceil(edge(x)))).toBeLessThanOrEqual(2)
    }
  })

  it('content-aware fill is deterministic', () => {
    const truth = gravel(64, 64)
    const hole = box(64, 64, 24, 24, 40, 40)
    expect(fill(truth, hole).data).toEqual(fill(truth, hole).data)
  })
})
