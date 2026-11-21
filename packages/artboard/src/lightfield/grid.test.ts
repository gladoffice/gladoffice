// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { fieldAt, sanitizeField } from './params'
import { layerSeeds, strandPoints } from './forms'
import type { FieldLayer, LightField } from '../types-lightfield'

/** film 01's tube: 640 × 360 half-size, 50 lines and 18 rings */
const TUBE: FieldLayer = {
  kind: 'strands',
  form: 'grid',
  count: 68,
  points: 29,
  spread: 640,
  radius: 360,
  length: 2680,
  freq: 3.36,
}

/** every strand's points (x, y, z) and end fades at `seconds` */
function strands(layer: FieldLayer, seconds = 0, keys?: LightField['keys']) {
  const l = fieldAt({ layers: [layer], ...(keys ? { keys } : {}) }, seconds * 1000).layers[0]!
  const sd = layerSeeds(l, 1, 0)
  return Array.from({ length: l.count }, (_, i) => {
    const out = new Float32Array(l.points * 3)
    const along = new Float32Array(l.points)
    strandPoints(l, sd, i, l.count, seconds, out, along)
    const pts = Array.from({ length: l.points }, (_, j) => [...out.slice(j * 3, j * 3 + 3)])
    return { pts, along: [...along] }
  })
}

const onWall = (x: number, y: number, hw: number, hh: number) =>
  (Math.abs(Math.abs(x) - hw) < 0.01 && Math.abs(y) <= hh + 0.01) ||
  (Math.abs(Math.abs(y) - hh) < 0.01 && Math.abs(x) <= hw + 0.01)

describe('grid form', () => {
  it("a grid's lines lie on its rectangle's walls and its rings are closed rectangles", () => {
    expect(sanitizeField({ layers: [TUBE] })!.layers[0]!.form).toBe('grid')
    const s = strands(TUBE)
    const lines = s.slice(0, 50)
    const rings = s.slice(50)
    for (const { pts } of lines) {
      const [x, y] = pts[0]!
      expect(onWall(x!, y!, 640, 360)).toBe(true)
      // straight along z, end to end
      for (const p of pts) expect([p[0], p[1]]).toEqual([x, y])
      expect(pts[0]![2]).toBeCloseTo(-2680)
      expect(pts.at(-1)![2]).toBeCloseTo(2680)
    }
    // spread evenly from a corner, as film 01: 17 lines on each of the top and bottom walls
    expect(lines[0]!.pts[0]!.slice(0, 2)).toEqual([-640, -360])
    expect(lines.filter((l) => Math.abs(l.pts[0]![1]! + 360) < 0.01)).toHaveLength(17)
    expect(lines.filter((l) => Math.abs(l.pts[0]![0]! - 640) < 0.01)).toHaveLength(10)
    expect(rings).toHaveLength(18)
    for (const { pts, along } of rings) {
      const z = pts[0]![2]!
      for (const p of pts) {
        expect(p[2]).toBeCloseTo(z)
        expect(onWall(p[0]!, p[1]!, 640, 360)).toBe(true)
      }
      // closed, with its four corners
      expect(pts.at(-1)).toEqual(pts[0])
      for (const c of [
        [-640, -360],
        [640, -360],
        [640, 360],
        [-640, 360],
      ])
        expect(pts.some((p) => p[0] === c[0] && p[1] === c[1])).toBe(true)
      // a ring's light is even round it
      expect(new Set(along).size).toBe(1)
    }
    // the same moment, the same points
    expect(strands(TUBE)).toEqual(s)
  })

  it("a grid's rings travel with phase and come back at the far end", () => {
    const z = (layer: FieldLayer, seconds = 0) =>
      strands(layer, seconds)
        .slice(50)
        .map((r) => r.pts[0]![2]!)
    const gap = (2 * 2680) / 18
    const z0 = z(TUBE)
    // one ring every gap, evenly
    const sorted = [...z0].sort((a, b) => a - b)
    for (let k = 1; k < sorted.length; k++) expect(sorted[k]! - sorted[k - 1]!).toBeCloseTo(gap, 1)
    // phase moves every ring towards +z; flow adds units a second
    const z1 = z({ ...TUBE, phase: 100 })
    const z2 = z({ ...TUBE, flow: 50 }, 2)
    z0.forEach((v, k) => {
      const want = v + 100 > 2680 ? v + 100 - 2 * 2680 : v + 100
      expect(z1[k]).toBeCloseTo(want, 1)
      expect(z2[k]).toBeCloseTo(want, 1)
    })
    // a whole period later every ring is back where it was
    z({ ...TUBE, phase: 2 * 2680 }).forEach((v, k) => expect(v).toBeCloseTo(z0[k]!, 1))
    // rings fade in at the far end and out at the near end; lines fade at their ends
    const near = strands({ ...TUBE, phase: 2680 - z0[0]! - 1 })[50]!
    expect(near.along[0]).toBeLessThan(0.01)
    const line = strands(TUBE)[0]!
    expect(line.along[0]).toBe(0)
    expect(line.along[14]).toBe(1)
  })

  it('a grid unfolds from a dot and squeezes to a slit', () => {
    for (const { pts } of strands({ ...TUBE, reveal: 0 }))
      for (const p of pts) expect(Math.hypot(p[0]!, p[1]!)).toBeCloseTo(0)
    const half = strands({ ...TUBE, reveal: 0.5 })
    expect(half[0]!.pts[0]!.slice(0, 2)).toEqual([-320, -180])
    // the width keyed down: the lines move with the walls, the floor and ceiling keeping theirs
    const slit = strands(TUBE, 0, { 'layers.0.spread': [{ at: 0, value: 64 }] })
    for (const { pts } of slit)
      for (const p of pts) expect(onWall(p[0]!, p[1]!, 64, 360)).toBe(true)
    const floor = slit.slice(0, 50).filter((l) => Math.abs(l.pts[0]![1]! + 360) < 0.01)
    expect(floor).toHaveLength(17)
    expect(floor.map((l) => l.pts[0]![0]).sort((a, b) => a! - b!)[1]).toBeCloseTo(-56)
    // spin turns the cross-section about z
    const turned = strands({ ...TUBE, spin: Math.PI / 2 })[0]!.pts[0]!
    expect(turned[0]).toBeCloseTo(360)
    expect(turned[1]).toBeCloseTo(-640)
  })
})
