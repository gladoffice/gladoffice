// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { expectBudget } from '../../../../tools/testing/perf-gate.mjs'
import {
  LAYERED_STROKE_KINDS,
  STROKE_KINDS,
  type ArtboardDocument,
  type CanvasElement,
  type StrokeKind,
} from '../types'
import { pageToSvg } from '../export/svg'
import fixture from './fixtures/drawn-lines.json'
import realFixture from './fixtures/drawn-real-lines.json'
import {
  DRAWN_DEFAULTS,
  clearDrawnCache,
  drawnGeometry,
  drawnSvg,
  simplifyDrawn,
  type DrawnGeometry,
  type DrawnStroke,
} from './drawn'

/** the seven plain kinds (the layered ones: drawnReal.test.ts) */
const PLAIN = STROKE_KINDS.filter((k) => !(LAYERED_STROKE_KINDS as readonly string[]).includes(k))

/** every layer's pieces, and their path data */
const pieces = (g: DrawnGeometry) => g.layers.flatMap((l) => l.pieces)
const paths = (g: DrawnGeometry) => g.layers.flatMap((l) => l.paths)

const line = (over: Partial<DrawnStroke> = {}): DrawnStroke => ({
  id: 'el-1',
  kind: 'hand-drawn',
  width: 4,
  d: 'M0 50L400 50',
  ...over,
})

/** every ring's signed area, summed per piece and made positive: the inked area */
function inked(g: DrawnGeometry): number {
  let total = 0
  for (const piece of pieces(g)) {
    let sum = 0
    for (const ring of piece) {
      let a = 0
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length
        a += ring[i]! * ring[j + 1]! - ring[j]! * ring[i + 1]!
      }
      sum += a / 2
    }
    total += Math.abs(sum)
  }
  return total
}

function bounds(g: DrawnGeometry) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const piece of pieces(g))
    for (const ring of piece)
      for (let i = 0; i < ring.length; i += 2) {
        x0 = Math.min(x0, ring[i]!)
        x1 = Math.max(x1, ring[i]!)
        y0 = Math.min(y0, ring[i + 1]!)
        y1 = Math.max(y1, ring[i + 1]!)
      }
  return { x0, y0, x1, y1 }
}

/** the vertical extent of the ink between x0 and x1 (a horizontal line) */
function thickness(g: DrawnGeometry, x0: number, x1: number): number {
  let [lo, hi] = [Infinity, -Infinity]
  for (const piece of pieces(g))
    for (const ring of piece)
      for (let i = 0; i < ring.length; i += 2)
        if (ring[i]! >= x0 && ring[i]! <= x1) {
          lo = Math.min(lo, ring[i + 1]!)
          hi = Math.max(hi, ring[i + 1]!)
        }
  return hi - lo
}

const ELLIPSE = 'M200 0A200 100 0 1 1 199.99 0Z'
const PATHS: Record<string, { d: string; length: number }> = {
  line: { d: 'M0 50L400 50', length: 400 },
  rect: { d: 'M0 0H300V200H0Z', length: 1000 },
  ellipse: { d: ELLIPSE, length: 970 },
  'open path': { d: 'M0 100C80 0 160 0 200 100S320 200 400 100', length: 520 },
}

describe('drawn lines', () => {
  it('drawn geometry is the same for the same element id', () => {
    for (const kind of STROKE_KINDS) {
      clearDrawnCache()
      const a = drawnGeometry(line({ kind }))
      clearDrawnCache()
      const b = drawnGeometry(line({ kind }))
      expect(a).not.toBe(b)
      expect(paths(b)).toEqual(paths(a))
      expect(drawnSvg(b, '#123456')).toBe(drawnSvg(a, '#123456'))
    }
  })

  it('drawn geometry differs between element ids', () => {
    for (const kind of PLAIN)
      expect(paths(drawnGeometry(line({ kind, id: 'b' })))).not.toEqual(
        paths(drawnGeometry(line({ kind, id: 'a' }))),
      )
  })

  it('a two-pass hand-drawn line draws its first pass as one pass does, and a second pass', () => {
    for (const d of ['M0 50L400 50', 'M10 10L200 10L200 120L10 120Z']) {
      const once = paths(drawnGeometry(line({ d })))
      const twice = paths(drawnGeometry(line({ d, passes: 2 })))
      expect(twice.slice(0, once.length)).toEqual(once)
      expect(twice.length).toBeGreaterThan(once.length)
      // the second pass wanders its own way
      expect(twice.slice(once.length)).not.toEqual(once)
    }
    // other kinds ignore it
    expect(paths(drawnGeometry(line({ kind: 'chalk', passes: 2 })))).toEqual(
      paths(drawnGeometry(line({ kind: 'chalk' }))),
    )
  })

  it('every drawn kind draws lines, rects, ellipses and open paths at 1 to 12 px', () => {
    for (const kind of PLAIN)
      for (const [name, { d, length }] of Object.entries(PATHS))
        for (const width of [1, 2, 4, 8, 12]) {
          const g = drawnGeometry({ id: `${kind}-${name}`, kind, width, d })
          const where = `${kind} ${name} ${width}px`
          expect(pieces(g).length, where).toBeGreaterThan(0)
          expect(
            paths(g).every((p) => /^M[-\d. LZM]+Z$/.test(p)),
            where,
          ).toBe(true)
          expect(pieces(g).flat(2).every(Number.isFinite), where).toBe(true)
          // the ink covers about the line's length times its width
          const ratio = inked(g) / (length * width)
          expect(ratio, where).toBeGreaterThan(0.25)
          expect(ratio, where).toBeLessThan(2)
          // and stays near the path
          const box = bounds(g)
          const reach = width * 1.5 + 8
          expect(box.x0, where).toBeGreaterThan(-reach)
          expect(box.y0, where).toBeGreaterThan(-reach)
          expect(box.x1, where).toBeLessThan(400 + reach)
          expect(box.y1, where).toBeLessThan(200 + reach)
        }
  })

  it('stitch segment sets the stitch length and 0 draws a continuous thread', () => {
    const params = { ...DRAWN_DEFAULTS.stitch, segment: 0.5 }
    // stitches of 4 × (1 + 5.5) = 26 px with gaps of about two thirds of that
    const stitches = drawnGeometry(line({ kind: 'stitch', params }))
    const count = pieces(stitches).flat().length
    expect(count).toBeGreaterThan(400 / 26 / 1.9)
    expect(count).toBeLessThan(400 / 26 / 1.4 + 2)
    const longer = drawnGeometry(line({ kind: 'stitch', params: { ...params, segment: 1 } }))
    expect(pieces(longer).flat().length).toBeLessThan(count)
    const thread = drawnGeometry(line({ kind: 'stitch', params: { ...params, segment: 0 } }))
    expect(pieces(thread).flat()).toHaveLength(1)
  })

  it('taper narrows brush ends', () => {
    const params = { ...DRAWN_DEFAULTS.brush, pressure: 0, taper: 1 }
    const g = drawnGeometry(line({ kind: 'brush', width: 12, params }))
    const middle = thickness(g, 180, 220)
    expect(middle).toBeGreaterThan(10)
    expect(thickness(g, 396, 402)).toBeLessThan(middle / 3)
    expect(thickness(g, -2, 4)).toBeLessThan(middle / 3)
    const blunt = drawnGeometry(line({ kind: 'brush', width: 12, params: { ...params, taper: 0 } }))
    expect(thickness(blunt, 390, 400)).toBeGreaterThan(middle * 0.7)
  })

  it('dashed drawn lines are cut into dashes', () => {
    // dashes of 3w + 4 = 16 with gaps of 2w + 3 = 11: 15 of them on 400 px
    for (const kind of ['hand-drawn', 'brush', 'woodcut'] as StrokeKind[]) {
      const g = drawnGeometry(
        line({ kind, dash: 'dashed', params: { ...DRAWN_DEFAULTS[kind], grain: 0 } }),
      )
      expect(pieces(g).flat().length, kind).toBeGreaterThanOrEqual(14)
      expect(pieces(g).flat().length, kind).toBeLessThanOrEqual(16)
    }
    const dots = drawnGeometry(line({ kind: 'hand-drawn', dash: 'dotted' }))
    // dots of diameter 4 every 11 px
    expect(pieces(dots).flat().length).toBeGreaterThanOrEqual(35)
    expect(inked(dots)).toBeLessThan(37 * Math.PI * 2.4 * 2.4)
  })

  it('drawn compound lines draw one stroke per band', () => {
    const flat = { wobble: 0, pressure: 0, grain: 0, taper: 0, segment: 0 }
    const one = drawnGeometry(line({ width: 12, params: flat }))
    const dbl = drawnGeometry(line({ width: 12, params: flat, compound: 'dbl' }))
    const tri = drawnGeometry(line({ width: 12, params: flat, compound: 'tri' }))
    expect(pieces(dbl)).toHaveLength(pieces(one).length * 2)
    expect(pieces(tri)).toHaveLength(pieces(one).length * 3)
    // the bands keep two thirds (double) and three fifths (triple) of the ink
    expect(inked(dbl) / inked(one)).toBeCloseTo(2 / 3, 1)
    expect(inked(tri) / inked(one)).toBeCloseTo(3 / 5, 1)
    // nothing on the centre line of a double
    expect(drawnSvg(dbl, '#000')).not.toBe(drawnSvg(one, '#000'))
    for (const ring of pieces(dbl).flat())
      for (let i = 1; i < ring.length; i += 2) expect(Math.abs(ring[i]! - 50)).toBeGreaterThan(1.5)
  })

  it('crayon is translucent, the others opaque', () => {
    for (const kind of PLAIN)
      expect(drawnGeometry(line({ kind })).opacity).toBe(kind === 'crayon' ? 0.85 : 1)
    expect(drawnSvg(drawnGeometry(line({ kind: 'crayon' })), '#ff0000')).toMatch(
      /^<g fill="#ff0000" opacity="0.85">(<path d="[^"]+"\/>)+<\/g>$/,
    )
    // markup goes through {@html}: the colour cannot break out
    expect(drawnSvg(drawnGeometry(line()), '"><script>')).not.toContain('<script>')
  })

  it('drawn geometry is cached per element', () => {
    clearDrawnCache()
    const a = drawnGeometry(line({ kind: 'chalk' }))
    expect(drawnGeometry(line({ kind: 'chalk' }))).toBe(a)
    expect(drawnGeometry(line({ kind: 'chalk', width: 5 }))).not.toBe(a)
    expect(drawnGeometry(line({ kind: 'chalk', d: 'M0 50L401 50' }))).not.toBe(a)
    expect(
      drawnGeometry(line({ kind: 'chalk', params: { ...DRAWN_DEFAULTS.chalk, grain: 0.1 } })),
    ).not.toBe(a)
  })

  it('200 drawn lines generate within budget', () => {
    clearDrawnCache()
    const start = performance.now()
    for (let i = 0; i < 200; i++)
      drawnGeometry({
        id: `l${i}`,
        kind: PLAIN[i % PLAIN.length]!,
        width: 1 + (i % 12),
        d: `M0 ${i * 5}L${600 + (i % 7) * 50} ${i * 5}`,
      })
    const took = performance.now() - start
    // a single frame's work on a fast machine; generous for CI
    expectBudget(expect, '200 drawn lines, ms', took, 1500)
    const again = performance.now()
    for (let i = 0; i < 200; i++)
      drawnGeometry({
        id: `l${i}`,
        kind: PLAIN[i % PLAIN.length]!,
        width: 1 + (i % 12),
        d: `M0 ${i * 5}L${600 + (i % 7) * 50} ${i * 5}`,
      })
    expect(performance.now() - again).toBeLessThan(took / 5 + 5)
  })

  it('simplifies a drawing to a point budget', () => {
    const g = drawnGeometry({ id: 'big', kind: 'chalk', width: 12, d: PATHS.ellipse!.d })
    expect(g.points).toBeGreaterThan(500)
    const small = simplifyDrawn(g, 500)
    expect(small.points).toBeLessThanOrEqual(500)
    expect(inked(small) / inked(g)).toBeGreaterThan(0.8)
    expect(simplifyDrawn(g, g.points)).toBe(g)
  })

  it('the visual fixture draws every kind on lines and outlines', () => {
    // fixtures/drawn-lines.json: every kind × widths, rect, ellipse, open path, dashes,
    // double, low and high parameters (rendered and looked at, 2026-10-20)
    const doc = fixture as unknown as ArtboardDocument
    const els = doc.pages[0]!.elements.filter((e: CanvasElement) => e.type !== 'text')
    const kinds = new Set(els.map((e) => (e as { strokeKind?: StrokeKind }).strokeKind))
    expect([...kinds].sort()).toEqual([...PLAIN].sort())
    const svg = pageToSvg(doc, 0)
    for (const el of els)
      expect(svg, el.id).toMatch(new RegExp(`data-el-id="${el.id}"[^]*?<g fill="`))
  })

  it('the realistic fixture draws every layered kind on lines, outlines, turned and flipped', () => {
    // fixtures/drawn-real-lines.json: each realistic kind at four widths, a rounded rect,
    // a turned and flipped ellipse and a turned line with an arrowhead
    const doc = realFixture as unknown as ArtboardDocument
    const els = doc.pages[0]!.elements.filter((e: CanvasElement) => e.type !== 'text')
    const kinds = new Set(els.map((e) => (e as { strokeKind?: StrokeKind }).strokeKind))
    expect([...kinds].sort()).toEqual([...LAYERED_STROKE_KINDS].sort())
    const svg = pageToSvg(doc, 0)
    for (const el of els)
      expect(svg, el.id).toMatch(new RegExp(`data-el-id="${el.id}"[^]*?<g data-layers="`))
  })
})
