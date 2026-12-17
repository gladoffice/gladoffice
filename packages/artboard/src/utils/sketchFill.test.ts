// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { SketchFill } from '../types'
import type { DrawnGeometry } from './drawn'
import { clearSketchCache, sketchColor, sketchFillGeometry, sketchParams } from './sketchFill'

const RECT = 'M0 0L200 0L200 100L0 100Z'
const pieces = (g: DrawnGeometry) => g.layers.flatMap((l) => l.pieces)
const geo = (fill: SketchFill, over: { id?: string; d?: string; evenOdd?: boolean } = {}) =>
  sketchFillGeometry({ id: over.id ?? 'box', d: over.d ?? RECT, fill, evenOdd: over.evenOdd })

function box(ring: number[]) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0, ring[i]!)
    x1 = Math.max(x1, ring[i]!)
    y0 = Math.min(y0, ring[i + 1]!)
    y1 = Math.max(y1, ring[i + 1]!)
  }
  return { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }
}
const allBoxes = (g: DrawnGeometry) => pieces(g).map((p) => box(p.flat()))

describe('hand-drawn fills', () => {
  it('a sketch fill is the same for the same element id and differs for another', () => {
    const fill: SketchFill = { style: 'hachure' }
    const a = geo(fill)
    clearSketchCache()
    const b = geo(fill)
    expect(b.layers[0]!.paths).toEqual(a.layers[0]!.paths)
    expect(geo(fill, { id: 'other' }).layers[0]!.paths).not.toEqual(a.layers[0]!.paths)
    // one opaque body layer, painted as the drawn lines are
    expect(a.layers).toHaveLength(1)
    expect(a.layers[0]).toMatchObject({ tone: 'body', alpha: 1 })
    expect(a.opacity).toBe(1)
  })

  it('hachure strokes run at the angle, gap apart, inside the outline', () => {
    const flat = geo({ style: 'hachure', angle: 0, gap: 10, width: 2, roughness: 0 })
    const rows = allBoxes(flat)
    expect(rows).toHaveLength(10)
    rows.forEach((r, i) => {
      expect(r.cy).toBeCloseTo(5 + i * 10, 1)
      expect(r.y1 - r.y0).toBeLessThanOrEqual(2.01)
      expect(r.x0).toBeGreaterThanOrEqual(-0.01)
      expect(r.x1).toBeLessThanOrEqual(200.01)
      expect(r.x1 - r.x0).toBeGreaterThan(195)
    })
    // turned a quarter: columns 10 px apart across the 200 px width
    const upright = allBoxes(geo({ style: 'hachure', angle: 90, gap: 10, roughness: 0 }))
    expect(upright).toHaveLength(20)
    for (const r of upright) expect(r.x1 - r.x0).toBeLessThanOrEqual(1.51)
    // a slant: every stroke inside the box
    for (const r of allBoxes(geo({ style: 'hachure', angle: -41, gap: 10, roughness: 0 }))) {
      expect(r.x0).toBeGreaterThanOrEqual(-0.8)
      expect(r.x1).toBeLessThanOrEqual(200.8)
      expect(r.y0).toBeGreaterThanOrEqual(-0.8)
      expect(r.y1).toBeLessThanOrEqual(100.8)
    }
  })

  it('cross-hatch draws two sets at right angles', () => {
    const g = allBoxes(geo({ style: 'cross-hatch', angle: 0, gap: 10, roughness: 0 }))
    expect(g).toHaveLength(30)
    expect(g.filter((r) => r.x1 - r.x0 > r.y1 - r.y0)).toHaveLength(10)
    expect(g.filter((r) => r.y1 - r.y0 > r.x1 - r.x0)).toHaveLength(20)
  })

  it("zigzag legs join one row's end to the next row's other end", () => {
    const legs = allBoxes(geo({ style: 'zigzag', angle: 0, gap: 10, width: 2, roughness: 0 }))
    expect(legs).toHaveLength(9)
    legs.forEach((r, i) => {
      // from row i to row i + 1, across the whole width
      expect(r.y0).toBeCloseTo(5 + i * 10 - 1, 0)
      expect(r.y1).toBeCloseTo(15 + i * 10 + 1, 0)
      expect(r.x1 - r.x0).toBeGreaterThan(195)
    })
  })

  it('dots sit inside the outline on a staggered grid', () => {
    const ellipse = 'M100 0A100 50 0 1 1 100 100A100 50 0 1 1 100 0Z'
    const dots = allBoxes(
      geo({ style: 'dots', angle: 0, gap: 10, width: 1.5, roughness: 0 }, { d: ellipse }),
    )
    expect(dots.length).toBeGreaterThan(100)
    for (const d of dots) {
      expect(((d.cx - 100) / 100) ** 2 + ((d.cy - 50) / 50) ** 2).toBeLessThanOrEqual(1.0001)
      expect(d.x1 - d.x0).toBeCloseTo(3, 0)
    }
    // every other row is shifted by half a gap
    const rowOf = (y: number) => dots.filter((d) => Math.abs(d.cy - y) < 0.5).map((d) => d.cx)
    const shift = (xs: number[]) => (((Math.min(...xs) % 10) + 10) % 10).toFixed(1)
    expect(shift(rowOf(45))).not.toBe(shift(rowOf(55)))
  })

  it('roughness 0 draws straight strokes', () => {
    const spread = (roughness: number) =>
      Math.max(
        ...allBoxes(geo({ style: 'hachure', angle: 0, gap: 10, width: 2, roughness })).map(
          (r) => r.y1 - r.y0,
        ),
      )
    expect(spread(0)).toBeLessThanOrEqual(2.01)
    expect(spread(1)).toBeGreaterThan(2.5)
  })

  it('an even-odd outline leaves its hole empty', () => {
    const ring = 'M0 0L100 0L100 100L0 100Z M30 30L70 30L70 70L30 70Z'
    const fill: SketchFill = { style: 'hachure', angle: 0, gap: 5, roughness: 0 }
    const inHole = (g: DrawnGeometry) =>
      pieces(g).some((p) =>
        p.some((r) => {
          for (let i = 0; i < r.length; i += 2)
            if (r[i]! > 35 && r[i]! < 65 && r[i + 1]! > 35 && r[i + 1]! < 65) return true
          return false
        }),
      )
    expect(inHole(geo(fill, { d: ring, evenOdd: true }))).toBe(false)
    // nonzero: the inner square runs the same way, so it is filled
    expect(inHole(geo(fill, { d: ring }))).toBe(true)
  })

  it('sketch parameters are clamped', () => {
    expect(sketchParams({ style: 'hachure' })).toEqual({
      style: 'hachure',
      angle: -41,
      gap: 8,
      width: 1.5,
      roughness: 0.5,
    })
    expect(
      sketchParams({ style: 'dots', angle: Number.NaN, gap: 0.1, width: 99, roughness: 4 }),
    ).toEqual({ style: 'dots', angle: -41, gap: 2, width: 20, roughness: 1 })
    // an unknown style is hachure
    expect(sketchParams({ style: 'x' as never }).style).toBe('hachure')
  })

  it('the colour is the fill: a solid colour, a gradient first stop, nothing for none', () => {
    expect(sketchColor('#ff0000')).toBe('#ff0000')
    expect(
      sketchColor({
        type: 'linear',
        angle: 0,
        stops: [
          { color: '#00ff00', offset: 0 },
          { color: '#000', offset: 1 },
        ],
      }),
    ).toBe('#00ff00')
    expect(sketchColor('transparent')).toBeNull()
    expect(sketchColor('none')).toBeNull()
  })

  it('a fill keeps to 4,000 strokes: a comb of 1,000 teeth widens its gap', () => {
    // 4000 × 4000, a tooth 2 px wide every 4 px: rows 2 px apart would cut 1,000 teeth each
    let d = 'M0 4000L0 0'
    for (let k = 0; k < 1000; k++)
      d += `L${k * 4 + 2} 0L${k * 4 + 2} 3900L${k * 4 + 4} 3900L${k * 4 + 4} 0`
    d += 'L4000 4000Z'
    const start = performance.now()
    for (const style of ['cross-hatch', 'hachure', 'zigzag'] as const) {
      const g = geo({ style, angle: 0, gap: 2, width: 0.5 }, { id: `comb-${style}`, d })
      expect(pieces(g).length, style).toBeLessThanOrEqual(4000)
      expect(pieces(g).length, style).toBeGreaterThan(100)
      expect(g.points, style).toBeLessThan(250_000)
    }
    // Hang guard: it was tens of seconds without the point budget
    expect(performance.now() - start).toBeLessThan(10_000)
  })

  it('a thin, very wide shape keeps to 20,000 dots', () => {
    const thin = 'M0 0L100000 0L100000 1L0 1Z'
    const g = geo({ style: 'dots', angle: 0, gap: 2, roughness: 0 }, { id: 'thin', d: thin })
    expect(pieces(g).length).toBeLessThanOrEqual(20_000)
    expect(pieces(g).length).toBeGreaterThan(10_000)
  })

  it('the cache keeps one geometry per element: a slider drag does not pile them up', () => {
    const fill = (roughness: number): SketchFill => ({ style: 'hachure', roughness })
    const first = geo(fill(0.1), { id: 'drag' })
    expect(geo(fill(0.1), { id: 'drag' })).toBe(first)
    geo(fill(0.2), { id: 'drag' })
    // the earlier roughness is no longer held: it is drawn again
    expect(geo(fill(0.1), { id: 'drag' })).not.toBe(first)
  })

  it('zigzag legs never cross a hole: rows that miss it are not joined across it', () => {
    const ring = 'M0 0L100 0L100 100L0 100Z M40 40L60 40L60 60L40 60Z'
    const g = geo(
      { style: 'zigzag', angle: 0, gap: 50, roughness: 0 },
      { id: 'holed', d: ring, evenOdd: true },
    )
    const inHole = pieces(g).some((p) =>
      p.some((r) => {
        for (let i = 0; i < r.length; i += 2)
          if (r[i]! > 41 && r[i]! < 59 && r[i + 1]! > 41 && r[i + 1]! < 59) return true
        return false
      }),
    )
    expect(inHole).toBe(false)
    // each row is still drawn, as a stroke of its own
    expect(pieces(g).length).toBe(2)
  })

  it('a zigzag leg through two corners of a hole is not drawn across it', () => {
    // the leg from the first row's left end to the second row's right end runs through the
    // hole's corners (32, 40) and (72, 60), and between them through the hole
    const holed = 'M0 0L104 0L104 100L0 100Z M32 40L60 38L72 60L44 62Z'
    const g = geo(
      { style: 'zigzag', angle: 0, gap: 50, width: 4, roughness: 0 },
      { id: 'corners', d: holed, evenOdd: true },
    )
    const hole: [number, number][] = [
      [32, 40],
      [60, 38],
      [72, 60],
      [44, 62],
    ]
    const inHole = (x: number, y: number) => {
      let inside = false
      for (let i = 0, j = hole.length - 1; i < hole.length; j = i++) {
        const [xi, yi] = hole[i]!
        const [xj, yj] = hole[j]!
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
      }
      return inside
    }
    const crossing = pieces(g).some((p) =>
      p.some((r) => {
        for (let i = 0; i < r.length; i += 2) if (inHole(r[i]!, r[i + 1]!)) return true
        return false
      }),
    )
    expect(crossing).toBe(false)
    expect(pieces(g).length).toBe(2)
  })

  it('a shape a little wider than the pen keeps its stroke', () => {
    const narrow = 'M0 0L3 0L3 40L0 40Z'
    const g = geo(
      { style: 'hachure', angle: 0, gap: 8, width: 2, roughness: 0 },
      { id: 'narrow', d: narrow },
    )
    expect(pieces(g).length).toBe(5)
  })

  it('a translucent rgb() ink is written as hex with its alpha, so every export reads it', () => {
    expect(sketchColor('rgba(255, 0, 0, 0.5)')).toBe('#ff000080')
    expect(sketchColor('red')).toBe('#ff0000')
  })

  it('a large shape stays within a sensible point count', () => {
    const big = 'M0 0L1000 0L1000 600L0 600Z'
    const g = geo({ style: 'cross-hatch', gap: 8 }, { d: big })
    expect(g.points).toBeLessThan(40_000)
  })
})
