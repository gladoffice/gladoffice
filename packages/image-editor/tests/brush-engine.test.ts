// SPDX-License-Identifier: Apache-2.0
// docs/spec/image-editor.md, Brush engine: tips, grain, dynamics, presets
import { describe, expect, it } from 'vitest'
import { pressureCurve, pressureFromSpeed } from '../src/brush/curve'
import { BRUSH_FIELDS, fieldValue } from '../src/brush/fields'
import { grainCoverage, sampleGrain, sampleTip, type GrayMap } from '../src/brush/grain'
import { dabFlow, depositToward, inkAt, inkDeposit } from '../src/brush/ink'
import { BRUSH_PRESETS, PRESET_GROUPS } from '../src/brush/presets'
import { jitter, pickVariant } from '../src/brush/random'
import { resample, Resampler, type StrokePoint } from '../src/brush/resample'
import { drawPaper, drawTip } from '../scripts/brush-media/generate'
import { paintStroke } from '../scripts/brush-media/stamp'

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps)

/** every leaf of a nested values object, as dotted paths */
const leaves = (o: object, at = ''): [string, unknown][] =>
  Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === 'object' ? leaves(v, `${at}${k}.`) : [[`${at}${k}`, v] as [string, unknown]],
  )

describe('brush engine', () => {
  it('resampling puts dabs at even steps whatever the point density', () => {
    const sparse: StrokePoint[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
    ]
    const dense: StrokePoint[] = []
    for (let x = 0; x <= 100; x += 0.7) dense.push({ x, y: 0 })
    dense.push({ x: 100, y: 0 })
    for (let y = 0.3; y <= 50; y += 0.3) dense.push({ x: 100, y })
    dense.push({ x: 100, y: 50 })
    const a = resample(sparse, () => 5)
    const b = resample(dense, () => 5)
    expect(a.length).toBe(31)
    expect(b.length).toBe(a.length)
    for (let i = 0; i < a.length; i++) {
      close(a[i]!.distance, i * 5)
      close(a[i]!.x, b[i]!.x)
      close(a[i]!.y, b[i]!.y)
    }
    // the step may depend on the dab: a share of a pressure-scaled size
    const p = resample(
      [
        { x: 0, y: 0, pressure: 0.2 },
        { x: 100, y: 0, pressure: 1 },
      ],
      (s) => 4 + 16 * s.pressure,
    )
    for (let i = 1; i < p.length; i++)
      close(p[i]!.distance - p[i - 1]!.distance, 4 + 16 * p[i - 1]!.pressure)
    // point by point (a pointer) gives the same dabs as the whole list (an agent)
    const live = new Resampler(() => 5)
    expect([...sparse.flatMap((pt) => live.push(pt)), ...live.end()]).toEqual(a)
  })

  it('resampling interpolates pressure and time and gives direction and speed', () => {
    const dabs = resample(
      [
        { x: 0, y: 0, pressure: 0, time: 0 },
        { x: 0, y: 10, pressure: 1, time: 20 },
      ],
      () => 2.5,
    )
    expect(dabs.map((d) => d.pressure)).toEqual([0, 0.25, 0.5, 0.75, 1])
    expect(dabs.map((d) => d.time)).toEqual([0, 5, 10, 15, 20])
    for (const d of dabs) {
      close(d.direction, Math.PI / 2)
      close(d.speed, 0.5)
    }
    const plain = resample(
      [
        { x: 0, y: 0 },
        { x: -10, y: 0 },
      ],
      () => 5,
    )
    expect(plain.map((d) => d.pressure)).toEqual([1, 1, 1])
    expect(plain.every((d) => d.speed === 0 && d.time === 0)).toBe(true)
    close(Math.abs(plain[0]!.direction), Math.PI)
  })

  it('a pen held still moves on in pressure and time', () => {
    const dabs = resample(
      [
        { x: 0, y: 0, pressure: 0.2, time: 0 },
        { x: 0, y: 0, pressure: 1, time: 100 },
        { x: 10, y: 0, pressure: 1, time: 110 },
      ],
      () => 5,
    )
    expect(dabs.map((d) => d.pressure)).toEqual([1, 1, 1])
    expect(dabs[0]!.time).toBe(100)
    close(dabs[0]!.speed, 1)
  })

  it('a bitmap tip is empty outside its square', () => {
    const solid: GrayMap = { width: 2, height: 2, data: new Uint8Array([255, 255, 255, 255]) }
    expect(sampleTip(solid, 0, 0)).toBe(1)
    expect(sampleTip(solid, 1.1, 0)).toBe(0)
    expect(sampleTip(solid, 0, -1.01)).toBe(0)
  })

  it('a single point is one dab', () => {
    expect(resample([{ x: 3, y: 4, pressure: 0.5 }], () => 1)).toEqual([
      { x: 3, y: 4, pressure: 0.5, time: 0, distance: 0, direction: 0, speed: 0 },
    ])
    expect(
      resample(
        [
          { x: 3, y: 4 },
          { x: 3, y: 4 },
        ],
        () => 1,
      ),
    ).toHaveLength(1)
    expect(resample([], () => 1)).toEqual([])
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
    const a = paintStroke(
      60,
      60,
      [
        { x: 0, y: 30 },
        { x: 60, y: 30 },
      ],
      values,
      null,
      paper,
    )
    const b = paintStroke(
      60,
      60,
      [
        { x: 30, y: 0 },
        { x: 30, y: 60 },
      ],
      values,
      null,
      paper,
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
        const field = BRUSH_FIELDS.find((f) => f.path === path)
        expect(field, `${p.id}: ${path}`).toBeDefined()
        // the paper is the picture's, never a preset's
        expect(path, p.id).not.toBe('texture.paper')
        // a preset names only what it changes
        expect(value, `${p.id}: ${path}`).not.toBe(field!.default)
        if (field!.kind === 'number') {
          expect(value, `${p.id}: ${path}`).toBeGreaterThanOrEqual(field!.min)
          expect(value, `${p.id}: ${path}`).toBeLessThanOrEqual(field!.max)
        } else if (field!.kind === 'enum')
          expect(field!.values, `${p.id}: ${path}`).toContain(value)
        else expect(typeof value).toBe('boolean')
      }
    expect(new Set(BRUSH_FIELDS.map((f) => f.path)).size).toBe(BRUSH_FIELDS.length)
  })

  it('a flying-white stroke ends in long streaks along its direction', () => {
    const w = 800
    const values = BRUSH_PRESETS.find((p) => p.id === 'flying-white')!.values
    const size = values.size!
    const out = paintStroke(
      w,
      80,
      [
        { x: 30, y: 40 },
        { x: 770, y: 40 },
      ],
      values,
      drawTip('bristle-split'),
      drawPaper('smooth'),
    )
    // the start is wet and solid; the end has gaps that run along x: down a column at the
    // end, painted and empty rows alternate, and each row stays as it is along the stroke
    const col = (x: number, least: number) =>
      Array.from({ length: size - 8 }, (_, j) => out[(40 - size / 2 + 4 + j) * w + x]! > least)
    // wet, even the ink between the clumps reaches the paper
    const start = col(90, 0.15)
    expect(start.filter(Boolean).length).toBeGreaterThan(0.9 * start.length)
    const end = col(700, 0.3)
    const painted = end.filter(Boolean).length
    expect(painted).toBeGreaterThan(0.2 * end.length)
    expect(painted).toBeLessThan(0.8 * end.length)
    const next = col(720, 0.3)
    expect(end.filter((v, j) => v === next[j]).length).toBeGreaterThan(0.85 * end.length)
  })
})
