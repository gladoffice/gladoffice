// SPDX-License-Identifier: Apache-2.0
// The signature effects (docs/spec/motion.md, 9.17): the remaining material and assembly
// signatures of the motion families.
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createImage, createPage, createShape } from '../utils/factory'
import type { CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { EFFECTS } from './effects/index'
import { effectRow } from './catalogue'
import { isRest, type MotionFrame } from './frame'
import { maskAlpha } from './material'
import { MATERIAL_SOURCE } from './material'
import {
  SIGNATURE_MASK_SOURCE,
  SIGNATURE_PATTERNS,
  maskSource,
  signatureMask,
} from './material-sig'
import { HOOKS_SOURCE } from './hooks'
import { PIECES_SOURCE, piecesNeeded } from './pieces'
import { PLAYER_SOURCE } from './player'
import { reduceTimeline } from './reduce'
import { samplePage, type ElementState } from './sample'
import { SCROLL_SOURCE } from './scroll'
import { SEGMENT_SOURCE } from './segment'
import { REDUCE_SOURCE } from './reduce'
import { buildTimeline, compileEffect, type Step } from './timeline'
import { stitchGrid, stitchPolygon } from './effects/stitch'
import { WARP, weavePolygon } from './effects/weave'
import { pixelBlocks } from './effects/pixel-resolve'
import { ringsOf } from './effects/pattern-grow'
import { isoOrder } from './effects/iso-build'
import { GLITCH } from './effects/glitch-in'

const SIZE = { width: 1920, height: 1080 }
const CTX = { ...SIZE, seed: 'signatures' }

export const SIGNATURES = [
  'stitch',
  'weave',
  'pull-print',
  'cut-unfold',
  'fold-unfold',
  'tile-flip',
  'lead-light',
  'pattern-grow',
  'backlight',
  'halftone-develop',
  'dab-in',
  'spray-in',
  'pixel-resolve',
  'paint-fill',
  'key-block',
  'iso-build',
  'glitch-in',
  'crt-on',
  'smear-in',
  'stomp',
  'scroll-unroll',
] as const

const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]): Page => ({ ...createPage(), elements })
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
const picture = () => createImage(box(400, 200, 800, 500))
/** one element with one effect, sampled at `t` */
function one(el: CanvasElement, a: Partial<ElementAnimation>) {
  const p = page([{ ...el, id: 'el', animation: anim(a) }])
  return (t: number): ElementState => samplePage(p, t, CTX).get('el')!
}
/** a group of children (ids k0, k1 …) at (x, y) */
function group(children: CanvasElement[], a: Partial<ElementAnimation>, x = 200, y = 100) {
  const kids = children.map((c, i) => ({ ...c, id: `k${i}` }))
  const right = Math.max(...kids.map((c) => c.x + c.width))
  const bottom = Math.max(...kids.map((c) => c.y + c.height))
  return {
    ...createShape(box(x, y, right, bottom)),
    type: 'group',
    id: 'g',
    children: kids,
    animation: anim(a),
  } as unknown as GroupElement
}
/** when each step starts, by element id */
function starts(steps: Step[]): Map<string, number> {
  const out = new Map<string, number>()
  let at = 0
  for (const s of steps) {
    at += s.delay
    if (!out.has(s.id)) out.set(s.id, at)
  }
  return out
}
/** the area (in %²) of a polygon in % of the box */
function area(pts: number[]): number {
  let s = 0
  for (let i = 0; i < pts.length; i += 2) {
    const j = (i + 2) % pts.length
    s += pts[i]! * pts[j + 1]! - pts[j]! * pts[i + 1]!
  }
  return Math.abs(s) / 2
}
/** how much of the box a polygon shows, by sampling a grid (nonzero, as CSS fills it) */
function shown(pts: number[], n = 50): number {
  let inside = 0
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * 100
      const y = ((j + 0.5) / n) * 100
      let wind = 0
      for (let k = 0; k < pts.length; k += 2) {
        const x1 = pts[k]!
        const y1 = pts[k + 1]!
        const x2 = pts[(k + 2) % pts.length]!
        const y2 = pts[(k + 3) % pts.length]!
        if (y1 <= y) {
          if (y2 > y && (x2 - x1) * (y - y1) - (x - x1) * (y2 - y1) > 0) wind++
        } else if (y2 <= y && (x2 - x1) * (y - y1) - (x - x1) * (y2 - y1) < 0) wind--
      }
      if (wind) inside++
    }
  return inside / (n * n)
}

describe('the signature effects', () => {
  it('are registered with their kind, reduced form, PowerPoint mapping and video notes', () => {
    for (const id of SIGNATURES) {
      const e = EFFECTS[id]
      expect(e, id).toBeTruthy()
      expect(e!.kind).toBe('entrance')
      expect(e!.reduced).toBe('fade')
      expect(e!.pptx?.lossy, id).toBe(true)
      expect(e!.video).toBeTruthy()
    }
  })

  it('every signature effect ends at rest', () => {
    for (const id of SIGNATURES) {
      const el = id === 'pattern-grow' || id === 'iso-build' ? picture() : picture()
      const at = one(el, { effect: id, duration: EFFECTS[id]!.duration })
      const end = at(EFFECTS[id]!.duration)
      const { visible, base, pieces, ...frame } = end
      expect(visible, id).toBe(true)
      expect(isRest(frame as MotionFrame), `${id}: ${JSON.stringify(frame)}`).toBe(true)
      void base
      void pieces
    }
  })

  it('the signature effects fade under reduced motion', () => {
    for (const id of SIGNATURES) {
      const p = page([{ ...picture(), id: 'el', animation: anim({ effect: id, duration: 1200 }) }])
      const r = reduceTimeline(buildTimeline(p, CTX), 'reduced')
      const s = r.auto[0]!
      expect(s.duration, id).toBe(200)
      expect(s.mask, id).toBeUndefined()
      expect(s.ov, id).toBeUndefined()
      expect(s.pieces, id).toBeUndefined()
    }
  })
})

describe('stitch and weave', () => {
  it('stitch stitches serpentine rows with a band of half stitches ahead', () => {
    const grid = stitchGrid({ box: { ...box(0, 0, 400, 200), rotation: 0 }, params: { cell: 10 } })
    expect(grid).toMatchObject({ cols: 10, rows: 5 })
    expect(stitchPolygon(0, 'cross', grid).length).toBe(stitchPolygon(0.5, 'cross', grid).length)
    // in the first row the band runs ahead of the finished cells: triangles, not squares
    const q = (grid.band + 4) / ((grid.cols + grid.band) * grid.rows)
    const half = shown(stitchPolygon(q, 'cross', grid))
    const cells = shown(stitchPolygon(q, 'running', grid))
    expect(half).toBeGreaterThan(0)
    expect(half).toBeLessThan((4 + grid.band) / (grid.cols * grid.rows))
    expect(cells).toBeGreaterThan(0)
    // the second row starts on the right: serpentine
    const second = stitchPolygon(
      (grid.cols + grid.band + 3) / ((grid.cols + grid.band) * grid.rows),
      'cross',
      grid,
    )
    const xs = second.filter((_, i) => i % 2 === 0)
    expect(Math.max(...xs.filter((x) => x > 0 && x < 100))).toBeGreaterThan(50)
    // grows and is whole at the end
    let was = 0
    for (let i = 0; i <= 20; i++) {
      const now = shown(stitchPolygon(i / 20, 'satin', grid))
      expect(now).toBeGreaterThanOrEqual(was - 1e-9)
      was = now
    }
    expect(shown(stitchPolygon(1, 'cross', grid))).toBe(1)
    // played in held frames, the same for the same seed
    const at = one(picture(), { effect: 'stitch', duration: 1800, params: { kind: 'cross' } })
    expect(at(600)).toEqual(at(600))
    expect(shown(at(600).polygon!)).toBeGreaterThan(0.1)
    expect(shown(at(600).polygon!)).toBeLessThan(0.6)
  })

  it('weave hangs the warp, then passes the weft row by row', () => {
    // during the warp: every other column hangs from the top, nothing else
    const warp = weavePolygon(WARP * 0.999, 8, 8)
    expect(shown(warp)).toBeGreaterThan(0.4)
    expect(shown(warp)).toBeLessThan(0.55)
    // a weft row filled the gaps along the top
    const row = weavePolygon(WARP + (1 - WARP) * (1.5 / 8), 8, 8)
    expect(shown(row)).toBeGreaterThan(shown(warp))
    expect(shown(weavePolygon(1, 8, 8))).toBe(1)
    // the polygon keeps its points
    expect(weavePolygon(0.1, 8, 8).length).toBe(weavePolygon(0.9, 8, 8).length)
  })
})

describe('paper and print', () => {
  it('pull-print shows the block mirrored under the sheet, then peels the sheet away', () => {
    const at = one(picture(), { effect: 'pull-print', duration: 1400 })
    expect(at(500).sx).toBeCloseTo(-1, 5)
    expect(at(800).sx).toBeCloseTo(1, 5)
    const p = page([
      { ...picture(), id: 'el', animation: anim({ effect: 'pull-print', duration: 1400 }) },
    ])
    const s = buildTimeline(p, CTX).auto[0]!
    expect(s.ov).toHaveLength(1)
    const kf = s.ov![0]!.kf
    // opaque while the element turns, peeled and gone at the end
    expect(kf.find((k) => k.offset === 0.46)!.opacity).toBe(1)
    expect(String(kf.at(-1)!.transform)).toContain('rotateX(-88deg)')
    expect(kf.at(-1)!.opacity).toBe(0)
  })

  it('cut-unfold swings the folded half open about the axis', () => {
    const at = one(picture(), { effect: 'cut-unfold', duration: 1000 })
    // the first half only, the other half a ghost turned over it
    expect(at(250).polygon).toEqual([0, 0, 50, 0, 50, 100, 0, 100])
    const ghost = at(250).pieces![0]!
    expect(ghost.look).toBe('ghost')
    expect(ghost.frame.ry).toBeCloseTo(180, 0)
    expect(ghost.frame.polygon).toEqual([50, 0, 100, 0, 100, 100, 50, 100])
    expect(at(650).pieces![0]!.frame.ry!).toBeLessThan(90)
    expect(at(650).pieces![0]!.frame.ry!).toBeGreaterThan(0)
    // the horizontal fold turns about the x axis
    const h = one(picture(), {
      effect: 'cut-unfold',
      duration: 1000,
      params: { axis: 'horizontal' },
    })
    expect(Math.abs(h(250).pieces![0]!.frame.rx!)).toBeCloseTo(180, 0)
  })

  it('fold-unfold unfolds each panel in turn about its crease', () => {
    const el = picture()
    const at = one(el, { effect: 'fold-unfold', duration: 1200, params: { panels: 3 } })
    const early = at(300).pieces!
    expect(early).toHaveLength(2)
    // the second panel turns first; the third waits unseen
    expect(early[0]!.frame.opacity).toBe(1)
    expect(early[1]!.frame.opacity).toBe(0)
    const mid = at(700).pieces!
    expect(Math.abs(mid[0]!.frame.ry!)).toBeLessThan(Math.abs(mid[1]!.frame.ry!))
    // the crease stays put: a copy turned θ about its centre moves by (crease − centre)(1 − cos θ)
    const f = early[0]!.frame
    const t = ((f.ry ?? 0) * Math.PI) / 180
    expect(Math.abs(f.x! - (1 / 3 - 0.5) * el.width * (1 - Math.cos(t)))).toBeLessThan(4)
  })

  it('key-block prints the key, then registers each block', () => {
    const at = one(picture(), { effect: 'key-block', duration: 1800, params: { blocks: 3 } })
    expect(at(400)).toMatchObject({ gray: 1, contrast: 5 })
    // a block lands misregistered and slides into register
    const landing = at(0.31 * 1800)
    expect(Math.hypot(...landing.plates!)).toBeGreaterThan(4)
    expect(at(0.3 + 0.7 / 3).gray ?? 1).toBeGreaterThan(0)
    expect(at(1800 * (0.3 + 0.7 / 3)).gray!).toBeCloseTo(2 / 3, 2)
  })

  it('scroll-unroll opens behind a travelling rod', () => {
    const at = one(picture(), { effect: 'scroll-unroll', duration: 1600 })
    expect(at(0).inset).toEqual([0, 100, 0, 0])
    expect(at(800).inset![1]).toBeGreaterThan(0)
    expect(at(800).inset![1]).toBeLessThan(100)
    const p = page([
      {
        ...picture(),
        id: 'el',
        animation: anim({ effect: 'scroll-unroll', duration: 1600, params: { axis: 'y' } }),
      },
    ])
    const s = buildTimeline(p, CTX).auto[0]!
    expect(s.kf![0]!.inset).toEqual([0, 0, 100, 0])
    expect(s.ov![0]!.out).toBe(true)
    expect(String(s.ov![0]!.kf.at(-1)!.transform)).toBe('translateY(500px)')
  })
})

describe('the signature masks', () => {
  it('reach full coverage exactly at the end and are seeded', () => {
    for (const p of SIGNATURE_PATTERNS) {
      const q = {
        tiles: 8,
        order: 'diagonal',
        cell: 5,
        angle: 45,
        size: 2.5,
        shape: 'dab',
        from: 'left',
      }
      const a = signatureMask(p, 7, 64, 40, q)
      expect(a).toEqual(signatureMask(p, 7, 64, 40, q))
      expect(Math.max(...a), p).toBeLessThanOrEqual(1)
      for (const v of a) expect(maskAlpha(v, 1)).toBe(1)
      // nothing at the start, something halfway
      expect([...a].filter((v) => maskAlpha(v, 0) > 0).length, p).toBe(0)
      expect([...a].filter((v) => maskAlpha(v, 0.5) >= 1).length, p).toBeGreaterThan(0)
      // the seed matters (the halftone screen is the same everywhere but its grain)
      expect(signatureMask(p, 8, 64, 40, q)).not.toEqual(a)
    }
  })

  it('tile-flip opens tiles in their order', () => {
    const a = signatureMask('tile-flip', 3, 80, 80, { tiles: 4, order: 'diagonal' })
    // a tile's centre line arrives before its edges; the top-left tile before the bottom-right
    const at = (x: number, y: number) => a[y * 80 + x]!
    expect(at(10, 10)).toBeLessThan(at(1, 10))
    expect(at(10, 10)).toBeLessThan(at(70, 70))
    const rows = signatureMask('tile-flip', 3, 80, 80, { tiles: 4, order: 'rows' })
    expect(rows[10 * 80 + 70]!).toBeLessThan(rows[30 * 80 + 10]!)
  })

  it('halftone dots grow from the cell centres', () => {
    const a = signatureMask('halftone-develop', 1, 40, 40, { cell: 10, angle: 0 })
    // the cell centre (5, 5) arrives before its corner (0, 0)
    expect(a[5 * 40 + 5]!).toBeLessThan(0.2)
    expect(a[0]!).toBeGreaterThan(0.8)
  })

  it('a mask effect steps through its sprite and plans its pattern', () => {
    for (const id of ['tile-flip', 'halftone-develop', 'dab-in', 'spray-in']) {
      const s = compileEffect({ effect: id, duration: 1400 }, { ...picture(), id: 'el' }, CTX)
      expect(s.mask!.p).toBe(id)
      expect(s.ease).toBe('steps(1,end)')
      expect(s.kf!.at(-1)!.mk).toBe(1)
    }
    // the halftone keeps at least 4 mask px a cell, at most 480 px on the long side
    const big = compileEffect(
      { effect: 'halftone-develop', duration: 1400 },
      { ...createImage(box(0, 0, 1920, 1080)), id: 'b' },
      CTX,
    )
    expect(Math.max(big.mask!.w, big.mask!.h)).toBeLessThanOrEqual(480)
    expect(Number(big.mask!.q.cell)).toBeGreaterThanOrEqual(4)
  })

  it('a signature mask over the page budget falls back to a wipe', () => {
    const els = [0, 1, 2].map((i) => ({
      ...createImage(box(100 + i * 500, 100, 400, 300)),
      id: `m${i}`,
      animation: anim({ effect: 'dab-in', duration: 1400 }),
    }))
    const t = buildTimeline(page(els), CTX)
    expect(t.auto.filter((s) => s.mask)).toHaveLength(2)
    expect(t.auto[2]!.kf![0]!.inset).toBeTruthy()
  })

  it('the signature mask module is exported only when a page uses it', () => {
    expect(maskSource([], MATERIAL_SOURCE)).toBe('null')
    expect(maskSource(['ink-roll'], MATERIAL_SOURCE)).toBe(MATERIAL_SOURCE)
    expect(maskSource(['dab-in'], MATERIAL_SOURCE)).toBe(SIGNATURE_MASK_SOURCE)
    const both = maskSource(['dab-in', 'ink-roll'], MATERIAL_SOURCE)
    expect(both).toContain(SIGNATURE_MASK_SOURCE)
    expect(both).toContain(MATERIAL_SOURCE)
    // the combined engine rebuilds and picks the right pattern
    const engine = new Function(`return (${both})`)()
    expect(engine('dab-in', 3, 30, 20, { size: 5 })).toEqual(
      signatureMask('dab-in', 3, 30, 20, { size: 5 }),
    )
    expect(engine('ink-roll', 3, 30, 20, { from: 'left', passes: 2 }).length).toBe(600)
    const steps = buildTimeline(
      page([{ ...picture(), id: 'el', animation: anim({ effect: 'spray-in', duration: 1000 }) }]),
      CTX,
    ).auto
    expect(piecesNeeded(steps).masks).toEqual(['spray-in'])
  })

  it('the runtime fits the 14 KB budget; the signature masks have their own', () => {
    const all = gzipSync(
      PLAYER_SOURCE +
        REDUCE_SOURCE +
        HOOKS_SOURCE +
        PIECES_SOURCE +
        MATERIAL_SOURCE +
        SEGMENT_SOURCE +
        SCROLL_SOURCE,
    ).length
    expect(all).toBeLessThan(14 * 1024)
    expect(gzipSync(SIGNATURE_MASK_SOURCE).length).toBeLessThan(2 * 1024)
  })
})

describe('regions', () => {
  it('lead-light and paint-fill light their regions one after another', () => {
    for (const id of ['lead-light', 'paint-fill'] as const) {
      const p = page([{ ...picture(), id: 'el', animation: anim({ effect: id, duration: 1600 }) }])
      const s = buildTimeline(p, CTX).auto[0]!
      const ov = s.ov!
      expect(ov.length, id).toBeGreaterThan(4)
      for (const o of ov) {
        expect(o.st).toContain('backdrop-filter')
        expect(o.st).toMatch(/clip-path:polygon\(/)
        expect(o.kf.at(-1)!.opacity).toBe(0)
      }
      // one after another
      const when = ov.map((o) => o.kf[1]!.offset as number)
      expect([...when].sort((a, b) => a - b)).toEqual(when)
      expect(new Set(when).size).toBe(when.length)
    }
    // paint-fill: largest region first, a threshold at `line`
    const p = page([
      {
        ...picture(),
        id: 'el',
        animation: anim({ effect: 'paint-fill', duration: 1600, params: { line: 0.5 } }),
      },
    ])
    const ov = buildTimeline(p, CTX).auto[0]!.ov!
    expect(ov[0]!.st).toContain('brightness(1)')
  })
})

describe('assembly', () => {
  const ring = (n: number, r: number, cx = 300, cy = 300) =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2
      return createShape(box(cx + r * Math.cos(a) - 20, cy + r * Math.sin(a) - 20, 40, 40))
    })

  it('pattern-grow builds a group ring by ring', () => {
    const kids = [createShape(box(280, 280, 40, 40)), ...ring(8, 100), ...ring(8, 200)]
    const g = group(kids, { effect: 'pattern-grow', duration: 1400 }, 0, 0)
    const t = buildTimeline(page([g]), CTX)
    const at = starts(t.auto)
    const rings = [[0], [1, 2, 3, 4, 5, 6, 7, 8], [9, 10, 11, 12, 13, 14, 15, 16]]
    const first = (r: number[]) => Math.min(...r.map((i) => at.get(`k${i}`)!))
    const last = (r: number[]) => Math.max(...r.map((i) => at.get(`k${i}`)!))
    expect(last(rings[0]!)).toBeLessThan(first(rings[1]!))
    expect(last(rings[1]!)).toBeLessThan(first(rings[2]!))
    // the motif first, then its rotations, within a ring
    expect(at.get('k1')).toBeLessThan(at.get('k5')!)
    const places = ringsOf(
      g.children.map((c) => ({
        id: c.id,
        x: c.x,
        y: c.y,
        width: c.width,
        height: c.height,
        rotation: 0,
        type: c.type,
      })),
      8,
    )
    expect(places.map((p) => p.ring)).toEqual([0, ...Array(8).fill(1), ...Array(8).fill(2)])
    // a lone element: a star clip that grows to cover the box
    const lone = one(picture(), { effect: 'pattern-grow', duration: 1200 })
    expect(shown(lone(300).polygon!)).toBeLessThan(shown(lone(900).polygon!))
    const end = compileEffect(
      { effect: 'pattern-grow', duration: 1200 },
      { ...picture(), id: 'el' },
      CTX,
    )
    expect(shown(end.kf!.at(-1)!.polygon!)).toBe(1)
    expect(lone(600).polygon!.length).toBe(32)
  })

  it('backlight lights the screen, then swings the silhouettes in', () => {
    const screen = one(picture(), { effect: 'backlight', duration: 1500 })
    expect(screen(10).bright!).toBeLessThan(0.3)
    expect(screen(800).bright!).toBeGreaterThan(1)
    const kids = [
      createShape(box(0, 0, 800, 500)),
      createShape(box(50, 200, 100, 250)),
      createShape(box(1300, 200, 100, 250)),
    ]
    const g = group(kids, { effect: 'backlight', duration: 1500 })
    const t = buildTimeline(page([g]), CTX)
    const at = starts(t.auto)
    expect(at.get('k0')).toBe(0)
    expect(at.get('k1')!).toBeGreaterThan(0)
    const fig = t.auto.find((s) => s.id === 'k1')!
    expect(fig.origin).toBe('50% 0%')
    // from the nearer side, turning as it slides
    expect(fig.kf![0]!.x!).toBeLessThan(0)
    expect(t.auto.find((s) => s.id === 'k2')!.kf![0]!.x!).toBeGreaterThan(0)
    expect(fig.kf!.some((f) => (f.rotate ?? 0) > 0)).toBe(true)
  })

  it('iso-build raises a group back to front', () => {
    const kids = [
      createShape(box(0, 200, 100, 100)),
      createShape(box(100, 0, 100, 100)),
      createShape(box(200, 100, 100, 100)),
    ]
    expect(
      isoOrder(
        kids.map((k, i) => ({
          id: `k${i}`,
          x: k.x,
          y: k.y,
          width: k.width,
          height: k.height,
          rotation: 0,
          type: 'shape',
        })),
      ),
    ).toEqual([1, 2, 0])
    const g = group(kids, { effect: 'iso-build', duration: 1000 })
    const t = buildTimeline(page([g]), CTX)
    const at = starts(t.auto)
    expect(at.get('k1')!).toBeLessThan(at.get('k2')!)
    expect(at.get('k2')!).toBeLessThan(at.get('k0')!)
    const lone = one(picture(), { effect: 'iso-build', duration: 1000 })
    expect(lone(0).y!).toBeGreaterThan(30)
    // settles with a small bounce: past its place, then back
    const ys = Array.from({ length: 50 }, (_, i) => lone(i * 20).y ?? 0)
    expect(Math.min(...ys)).toBeLessThan(0)
  })
})

describe('pixels, screens and slams', () => {
  it('pixel-resolve halves its blocks each step', () => {
    expect(pixelBlocks({ from: 32, steps: 6 })).toEqual([32, 16, 8, 4, 2])
    const at = one(picture(), { effect: 'pixel-resolve', duration: 900 })
    expect(at(10).carve).toBe(0)
    expect(at(200).carve).toBe(1)
    expect(at(880).carve).toBe(-1)
  })

  it('glitch-in locks after 300 ms and never shows less than before', () => {
    const at = one(picture(), { effect: 'glitch-in', duration: 450 })
    let was = 0
    for (let t = 0; t < GLITCH; t += 10) {
      const now = shown(at(t).polygon!)
      expect(now).toBeGreaterThanOrEqual(was)
      was = now
    }
    expect(Math.abs(at(30).plates![0])).toBeGreaterThan(3)
    const locked = at(GLITCH + 20)
    expect(shown(locked.polygon!)).toBe(1)
    expect(locked.plates).toEqual([0, 0])
    expect(locked.x).toBe(0)
  })

  it('crt-on opens a line to the screen', () => {
    const at = one(picture(), { effect: 'crt-on', duration: 700 })
    const line = at(0.3 * 700)
    expect(line.sx!).toBeCloseTo(1, 1)
    expect(line.sy!).toBeLessThan(0.02)
    expect(line.bright!).toBeGreaterThan(2)
    expect(at(0.65 * 700).sy!).toBeCloseTo(1, 1)
    const s = buildTimeline(
      page([{ ...picture(), id: 'el', animation: anim({ effect: 'crt-on', duration: 700 }) }]),
      CTX,
    ).auto[0]!
    expect(s.ov![0]!.st).toContain('repeating-linear-gradient')
  })

  it('smear-in stretches along its travel and overshoots', () => {
    const at = one(picture(), { effect: 'smear-in', duration: 360 })
    expect(at(10).x!).toBeLessThan(-300)
    expect(at(10).sx!).toBeGreaterThan(1.3)
    expect(at(0.45 * 360).x!).toBeGreaterThan(0)
    const top = one(picture(), { effect: 'smear-in', duration: 360, params: { from: 'top' } })
    expect(top(10).y!).toBeLessThan(0)
    expect(top(10).sy!).toBeGreaterThan(1.3)
  })

  it('stomp steps down with a shrinking hard shadow and jolts the page', () => {
    const at = one(picture(), { effect: 'stomp', duration: 450 })
    expect(at(10)).toMatchObject({ scale: 1.3, hard: 12 })
    expect(at(200)).toMatchObject({ scale: 1.12, hard: 8 })
    expect(at(350)).toMatchObject({ scale: 1, hard: 4 })
    expect(at(350).shake).toEqual([0, 3])
    expect(at(450).hard ?? 0).toBe(0)
  })
})

describe('the area helper', () => {
  it('measures a polygon', () => {
    expect(area([0, 0, 100, 0, 100, 100, 0, 100])).toBe(10000)
    expect(shown([0, 0, 50, 0, 50, 100, 0, 100])).toBeCloseTo(0.5, 2)
  })
})

describe('signature effect fixes (docs/spec/motion.md, 9.22)', () => {
  it("dab-in's mask scales with the element", () => {
    const big = { ...createImage(box(0, 0, 1920, 1080)), id: 'el' }
    const s = compileEffect({ effect: 'dab-in', duration: 1400 }, big, CTX)
    expect(s.mask!.w).toBe(640)
    expect(s.mask!.w * s.mask!.n).toBeLessThanOrEqual(16384)
    // a small one keeps at least 240 px (at most half its size)
    const small = compileEffect(
      { effect: 'dab-in', duration: 1400 },
      { ...createImage(box(0, 0, 400, 300)), id: 'el' },
      CTX,
    )
    expect(small.mask!.w).toBe(200)
  })

  it("tile-flip's tiles are square on a tall picture", () => {
    // 40 × 160: 4 tiles across the short side, 16 down the long one
    const a = signatureMask('tile-flip', 3, 40, 160, { tiles: 4, order: 'diagonal' })
    const at = (x: number, y: number) => a[y * 40 + x]!
    // tile centres: a square tile is 10 px; (5, 5) is the first tile, (5, 15) the next down
    expect(at(5, 5)).toBeLessThan(at(5, 15))
    // a tile's own centre line arrives before its edge, within 10 px
    expect(at(5, 15)).toBeLessThan(at(0, 15))
    expect(at(5, 15)).toBeLessThan(at(5, 25))
  })

  it('regions overlap by a pixel', () => {
    const p = page([{ ...picture(), id: 'el', animation: anim({ effect: 'paint-fill' }) }])
    const ov = buildTimeline(p, CTX).auto[0]!.ov!
    for (const o of ov) expect(o.st).toMatch(/clip-path:polygon\(calc\(/)
    expect(ov[0]!.st).toMatch(/[+-] 1px/)
  })

  it("pull-print's sheet is clipped to the element's outline", () => {
    const oval = { ...picture(), id: 'el', radius: 'circle' as const }
    const s = buildTimeline(page([{ ...oval, animation: anim({ effect: 'pull-print' }) }]), CTX)
      .auto[0]!
    expect(s.ov![0]!.st).toContain('clip-path:ellipse(50% 50% at 50% 50%)')
    const shape = {
      ...createShape({ x: 0, y: 0, width: 200, height: 100, shapeId: 'ellipse' }),
      id: 'el',
    }
    const t = buildTimeline(page([{ ...shape, animation: anim({ effect: 'pull-print' }) }]), CTX)
      .auto[0]!
    expect(t.ov![0]!.st).toMatch(/clip-path:path\("M/)
    // a plain picture: the rectangle
    const plain = buildTimeline(
      page([{ ...picture(), id: 'el', animation: anim({ effect: 'pull-print' }) }]),
      CTX,
    ).auto[0]!
    expect(plain.ov![0]!.st).not.toContain('clip-path')
  })

  it('dab-in paints petals', () => {
    const q = { shape: 'petal', size: 10 }
    const petal = signatureMask('dab-in', 4, 80, 80, q)
    const dab = signatureMask('dab-in', 4, 80, 80, { ...q, shape: 'dab' })
    expect(petal).not.toEqual(dab)
    for (const v of petal) expect(maskAlpha(v, 1)).toBe(1)
    expect(effectRow('dab-in')!.params!.find((p) => p.key === 'shape')).toMatchObject({
      options: expect.arrayContaining([{ value: 'petal', label: 'Petals' }]),
    })
  })
})
