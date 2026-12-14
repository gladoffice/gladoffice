// SPDX-License-Identifier: Apache-2.0
// docs/spec/image-editor.md, Brush engine: tips, grain, dynamics, presets
import { describe, expect, it } from 'vitest'
import { pressureCurve, pressureFromSpeed } from '../src/brush/curve'
import { drawPaper, drawTip } from '../src/brush/draw-media'
import { BRUSH_FIELDS, fieldValue } from '../src/brush/fields'
import { grainCoverage, sampleGrain, sampleTip, type GrayMap } from '../src/brush/grain'
import { isTipId } from '../src/brush/ids'
import { dabFlow, depositToward, inkAt, inkDeposit } from '../src/brush/ink'
import { BRUSH_PRESETS, PRESET_GROUPS } from '../src/brush/presets'
import { strokeCoverage } from '../src/brush/preview'
import { jitter, pickVariant } from '../src/brush/random'

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps)

/** every leaf of a nested values object, as dotted paths */
const leaves = (o: object, at = ''): [string, unknown][] =>
  Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === 'object' ? leaves(v, `${at}${k}.`) : [[`${at}${k}`, v] as [string, unknown]],
  )

/** the painted rows of column `x`, as [first, last] */
const rowsAt = (out: Float32Array, w: number, h: number, x: number, least = 0.05) => {
  const rows = Array.from({ length: h }, (_, y) => out[y * w + x]! > least)
  return [rows.indexOf(true), rows.lastIndexOf(true)]
}

describe('brush engine', () => {
  it('dabs fall at even steps along the way whatever the point density', () => {
    const values = { size: 12, flow: 40 }
    const sparse: [number, number, number][] = [
      [10, 10, 1],
      [110, 10, 1],
      [110, 60, 1],
    ]
    const dense: [number, number, number][] = []
    // the same way, in steps of 0.5 and 0.25 px
    for (let k = 0; k <= 200; k++) dense.push([10 + k / 2, 10, 1])
    for (let k = 1; k <= 200; k++) dense.push([110, 10 + k / 4, 1])
    const a = strokeCoverage(130, 80, values, sparse)
    const b = strokeCoverage(130, 80, values, dense)
    let most = 0
    for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i]! - b[i]!))
    expect(most).toBeLessThan(0.05)
  })

  it("a point's pressure scales the size from the smallest size up", () => {
    const line = (p: number): [number, number, number][] => [
      [10, 30, p],
      [90, 30, p],
    ]
    const width = (values: object, p: number) => {
      const [first, last] = rowsAt(strokeCoverage(100, 60, values, line(p)), 100, 60, 50)
      return last! - first! + 1
    }
    // the default size curve: linear from 20 %, as the brush was before presets
    expect(width({ size: 30, hardness: 100 }, 1)).toBeGreaterThanOrEqual(29)
    expect(width({ size: 30, hardness: 100 }, 0)).toBeLessThanOrEqual(8)
    expect(width({ size: 30, hardness: 100, dynamics: { sizeCurve: 'off' } }, 0)).toBe(
      width({ size: 30, hardness: 100 }, 1),
    )
  })

  it('a bitmap tip is empty outside its square', () => {
    const solid: GrayMap = { width: 2, height: 2, data: new Uint8Array([255, 255, 255, 255]) }
    expect(sampleTip(solid, 0, 0)).toBe(1)
    expect(sampleTip(solid, 1.1, 0)).toBe(0)
    expect(sampleTip(solid, 0, -1.01)).toBe(0)
  })

  it('a single point is one dab', () => {
    const out = strokeCoverage(40, 40, { size: 10, hardness: 100 }, [[20, 20, 1]])
    expect(out[20 * 40 + 20]).toBe(1)
    expect(out[20 * 40 + 30]).toBe(0)
  })

  it('the pressure shapes map pressure from the least value up', () => {
    expect(pressureCurve('off', 0.3, 0)).toBe(1)
    expect(pressureCurve('linear', 0, 0.4)).toBe(0.4)
    close(pressureCurve('linear', 0.5, 0.4), 0.7)
    // soft gives most at a light touch, firm only at a press
    expect(pressureCurve('soft', 0, 0.3)).toBeGreaterThan(0.4)
    expect(pressureCurve('firm', 0, 0.3)).toBeLessThan(0.1)
    for (const s of ['linear', 'soft', 'firm'] as const) {
      close(pressureCurve(s, 0.2, 0), 0.2)
      close(pressureCurve(s, 0.2, 1), 1)
    }
    // pressure from speed: still is full, a quick flick is none
    expect(pressureFromSpeed(0)).toBe(1)
    expect(pressureFromSpeed(1)).toBe(0.5)
    expect(pressureFromSpeed(9)).toBe(0)
  })

  it('the same seed and dab index give the same jitter', () => {
    const v = { scatter: 0.5, sizeJitter: 0.3, angleJitter: 20 }
    expect(jitter(7, 12, v)).toEqual(jitter(7, 12, v))
    expect(jitter(7, 12, v)).not.toEqual(jitter(8, 12, v))
    expect(jitter(7, 12, v)).not.toEqual(jitter(7, 13, v))
    for (let i = 0; i < 500; i++) {
      const j = jitter(1, i, v)
      expect(Math.hypot(j.dx, j.dy)).toBeLessThanOrEqual(0.5)
      expect(j.size).toBeGreaterThanOrEqual(0.7)
      expect(j.size).toBeLessThanOrEqual(1)
      expect(Math.abs(j.angle)).toBeLessThanOrEqual((20 * Math.PI) / 180)
    }
    expect(new Set(Array.from({ length: 60 }, (_, i) => pickVariant(1, i, 3)))).toEqual(
      new Set([0, 1, 2]),
    )
    expect(jitter(1, 5, {})).toEqual({ dx: 0, dy: 0, size: 1, angle: 0 })
  })

  it('the same seed paints the same scattered stroke, another seed another', () => {
    const values = { size: 10, dynamics: { scatter: 80, sizeJitter: 40 } }
    const points: [number, number, number][] = [
      [10, 30, 1],
      [110, 30, 1],
    ]
    const a = strokeCoverage(120, 60, values, points, { seed: 3 })
    expect(strokeCoverage(120, 60, values, points, { seed: 3 })).toEqual(a)
    expect(strokeCoverage(120, 60, values, points, { seed: 4 })).not.toEqual(a)
  })

  it('ink runs out after the same number of diameters at any size', () => {
    expect(inkAt(0, 10, 0.8, 0.5)).toBe(0.8)
    close(inkAt(200, 10, 1, 0.5), inkAt(2000, 100, 1, 0.5))
    expect(inkAt(200, 10, 1, 0.5)).toBeLessThan(inkAt(100, 10, 1, 0.5))
    expect(inkAt(5000, 10, 1, 0)).toBe(1)
  })

  it('a dry brush opens gaps where the mask is weak first', () => {
    // wet: the mask passes as it is, the tone full
    close(inkDeposit(0.3, 1), 0.3)
    close(inkDeposit(0.9, 1), 0.9)
    // dry: the weak hairs leave nothing while the strong ones still paint, paler
    expect(inkDeposit(0.3, 0.15)).toBe(0)
    expect(inkDeposit(0.95, 0.15)).toBeGreaterThan(0.2)
    // nothing under the dryness, a soft step above it
    expect(inkDeposit(0.75, 0.15)).toBe(0)
    expect(inkDeposit(0.82, 0.15)).toBeGreaterThan(0)
    expect(inkDeposit(0.82, 0.15)).toBeLessThan(inkDeposit(0.95, 0.15))
    // the tone pales with the dryness: at half dry, 70 %; an empty brush lays nothing
    close(inkDeposit(1, 0.375), 0.7)
    expect(inkDeposit(1, 0)).toBe(0)
  })

  it("flow builds up to the dab's coverage and never past it", () => {
    // flow 1: the most any dab gave, the brush's rule before flow
    expect(depositToward(0.2, 0.7, 1)).toBe(0.7)
    expect(depositToward(0.9, 0.3, 1)).toBe(0.9)
    // flow 0.5: half the way up each dab, converging on the ceiling, a gap staying a gap
    let c = 0
    for (let i = 0; i < 3; i++) c = depositToward(c, 0.8, 0.5)
    close(c, 0.7)
    for (let i = 0; i < 40; i++) c = depositToward(c, 0.8, 0.5)
    close(c, 0.8)
    expect(depositToward(0.8, 0.1, 0.5)).toBe(0.8)
    // the flow per quarter of the size, shared out among closer dabs
    expect(dabFlow(1, 0.04)).toBe(1)
    close(dabFlow(0.3, 0.25), 0.3)
    close(1 - (1 - dabFlow(0.3, 0.05)) ** 5, 0.3)
  })

  it('a low flow stroke builds up where it crosses itself, never past the opacity', () => {
    const values = { size: 16, flow: 30, opacity: 80 }
    const once = strokeCoverage(60, 60, values, [
      [5, 30, 1],
      [55, 30, 1],
    ])
    const twice = strokeCoverage(
      60,
      60,
      values,
      [
        [30, 5, 1],
        [30, 55, 1],
      ],
      {},
    )
    const centre = 30 * 60 + 30
    expect(once[centre]!).toBeLessThan(0.6)
    // the second stroke is a stroke of its own: each stays under its opacity
    expect(Math.max(once[centre]!, twice[centre]!)).toBeLessThanOrEqual(0.8 + 1 / 255)
  })

  it('grain belongs to the canvas: overlapping strokes sample the same value', () => {
    const g: GrayMap = { width: 4, height: 4, data: new Uint8Array(16).map((_, i) => i * 16) }
    // pixel centres at scale 1 are the texels; nothing but the place matters
    close(sampleGrain(g, 1.5, 2.5, 1), ((2 * 4 + 1) * 16) / 255)
    // it wraps: a tile further is the same value
    close(sampleGrain(g, 1.5, 2.5, 1), sampleGrain(g, 5.5, -1.5, 1))
    close(sampleGrain(g, 3, 5, 2), sampleGrain(g, 3 + 8, 5 + 8, 2))
    // two strokes over the same pixels of a paper see the same tooth
    const paper = drawPaper('pastel')
    const values = { size: 20, texture: { grain: 80 } }
    const a = strokeCoverage(
      60,
      60,
      values,
      [
        [0, 30, 1],
        [60, 30, 1],
      ],
      { paper },
    )
    const b = strokeCoverage(
      60,
      60,
      values,
      [
        [30, 0, 1],
        [30, 60, 1],
      ],
      { paper },
    )
    expect(a[30 * 60 + 30]).toBeCloseTo(b[30 * 60 + 30]!, 6)
  })

  it('grain empties the valleys at full amount', () => {
    expect(grainCoverage(1, 0, 1)).toBe(0)
    expect(grainCoverage(1, 1, 1)).toBe(1)
    close(grainCoverage(0.8, 0.5, 0.4), 0.6)
    expect(grainCoverage(0.1, 0.2, 1)).toBe(0)
    expect(grainCoverage(0.7, 0, 0)).toBe(0.7)
  })

  it('every preset names only known fields within their ranges', () => {
    expect(BRUSH_PRESETS.map((p) => p.id)).toEqual([
      'round',
      'soft-round',
      'airbrush',
      'xieyi',
      'gongbi-line',
      'flying-white',
      'ink-wash',
      'splashed-ink',
      'flat-oil',
      'bristle-oil',
      'palette-knife',
      'round-wash',
      'flat-wash',
      'wet-on-wet',
      'granulating-wash',
      'gouache',
      'graphite-pencil',
      'charcoal',
      'chalk',
      'soft-pastel',
      'ink-pen',
      'calligraphy-pen',
      'marker',
    ])
    expect([...new Set(BRUSH_PRESETS.map((p) => p.group))]).toEqual([...PRESET_GROUPS])
    // Round is the brush before presets
    expect(BRUSH_PRESETS[0]!.values).toEqual({})
    expect(fieldValue({}, 'hardness')).toBe(70)
    for (const p of BRUSH_PRESETS)
      for (const [path, value] of leaves(p.values)) {
        // batch 3's wet fields are checked by its own table
        if (path.startsWith('wet.')) continue
        const field = BRUSH_FIELDS.find((f) => f.path === path)
        expect(field, `${p.id}: ${path}`).toBeDefined()
        // the paper is the picture's, never a preset's
        expect(path, p.id).not.toBe('texture.paper')
        // a preset names only what it changes
        expect(value, `${p.id}: ${path}`).not.toBe(field!.default)
        if (field!.type === 'number') {
          expect(value, `${p.id}: ${path}`).toBeGreaterThanOrEqual(field!.min)
          expect(value, `${p.id}: ${path}`).toBeLessThanOrEqual(field!.max)
        } else if (field!.type === 'enum')
          expect(field!.values, `${p.id}: ${path}`).toContain(value)
        else expect(typeof value).toBe('boolean')
      }
    expect(new Set(BRUSH_FIELDS.map((f) => f.path)).size).toBe(BRUSH_FIELDS.length)
  })

  it('every preset paints a stroke that differs from Round', () => {
    const points: [number, number, number][] = Array.from({ length: 21 }, (_, k) => [
      20 + k * 8,
      40 + Math.sin(k / 3) * 12,
      0.3 + 0.7 * Math.sin((k / 20) * Math.PI),
    ])
    const paint = (values: object) => {
      const tip = fieldValue(values, 'tip.shape')
      const tipMaps = isTipId(tip) ? drawTip(tip) : null
      return strokeCoverage(200, 80, { ...values, size: 20 }, points, {
        tipMaps,
        paper: drawPaper('watercolour'),
      })
    }
    const round = paint({})
    for (const p of BRUSH_PRESETS.slice(1)) expect(paint(p.values), p.id).not.toEqual(round)
  })

  it('a round brush runs dry with its ink load and depletion', () => {
    const points: [number, number, number][] = [
      [10, 20, 1],
      [190, 20, 1],
    ]
    const full = strokeCoverage(200, 40, { size: 10 }, points)
    const dry = strokeCoverage(200, 40, { size: 10, ink: { load: 1, depletion: 100 } }, points)
    const sum = (a: Float32Array) => a.reduce((s, v) => s + v, 0)
    expect(sum(dry)).toBeLessThan(0.5 * sum(full))
  })

  it('a click with a bristle brush paints its print', () => {
    // (a tapered preset's click is its taper's point, as batch 1's tapered Round)
    for (const id of ['flat-oil', 'bristle-oil']) {
      const values = BRUSH_PRESETS.find((p) => p.id === id)!.values
      const tip = fieldValue(values, 'tip.shape')
      const out = strokeCoverage(80, 80, { ...values, size: 30 }, [[40, 40, 1]], {
        tipMaps: isTipId(tip) ? drawTip(tip) : null,
      })
      expect(out.filter((v) => v > 0.1).length, id).toBeGreaterThan(50)
    }
    // a hairy tip that does not follow the stroke: its press is not yet a stroke's ramped start
    for (const tip of ['bristle-round', 'bristle-split', 'bristle-flat'] as const) {
      const out = strokeCoverage(80, 80, { size: 30, tip: { shape: tip } }, [[40, 40, 1]], {
        tipMaps: drawTip(tip),
      })
      expect(out.filter((v) => v > 0.1).length, tip).toBeGreaterThan(50)
    }
  })

  it('a flying-white stroke breaks up along its length as the ink runs out', () => {
    const w = 800
    const values = BRUSH_PRESETS.find((p) => p.id === 'flying-white')!.values
    const size = values.size!
    const out = strokeCoverage(
      w,
      80,
      values,
      [
        [30, 40, 1],
        [770, 40, 1],
      ],
      { tipMaps: drawTip('bristle-split'), paper: drawPaper('smooth') },
    )
    const col = (x: number, least: number) =>
      Array.from({ length: size - 8 }, (_, j) => out[(40 - size / 2 + 4 + j) * w + x]! > least)
    // wet at the start: most of the width reaches the paper
    const start = col(90, 0.15)
    expect(start.filter(Boolean).length).toBeGreaterThan(0.8 * start.length)
    // dry at the end: paint and white gaps across the width
    const end = col(680, 0.3)
    const painted = end.filter(Boolean).length
    expect(painted).toBeGreaterThan(0.1 * end.length)
    expect(painted).toBeLessThan(0.85 * end.length)
    // the gaps run along the stroke: a hair's track stays painted or white for a while
    const next = col(690, 0.3)
    expect(end.filter((v, j) => v === next[j]).length).toBeGreaterThan(0.75 * end.length)
  })
})
