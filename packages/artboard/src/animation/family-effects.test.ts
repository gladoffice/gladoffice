// SPDX-License-Identifier: Apache-2.0
// The families' last effects (docs/spec/motion.md, 9.38).
import { describe, expect, it } from 'vitest'
import { createImage, createLine, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { familyOf, familySlots, familyVoice } from './families'
import { signatureMask } from './material-sig'
import { glowColor } from './parts'
import { reduceTimeline } from './reduce'
import { samplePage } from './sample'
import { buildTimeline, type Step } from './timeline'

const CTX = { width: 1920, height: 1080, seed: 'rest' }
const box = { x: 200, y: 100, width: 800, height: 400 }
const anim = (over: Partial<ElementAnimation>): ElementAnimation => ({
  effect: 'fade',
  duration: 1200,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (el: CanvasElement, a: Partial<ElementAnimation>): Page => ({
  ...createPage(),
  elements: [{ ...el, id: 'el', animation: anim(a) }],
})
const step = (el: CanvasElement, a: Partial<ElementAnimation>): Step => {
  const { auto, loops } = buildTimeline(page(el, a), CTX)
  return (loops ?? auto)[0]!
}
const part = (s: Step, name: string) => s.parts!.find((p) => p.part === name)!.kf
const text = (t: string) => ({ ...createText({ ...box, text: t }), id: 'el' })

describe('scan', () => {
  it('scan uncovers the element behind a bar that keeps to the edge and leaves the box', () => {
    const p = page(createShape(box), { effect: 'scan' })
    const at = (t: number) => samplePage(p, t, CTX).get('el')!
    // the clip's edge is where the bar's front is: 460 px of way in 1200 ms
    expect(at(600).inset![2]).toBeCloseTo(100 - (230 / 400) * 100, 0)
    expect(at(1100).inset ?? [0, 0, 0, 0]).toEqual([0, 0, 0, 0])
    const ov = step(createShape(box), { effect: 'scan' }).ov![0]!
    expect(ov.kf[0]!.backgroundPosition).toBe('0 -60px')
    expect(ov.kf.at(-1)!.backgroundPosition).toBe('0 400px')
    expect(ov.kf[1]!.offset).toBeCloseTo(400 / 460, 2)
  })

  it('scan comes from the side asked for and takes a hex colour only', () => {
    const s = step(createShape(box), {
      effect: 'scan',
      params: { from: 'right', color: 'url(x)' },
    })
    expect(s.kf![0]!.inset).toEqual([0, 0, 0, 100])
    expect(s.ov![0]!.kf[0]!.backgroundPosition).toBe('800px 0')
    expect(s.ov![0]!.st).toContain('to left')
    expect(s.ov![0]!.st).not.toContain('url(')
  })
})

describe('brush-write', () => {
  it('brush-write writes word after word, a longer word for longer', () => {
    const seg = step(text('A brushstroke'), { effect: 'brush-write' }).seg!
    expect(seg).toMatchObject({ by: 'word', n: 2 })
    const [a, b] = seg.per!
    // the second starts as the first ends, and its 13 units outlast the first's two
    expect(a!.k!.at(-2)!.o).toBeCloseTo(b!.k![1]!.o, 4)
    expect(a!.k!.at(-2)!.o).toBeLessThan(0.2)
  })

  it("brush-write's edge is ragged on the way, hides the word before and clears it after", () => {
    const k = step(text('Ink'), { effect: 'brush-write' }).seg!.per![0]!.k!
    const xs = (o: number) => k[o]!.polygon!.filter((_, i) => i % 2 === 0)
    expect(new Set(k.map((f) => f.polygon!.length)).size).toBe(1)
    expect(Math.max(...xs(0))).toBeLessThanOrEqual(0)
    expect(new Set(xs(2)).size).toBeGreaterThan(5)
    expect(Math.min(...xs(k.length - 1).slice(1, -1))).toBeGreaterThanOrEqual(100)
  })

  it('brush-write runs from the right in Arabic', () => {
    const k = step(text('سلام'), { effect: 'brush-write' }).seg!.per![0]!.k!
    expect(Math.min(...k[0]!.polygon!.filter((_, i) => i % 2 === 0))).toBeGreaterThanOrEqual(100)
  })
})

it('brush-write writes each word of mixed text along its own direction', () => {
  const per = step(text('Hello שלום'), { effect: 'brush-write' }).seg!.per!
  expect(per[0]!.k![0]!.polygon![0]).toBe(-12)
  expect(per[1]!.k![0]!.polygon![0]).toBe(112)
})

describe('contour-rise', () => {
  it('contour-rise takes a shape without an outline by its levels, and fades it in a group', () => {
    const bare = createShape({ ...box, strokeWidth: 0 })
    const s = step(bare, { effect: 'contour-rise' })
    expect(s.mask).toMatchObject({ p: 'contour-rise' })
    expect(s.parts).toBeUndefined()
    const g = {
      ...createShape(box),
      type: 'group',
      children: [{ ...bare, id: 'bare' }],
    } as unknown as GroupElement
    const { auto } = buildTimeline(page(g, { effect: 'contour-rise' }), CTX)
    expect(auto.find((k) => k.id === 'bare')!.effect).toBe('fade')
  })

  const ring = (id: string, m: number) => ({
    ...createShape({ x: m, y: m, width: 400 - 2 * m, height: 400 - 2 * m, strokeWidth: 2 }),
    id,
  })
  it('contour-rise draws a group from its outermost contour in', () => {
    const g = {
      ...createShape({ ...box, width: 400 }),
      type: 'group',
      children: [ring('peak', 150), ring('low', 0), ring('mid', 80), ring('spot', 180)],
    } as unknown as GroupElement
    const { auto } = buildTimeline(page(g, { effect: 'contour-rise' }), CTX)
    const kids = auto.filter((s) => s.id !== 'el')
    expect(kids.map((s) => s.id)).toEqual(['low', 'mid', 'peak', 'spot'])
    expect(kids.every((s) => s.effect === 'draw-on')).toBe(true)
    expect(kids[0]!.duration).toBe(1200 - 3 * 120)
  })

  it('contour-rise draws a lone line on and takes a picture level by level', () => {
    const line = step(createLine(), { effect: 'contour-rise' })
    expect(part(line, 'stroke')[0]).toMatchObject({ draw: 0 })
    expect(line.mask).toBeUndefined()
    const pic = step(createImage(box), { effect: 'contour-rise' })
    expect(pic.mask).toMatchObject({ p: 'contour-rise' })
    const map = signatureMask('contour-rise', 7, 80, 40, {})
    const levels = new Set(Array.from(map, (v) => Math.floor(v * 8)))
    expect([...levels].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(map).toEqual(signatureMask('contour-rise', 7, 80, 40, {}))
  })
})

describe('rack-focus', () => {
  const at = (depth: number, t: number, move: Partial<Page['camera']> = {}) => {
    const el = { ...createImage({ x: 0, y: 0, width: 1920, height: 1080 }), id: 'el', depth }
    const p: Page = { ...createPage(), elements: [el], camera: { move: 'rack-focus', ...move } }
    return samplePage(p, t, CTX).get('el')!
  }
  it('rack-focus pulls from the far layer to the page plane and holds there', () => {
    expect(at(-1, 0).blur ?? 0).toBe(0)
    expect(at(-1, 5000).blur).toBeCloseTo(0.005 * 1920, 2)
    expect(at(0, 0).blur).toBeCloseTo(0.005 * 1920, 2)
    expect(at(0, 5000).blur ?? 0).toBe(0)
    // a layer between is sharp on the way
    const mid = Array.from({ length: 25 }, (_, i) => at(-0.5, i * 50).blur ?? 0)
    expect(Math.min(...mid)).toBeLessThan(0.7)
    // it takes 1200 ms unless the page's camera says otherwise
    expect(at(0, 1100).blur).toBeGreaterThan(0)
    expect(at(0, 1200).blur ?? 0).toBe(0)
    expect(at(0, 1200, { duration: 4000 }).blur).toBeGreaterThan(0)
  })
  it('rack-focus keeps a far picture in its frame while it blurs', () => {
    expect(at(-1, 5000).scale).toBeGreaterThan(1)
    expect(at(-1, 5000).inset).toBeDefined()
  })
})

describe('gate-weave and neon-hum', () => {
  it('a long gate-weave keeps its specks short, a short neon-hum does not flash', () => {
    const s = step(createImage(box), { effect: 'gate-weave', trigger: 'loop', duration: 8000 })
    const seen = s.pieces![0]!.kf.filter((f) => f.opacity === 0.7)
    expect((seen[1]!.o - seen[0]!.o) * 8000).toBeLessThan(100)
    const kf = step(text('OPEN'), { effect: 'neon-hum', trigger: 'loop', duration: 500 }).kf!
    expect(kf.every((f) => (f.opacity ?? 1) === 1)).toBe(true)
  })

  it('gate-weave holds 24 frames a second, stays within its amount and loops at rest', () => {
    const s = step(createShape(box), { effect: 'gate-weave', trigger: 'loop', duration: 2000 })
    expect(s.kf).toHaveLength(49)
    expect(s.ease).toBe('steps(1,end)')
    for (const f of [s.kf![0]!, s.kf!.at(-1)!])
      expect(f).toMatchObject({ x: expect.closeTo(0, 2), y: expect.closeTo(0, 2), bright: 1 })
    for (const f of s.kf!) {
      expect(Math.abs(f.x!)).toBeLessThanOrEqual(1.2)
      expect(Math.abs(f.bright! - 1)).toBeLessThanOrEqual(0.02)
    }
  })

  it('gate-weave moves a picture in its frame, enlarged past the weave', () => {
    const s = step(createImage(box), { effect: 'gate-weave', trigger: 'loop', duration: 2000 })
    for (const f of part(s, 'picture')) {
      expect((Math.abs(f.xp!) / 100) * 800).toBeLessThan(((f.scale! - 1) * 800) / 2 + 0.01)
      expect((Math.abs(f.yp!) / 100) * 400).toBeLessThan(((f.scale! - 1) * 400) / 2 + 0.01)
    }
    expect(s.pieces).toHaveLength(2)
  })

  it('neon-hum breathes and flickers twice a period, no faster than three a second', () => {
    const kf = step(text('OPEN'), { effect: 'neon-hum', trigger: 'loop', duration: 8000 }).kf!
    expect(kf.map((f) => f.o)).toEqual([...kf.map((f) => f.o)].sort((a, b) => a - b))
    expect(kf[0]).toMatchObject({ o: 0, glow: 0, bright: 1 })
    expect(kf.at(-1)).toMatchObject({ o: 1, glow: 0, bright: 1 })
    expect(kf.filter((f) => f.glow === 5)).toHaveLength(4)
    const dips = kf.filter((f, i) => f.opacity === 0.55 && kf[i - 1]!.opacity === 1)
    expect(dips).toHaveLength(2)
  })

  it("a glow takes the text's or the shape's own colour", () => {
    const hum = { animation: anim({ effect: 'neon-hum', trigger: 'loop' }) }
    expect(glowColor({ ...text('OPEN'), color: '#ff5fb0', ...hum })).toBe('#ff5fb0')
    expect(glowColor({ ...createShape({ ...box, fill: '#ffaa00' }), ...hum })).toBe('#ffaa00')
    const ring = createShape({ ...box, fill: 'transparent', stroke: '#00ffee' })
    expect(glowColor({ ...ring, ...hum })).toBe('#00ffee')
    const fill = {
      type: 'linear' as const,
      angle: 0,
      stops: [
        { offset: 0, color: '#12ab34' },
        { offset: 1, color: '#000000' },
      ],
    }
    expect(glowColor({ ...createShape({ ...box, fill }), ...hum })).toBe('#12ab34')
    expect(glowColor(text('OPEN'))).toBeUndefined()
  })

  it('synthwave has its floor grid as a shader look; its loop is the family hum', () => {
    const choice = familyOf({ styles: ['synthwave'] }, () => undefined)
    expect(familySlots(choice).L).toBe('neon-hum')
    expect(familyVoice(choice).ambient).toContainEqual({
      effect: 'shader-bg',
      params: { preset: 'grid-floor' },
    })
  })

  it('reduced: the two loops do not play; the entrances fade', () => {
    for (const effect of ['gate-weave', 'neon-hum'] as const) {
      const p = page(createShape(box), { effect, trigger: 'loop' })
      expect(reduceTimeline(buildTimeline(p, CTX), 'reduced').loops ?? [], effect).toEqual([])
    }
    for (const effect of ['scan', 'brush-write', 'contour-rise'] as const) {
      const [s] = reduceTimeline(buildTimeline(page(text('Ink'), { effect }), CTX), 'reduced').auto
      expect(s, effect).toMatchObject({ duration: 200 })
      expect(s!.seg ?? s!.mask ?? s!.ov, effect).toBeUndefined()
    }
  })
})
