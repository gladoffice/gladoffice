// SPDX-License-Identifier: Apache-2.0
// Sharp corners after the curve tracer (docs/spec/svg-editor.md, Trace image).
import { describe, expect, it } from 'vitest'
import { sharpenCorners } from '../src/corners'
import { mae } from '../src/metrics'
import { autoSettings, tracePicture } from '../src/pipeline'
import { rasterize } from '../src/raster'
import type { SubPath } from '../src/types'
import { testCore } from './core'
import { GLYPH_NAMES, cornerError, dot, glyph, ring, ringError, roundedBox } from './glyphs'

/** a circle of `n` cubic arcs */
function circle(cx: number, cy: number, r: number, n: number): SubPath {
  const k = (4 / 3) * Math.tan(Math.PI / (2 * n))
  const p = (a: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const
  const path: SubPath = [{ type: 'M', x: p(0)[0], y: p(0)[1] }]
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n
    const b = (2 * Math.PI * (i + 1)) / n
    const [x0, y0] = p(a)
    const [x3, y3] = p(b)
    path.push({
      type: 'C',
      x1: x0 - k * r * Math.sin(a),
      y1: y0 + k * r * Math.cos(a),
      x2: x3 + k * r * Math.sin(b),
      y2: y3 - k * r * Math.cos(b),
      x: x3,
      y: y3,
    })
  }
  path.push({ type: 'Z' })
  return path
}

const vertices = (path: SubPath) =>
  path.flatMap((c) => (c.type === 'Z' ? [] : [[c.x, c.y] as [number, number]]))

describe('the corner pass', () => {
  it('a rounded corner between two curves becomes the crossing of their sides', () => {
    // a stem up and a top side to the right, the corner at (0, 0) folded into both curves
    const path: SubPath = [
      { type: 'M', x: 0, y: 20 },
      { type: 'C', x1: 0, y1: 14, x2: -0.2, y2: 2, x: 0.6, y: 0.6 },
      { type: 'C', x1: 2, y1: -0.1, x2: 14, y2: 0, x: 20, y: 0 },
      { type: 'L', x: 20, y: 20 },
      { type: 'Z' },
    ]
    // the sides as the traced curves give them, so within a little of the drawn corner
    const sharp = vertices(sharpenCorners(path))
    expect(sharp.some(([x, y]) => Math.hypot(x, y) < 0.35)).toBe(true)
    expect(sharp.some(([x, y]) => x === 0.6 && y === 0.6)).toBe(false)
  })

  it('a curve that rounds a corner on its own becomes the two sides', () => {
    const path: SubPath = [
      { type: 'M', x: 0, y: 10 },
      { type: 'C', x1: 0, y1: -1, x2: -1, y2: 0, x: 10, y: 0 },
      { type: 'L', x: 10, y: 10 },
      { type: 'Z' },
    ]
    const sharp = sharpenCorners(path)
    expect(sharp.filter((c) => c.type === 'C')).toEqual([])
    expect(vertices(sharp).some(([x, y]) => Math.hypot(x, y) < 0.05)).toBe(true)
  })

  it('a circle, a small dot and an open path keep their curves', () => {
    for (const [r, n] of [
      [40, 4],
      [3, 4],
      [6, 8],
      [1.5, 8],
    ] as const) {
      const round = circle(50, 50, r, n)
      expect(sharpenCorners(round), `r ${r}, ${n} arcs`).toEqual(round)
    }
    const open: SubPath = [
      { type: 'M', x: 0, y: 10 },
      { type: 'C', x1: 0, y1: -1, x2: -1, y2: 0, x: 10, y: 0 },
    ]
    expect(sharpenCorners(open)).toEqual(open)
  })
})

describe('glyph corners through the whole trace', () => {
  // before the corner pass: rounding 0.61, 0.46 and 0.45 px; glyph MAE 2.80, 1.59 and 0.79
  const LIMITS = { 24: [0.52, 2.8], 48: [0.36, 1.6], 96: [0.3, 0.79] } as const

  it("a glyph's right-angle corners trace sharp at three sizes, Latin and CJK", async () => {
    const core = await testCore()
    for (const [em, [rounding, error]] of Object.entries(LIMITS)) {
      let round = 0
      let meanError = 0
      for (const name of GLYPH_NAMES) {
        const { picture, corners } = glyph(name, Number(em))
        const result = await tracePicture(core, picture, autoSettings(picture))
        round += cornerError(result, corners).round / GLYPH_NAMES.length
        meanError +=
          mae(picture, rasterize(result, picture.width, picture.height)) / GLYPH_NAMES.length
      }
      expect(round, `em ${em}: rounding`).toBeLessThan(rounding)
      expect(meanError, `em ${em}: MAE`).toBeLessThanOrEqual(error)
    }
  })

  it('a traced full stop keeps its curves', async () => {
    const core = await testCore()
    for (const diameter of [4, 5, 6]) {
      const picture = dot(diameter)
      const result = await tracePicture(core, picture, autoSettings(picture))
      const ink = result.shapes.filter((s) => result.palette[s.color]![0] < 100)
      const curves = ink.flatMap((s) => s.subpaths.flat()).filter((c) => c.type === 'C')
      expect(ink.length, `${diameter} px`).toBeGreaterThan(0)
      expect(
        ink.every((s) => s.shape) || curves.length > 0,
        `${diameter} px: ${JSON.stringify(ink.map((s) => s.shape ?? s.subpaths))}`,
      ).toBe(true)
    }
  })

  it('a rounded rectangle of a 2 px radius keeps its rounding', async () => {
    const core = await testCore()
    const picture = roundedBox(2)
    const result = await tracePicture(core, picture, autoSettings(picture))
    const rect = result.shapes.find((s) => result.palette[s.color]![0] < 100)?.shape
    expect(rect?.type === 'rect' ? rect.r : 0).toBeGreaterThan(0.5)
  })

  it('a ring traces as true to its circles with the corner pass', async () => {
    const core = await testCore()
    for (const em of [24, 48, 96]) {
      const o = ring(em)
      const result = await tracePicture(core, o.picture, autoSettings(o.picture))
      expect(ringError(result, o.ring!), `em ${em}`).toBeLessThanOrEqual(0.5)
    }
  })
})
