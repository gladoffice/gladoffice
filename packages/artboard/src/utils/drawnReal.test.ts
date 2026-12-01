// SPDX-License-Identifier: Apache-2.0
// The realistic drawn kinds (docs/spec/editors.md, Drawn and compound lines).
import { describe, expect, it } from 'vitest'
import { LAYERED_STROKE_KINDS, type LayeredStrokeKind } from '../types'
import {
  DRAWN_DEFAULTS,
  DRAWN_FOOTPRINT,
  clearDrawnCache,
  drawnGeometry,
  drawnSvg,
  drawnToneColor,
  simplifyDrawn,
  type DrawnLayer,
} from './drawn'
import { dropped } from './drawnReal'

const ELLIPSE = 'M200 0A200 100 0 1 1 199.99 0Z'
const PATHS: Record<string, string> = {
  line: 'M0 100L400 100',
  curve: 'M0 100C80 0 160 0 200 100S320 200 400 100',
  rect: 'M0 0H400V200H0Z',
  ellipse: ELLIPSE,
}

const translucent = (l: DrawnLayer) => l.alpha < 1

/** the box of every point */
function bounds(pieces: number[][][]) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const piece of pieces)
    for (const ring of piece)
      for (let i = 0; i < ring.length; i += 2) {
        x0 = Math.min(x0, ring[i]!)
        x1 = Math.max(x1, ring[i]!)
        y0 = Math.min(y0, ring[i + 1]!)
        y1 = Math.max(y1, ring[i + 1]!)
      }
  return { x0, y0, x1, y1 }
}

/** the area-weighted centre of the rings (each ring counted by its own area) */
function centroid(pieces: number[][][]): [number, number] {
  let [sx, sy, total] = [0, 0, 0]
  for (const piece of pieces)
    for (const ring of piece) {
      let [a, cx, cy] = [0, 0, 0]
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length
        const cross = ring[i]! * ring[j + 1]! - ring[j]! * ring[i + 1]!
        a += cross
        cx += (ring[i]! + ring[j]!) * cross
        cy += (ring[i + 1]! + ring[j + 1]!) * cross
      }
      if (Math.abs(a) < 1e-9) continue
      const w = Math.abs(a / 2)
      sx += (cx / (3 * a)) * w
      sy += (cy / (3 * a)) * w
      total += w
    }
  return [sx / total, sy / total]
}

function inside(x: number, y: number, ring: number[]): boolean {
  let hit = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const yi = ring[i + 1]!
    const yj = ring[j + 1]!
    if (yi > y !== yj > y && x < ((ring[j]! - ring[i]!) * (y - yi)) / (yj - yi) + ring[i]!)
      hit = !hit
  }
  return hit
}

/**
 * How many times each sample is covered: every ring of the layer counts +1, a hole (a ring
 * inside another of its piece) −1. Sampled on a `step` px grid by scanlines.
 */
function coverage(layer: DrawnLayer, step = 0.5): { max: number; min: number; over: number } {
  const rings: { ring: number[]; sign: number }[] = []
  for (const piece of layer.pieces)
    for (const ring of piece) {
      const holeOf = piece.filter((o) => o !== ring && inside(ring[0]!, ring[1]!, o)).length
      rings.push({ ring, sign: holeOf % 2 ? -1 : 1 })
    }
  const b = bounds(layer.pieces)
  const cols = Math.ceil((b.x1 - b.x0) / step) + 2
  let [max, min, over] = [0, 0, 0]
  for (let y = b.y0 + step / 2; y < b.y1; y += step) {
    const diff = new Int16Array(cols + 1)
    for (const { ring, sign } of rings) {
      const xs: number[] = []
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const yi = ring[i + 1]!
        const yj = ring[j + 1]!
        if (yi > y !== yj > y) xs.push(ring[i]! + ((ring[j]! - ring[i]!) * (y - yi)) / (yj - yi))
      }
      xs.sort((a, c) => a - c)
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.ceil((xs[k]! - b.x0) / step - 0.5)
        const c = Math.ceil((xs[k + 1]! - b.x0) / step - 0.5)
        if (c > a) {
          diff[Math.max(0, a)]! += sign
          diff[Math.min(cols, c)]! -= sign
        }
      }
    }
    let run = 0
    for (let x = 0; x < cols; x++) {
      run += diff[x]!
      if (run > max) max = run
      if (run < min) min = run
      if (run > 1) over++
    }
  }
  return { max, min, over }
}

const kinds = LAYERED_STROKE_KINDS as readonly LayeredStrokeKind[]

describe('realistic drawn kinds', () => {
  it('every realistic kind draws lines, curves, rects and ellipses in layers at 1.2 to 16 px', () => {
    for (const kind of kinds)
      for (const [name, d] of Object.entries(PATHS))
        for (const width of [1.2, 2, 4, 8, 16]) {
          const where = `${kind} ${name} ${width}px`
          const g = drawnGeometry({ id: `${kind}-${name}`, kind, width, d })
          expect(g.layers.length, where).toBeGreaterThan(0)
          expect(g.opacity).toBe(1)
          // the thing itself is opaque, in the stroke colour or its tint
          expect(
            g.layers.some((l) => (l.tone === 'body' || l.tone === 'tint') && l.alpha === 1),
            where,
          ).toBe(true)
          for (const l of g.layers) {
            expect(l.pieces.length, where).toBeGreaterThan(0)
            expect(
              l.paths.every((p) => /^M[-\d. LZM]+Z$/.test(p)),
              where,
            ).toBe(true)
            expect(l.pieces.flat(2).every(Number.isFinite), where).toBe(true)
          }
          // the drawing stays within its footprint of the path (plus the shadow's offset)
          const box = bounds(g.layers.flatMap((l) => l.pieces))
          // blanket stitch reaches its whole footprint to one side
          const reach =
            width * (DRAWN_FOOTPRINT[kind] / (kind === 'blanket-stitch' ? 1 : 2) + 1.7) + 3
          const path = name === 'line' ? { y0: 100, y1: 100 } : { y0: 0, y1: 200 }
          expect(box.x0, where).toBeGreaterThan(-reach)
          expect(box.x1, where).toBeLessThan(400 + reach)
          expect(box.y0, where).toBeGreaterThan(path.y0 - reach - (name === 'curve' ? 30 : 0))
          expect(box.y1, where).toBeLessThan(path.y1 + reach + (name === 'curve' ? 30 : 0))
        }
  }, 60_000)

  it('no two pieces of a translucent layer overlap', () => {
    for (const kind of kinds)
      for (const [name, d] of Object.entries(PATHS))
        for (const [width, rotation] of [
          [3, 0],
          [8, 37],
        ] as const) {
          const g = drawnGeometry({ id: `o-${kind}`, kind, width, d, rotation })
          for (const [i, l] of g.layers.entries()) {
            if (!translucent(l)) continue
            const c = coverage(l, width > 4 ? 0.5 : 0.35)
            const where = `${kind} ${name} ${width}px layer ${i} (${l.tone} ${l.alpha})`
            expect(c.max, where).toBeLessThanOrEqual(1)
            expect(c.min, where).toBeGreaterThanOrEqual(0)
          }
        }
  }, 60_000)

  it('translucent pieces are built apart: the last check drops almost nothing', () => {
    for (const kind of kinds)
      for (const d of [PATHS.line!, PATHS.curve!, ELLIPSE])
        for (const width of [3, 8]) {
          clearDrawnCache()
          dropped.count = 0
          drawnGeometry({ id: 'apart', kind, width, d, rotation: 37 })
          expect(dropped.count, `${kind} ${d} ${width}px`).toBeLessThanOrEqual(8)
        }
  }, 60_000)

  it('the level of detail follows the width', () => {
    for (const kind of kinds) {
      const tones = (width: number) =>
        drawnGeometry({ id: 'lod', kind, width, d: PATHS.curve! }).layers.map((l) => l)
      // below 1.6 px only the opaque layers
      expect(
        tones(1.2).every((l) => l.alpha === 1 && l.tone !== 'shadow' && l.tone !== 'highlight'),
        kind,
      ).toBe(true)
      // below 2.6 px those and the shadow
      const mid = tones(2)
      expect(
        mid.some((l) => l.tone === 'shadow'),
        kind,
      ).toBe(true)
      expect(
        mid.every((l) => l.tone === 'shadow' || (l.alpha === 1 && l.tone !== 'highlight')),
        kind,
      ).toBe(true)
      // from 2.6 px everything: highlights
      expect(
        tones(4).some((l) => l.tone === 'highlight'),
        kind,
      ).toBe(true)
    }
  })

  it('light stays at the top left of the page whatever the rotation and flips', () => {
    for (const kind of kinds)
      for (const [rotation, flipH, flipV] of [
        [0, false, false],
        [37, false, false],
        [90, false, false],
        [180, false, false],
        [-120, false, false],
        [0, true, false],
        [37, false, true],
      ] as const) {
        const g = drawnGeometry({
          id: 'light',
          kind,
          width: 6,
          d: PATHS.curve!,
          rotation,
          flipH,
          flipV,
        })
        const shadow = g.layers.filter((l) => l.tone === 'shadow')[0]!
        // blanket stitch: the edge thread's band against the edge thread (the legs differ)
        const body =
          kind === 'blanket-stitch'
            ? g.layers.filter((l) => l.tone === 'body').slice(-1)
            : g.layers.filter((l) => l.alpha === 1 && l.tone !== 'shadow')
        const [sx, sy] = centroid(shadow.pieces)
        const [bx, by] = centroid(body.flatMap((l) => l.pieces))
        // the shadow's offset in the element's space, turned onto the page
        let [dx, dy] = [sx - bx, sy - by]
        if (flipH) dx = -dx
        if (flipV) dy = -dy
        const a = (rotation * Math.PI) / 180
        const px = dx * Math.cos(a) - dy * Math.sin(a)
        const py = dx * Math.sin(a) + dy * Math.cos(a)
        const where = `${kind} ${rotation}° ${flipH ? 'flipH' : ''}${flipV ? 'flipV' : ''}`
        expect(px, where).toBeGreaterThan(0.1)
        expect(py, where).toBeGreaterThan(0.6)
      }
  })

  it('closed outlines fit whole repeats', () => {
    // the repeats round an ellipse are evenly spaced, the seam included
    for (const kind of [
      'machine-stitch',
      'back-stitch',
      'saddle-stitch',
      'cross-stitch',
      'beads',
      'chain',
    ] as const) {
      const g = drawnGeometry({ id: 'seam', kind, width: 4, d: ELLIPSE })
      const body = g.layers.find((l) => l.tone === 'body')!
      const centres = body.pieces.map((p) => centroid([p]))
      const angle = ([x, y]: [number, number]) => Math.atan2((y - 100) * 2, x - 200)
      const all = centres.map(angle).sort((a, b) => a - b)
      // strands of one repeat count once
      const sorted = all.filter((a, i) => !i || a - all[i - 1]! > 0.02)
      const gaps = sorted.map((a, i) => (i ? a - sorted[i - 1]! : a + 2 * Math.PI - sorted.at(-1)!))
      expect(Math.max(...gaps) / Math.min(...gaps), kind).toBeLessThan(kind === 'beads' ? 3 : 2.5)
    }
    // a chain closes on an even number of links: face and edge links alternate at the seam
    const chain = drawnGeometry({ id: 'seam', kind: 'chain', width: 4, d: ELLIPSE })
    const [edges, faces] = chain.layers.filter((l) => l.tone === 'body')
    expect(edges!.pieces.length).toBe(faces!.pieces.length)
    // and a zipper on an even number of teeth: the rows interlock at the seam
    const zip = drawnGeometry({ id: 'seam', kind: 'zipper', width: 4, d: ELLIPSE })
    expect(zip.layers.find((l) => l.tone === 'body')!.pieces.length % 2).toBe(0)
  })

  it('realistic kinds ignore dashes and compounds', () => {
    for (const kind of kinds) {
      const plain = drawnGeometry({ id: 'dash', kind, width: 4, d: PATHS.curve! })
      for (const over of [
        { dash: 'dashed' as const },
        { compound: 'dbl' as const },
        { dash: 'dotted' as const, compound: 'tri' as const },
      ])
        expect(
          drawnSvg(
            drawnGeometry({ id: 'dash', kind, width: 4, d: PATHS.curve!, ...over }),
            '#123456',
          ),
          kind,
        ).toBe(drawnSvg(plain, '#123456'))
    }
  })

  it('tones are mixed from the stroke colour', () => {
    expect(drawnToneColor('#336699', 'body')).toBe('#336699')
    expect(drawnToneColor('#336699', 'shade')).toBe('#1e3b59')
    expect(drawnToneColor('#336699', 'tint')).toBe('#a3bad1')
    expect(drawnToneColor('#336699', 'shadow')).toBe('#000000')
    expect(drawnToneColor('#336699', 'hole')).toBe('#000000')
    expect(drawnToneColor('#336699', 'highlight')).toBe('#ffffff')
    const g = drawnGeometry({ id: 't', kind: 'darning', width: 4, d: PATHS.line! })
    const svg = drawnSvg(g, '#336699')
    expect(svg).toContain('fill="#336699"')
    expect(svg).toContain('fill="#a3bad1"')
    expect(svg).toMatch(/fill="#000000" fill-opacity="0\.\d+" data-tone="shadow"/)
    // no colour in the geometry: another colour paints the same pieces
    expect(drawnSvg(g, '#aa0000').replace(/fill="[^"]+"/g, '')).toBe(
      svg.replace(/fill="[^"]+"/g, ''),
    )
    expect(drawnSvg(g, '"><script>')).not.toContain('<script>')
  })

  it('a drawing over budget drops layers in order before simplifying', () => {
    const g = drawnGeometry({ id: 'budget', kind: 'machine-stitch', width: 6, d: PATHS.rect! })
    const points = (l: DrawnLayer[]) =>
      l.reduce((a, x) => a + x.pieces.flat().reduce((b, r) => b + r.length / 2, 0), 0)
    const without = (drop: (l: DrawnLayer) => boolean) => g.layers.filter((l) => !drop(l))
    const noHl = without((l) => l.tone === 'highlight')
    const noTwist = without((l) => l.tone === 'highlight' || (l.tone === 'shade' && l.alpha < 1))
    // just under the full drawing: the highlights go first
    const a = simplifyDrawn(g, g.points - 1)
    expect(a.layers.map((l) => l.tone)).toEqual(noHl.map((l) => l.tone))
    expect(a.points).toBe(points(noHl))
    // then the translucent shade, then the holes, then the shadow
    const b = simplifyDrawn(g, points(noHl) - 1)
    expect(b.layers.map((l) => l.tone)).toEqual(noTwist.map((l) => l.tone))
    const c = simplifyDrawn(g, points(noTwist) - 1)
    expect(c.layers.some((l) => l.tone === 'hole')).toBe(false)
    expect(c.layers.some((l) => l.tone === 'shadow')).toBe(true)
    // then the body is simplified, never dropped
    const bodyOnly = without((l) => l.tone !== 'body' && !(l.tone === 'shade' && l.alpha === 1))
    const d = simplifyDrawn(g, Math.floor(points(bodyOnly) * 0.7))
    expect(d.layers.map((l) => l.tone)).toEqual(['body'])
    expect(d.points).toBeLessThanOrEqual(Math.floor(points(bodyOnly) * 0.7))
    // a rope keeps its opaque core and plies
    const rope = drawnGeometry({ id: 'budget', kind: 'jute', width: 6, d: PATHS.rect! })
    const r = simplifyDrawn(rope, 1000)
    expect(r.layers.map((l) => [l.tone, l.alpha])).toEqual(
      rope.layers.filter((l) => l.alpha === 1 && l.tone !== 'shadow').map((l) => [l.tone, l.alpha]),
    )
    expect(r.points).toBeLessThanOrEqual(1000)
  })

  it('a realistic kind keeps a 1000 px curve within its point budget', () => {
    // The denser materials (such as darning) need more points for their repeats.
    const budget: Record<LayeredStrokeKind, number> = {
      'machine-stitch': 4500,
      sashiko: 3000,
      'back-stitch': 5000,
      darning: 34000,
      topstitch: 9500,
      'saddle-stitch': 5000,
      'stem-stitch': 19000,
      'cross-stitch': 10500,
      'blanket-stitch': 11000,
      jute: 14500,
      'cotton-cord': 9000,
      braid: 15000,
      wire: 5100,
      beads: 12500,
      chain: 7600,
      zipper: 12000,
    }
    clearDrawnCache()
    for (const kind of kinds) {
      const { points } = drawnGeometry({
        id: 'point-budget',
        kind,
        width: 6,
        d: 'M0 50C300 -50 700 150 1000 50',
      })
      expect(points, kind).toBeGreaterThan(0)
      expect(points, kind).toBeLessThanOrEqual(budget[kind])
    }
  })

  it('a realistic kind generates a 1000 px line within budget', () => {
    const times: Record<string, number> = {}
    for (const kind of kinds) {
      const runs: number[] = []
      // one warm-up run, then the fastest of five: a busy machine, the JIT and the GC only
      // ever add time, so the fastest run is the work itself
      for (let i = 0; i < 6; i++) {
        clearDrawnCache()
        // CPU time of this test process (one file per forked process), not wall time
        const start = process.cpuUsage()
        drawnGeometry({ id: `perf-${i}`, kind, width: 6, d: 'M0 50C300 -50 700 150 1000 50' })
        const cpu = process.cpuUsage(start)
        if (i) runs.push((cpu.user + cpu.system) / 1000)
      }
      times[kind] = Math.round(Math.min(...runs) * 100) / 100
    }
    // a few milliseconds here; ten times that guards against a slower algorithm
    for (const [kind, ms] of Object.entries(times)) expect(ms, kind).toBeLessThan(40)
  })

  it('realistic kinds are cached with their rotation and flips', () => {
    clearDrawnCache()
    const stroke = { id: 'c', kind: 'jute' as const, width: 4, d: PATHS.line! }
    const a = drawnGeometry(stroke)
    expect(drawnGeometry({ ...stroke })).toBe(a)
    expect(drawnGeometry({ ...stroke, rotation: 0.2 })).toBe(a)
    expect(drawnGeometry({ ...stroke, rotation: 360 })).toBe(a)
    expect(drawnGeometry({ ...stroke, rotation: 37 })).not.toBe(a)
    expect(drawnGeometry({ ...stroke, flipH: true })).not.toBe(a)
    // the plain kinds ignore them
    const plain = drawnGeometry({ ...stroke, kind: 'chalk' })
    expect(drawnGeometry({ ...stroke, kind: 'chalk', rotation: 37, flipV: true })).toBe(plain)
  })

  it('every realistic kind has defaults and a footprint', () => {
    for (const kind of kinds) {
      expect(DRAWN_DEFAULTS[kind], kind).toBeDefined()
      expect(DRAWN_FOOTPRINT[kind], kind).toBeGreaterThanOrEqual(1)
    }
  })
})
