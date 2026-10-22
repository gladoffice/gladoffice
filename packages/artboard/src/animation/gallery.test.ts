// SPDX-License-Identifier: Apache-2.0
// The gallery effects (docs/spec/motion.md, 9.13): members of an effect on a group,
// radial stagger, rings, quake, needle, neon strike, skew settle, deal, explode, inscribe,
// pendulum, the flicker loops, letters converging, the compare and the row build.
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createLine, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { EFFECTS } from './effects/index'
import { frameAt, isRest, withEnds, type MotionFrame } from './frame'
import { radialStagger, originPoint } from './orders'
import { reduceTimeline } from './reduce'
import { samplePage, segmentFrames, stepFrame, type ElementState } from './sample'
import { buildTimeline, compileEffect, listedSteps, previewTimeline, type Step } from './timeline'

const SIZE = { width: 1920, height: 1080 }
const CTX = { ...SIZE, seed: 'gallery' }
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
const tiles = (n: number, size = 100, gap = 20) =>
  Array.from({ length: n }, (_, i) =>
    createShape(box((i % 4) * (size + gap), Math.floor(i / 4) * (size + gap), size, size)),
  )
/** when each member step starts, by element id */
function starts(steps: Step[]): Map<string, number> {
  const out = new Map<string, number>()
  let at = 0
  for (const s of steps) {
    at += s.delay
    if (!out.has(s.id)) out.set(s.id, at)
  }
  return out
}

export const GALLERY = [
  'radial-stagger',
  'ripple-ring',
  'quake',
  'needle-sweep',
  'neon-strike',
  'skew-settle',
  'deal',
  'explode',
  'callout-draw',
  'inscribe',
  'pendulum',
  'fire-flicker',
  'lamp-flicker',
  'letters-converge',
  'slider-reveal',
  'row-build',
] as const

describe('members and orders', () => {
  it('radial-stagger delays children by their distance from the origin with a seeded jitter', () => {
    const boxes = [box(0, 0, 10, 10), box(100, 0, 10, 10), box(300, 0, 10, 10)]
    expect(radialStagger(boxes, { origin: 'left', spread: 300 })).toEqual([0, 100, 300])
    expect(radialStagger(boxes, { origin: 'right', spread: 300 })).toEqual([300, 200, 0])
    expect(originPoint(boxes, '50,0')).toEqual({ x: 155, y: 0 })
    const a = radialStagger(boxes, { origin: 'left', spread: 300, jitter: 70, seed: 3 })
    expect(a).toEqual(radialStagger(boxes, { origin: 'left', spread: 300, jitter: 70, seed: 3 }))
    expect(a).not.toEqual([0, 100, 300])
    expect(Math.min(...a)).toBe(0)

    // on a group: the centre child first, the corners last, the whole within the run
    const g = group(tiles(9, 100, 20).slice(0, 9), {
      effect: 'radial-stagger',
      duration: 1400,
      params: { jitter: 0 },
    })
    const t = buildTimeline(page([g]), CTX)
    const at = starts(t.auto)
    expect(at.get('g')).toBe(0)
    const ids = g.children.map((c) => c.id)
    const near = ids.reduce((m, id) => (at.get(id)! < at.get(m)! ? id : m))
    expect(at.get(near)).toBe(0)
    let end = 0
    let start = 0
    for (const s of t.auto) {
      start += s.delay
      end = Math.max(end, start + s.duration)
    }
    expect(end).toBeLessThanOrEqual(1400)
    // each child pops from 55 % past its size and lands at rest
    const s = samplePage(page([g]), 1400, CTX)
    for (const id of ids) expect(isRest(s.get(id)!)).toBe(true)
    const kid = t.auto.find((x) => x.id === ids[0])!
    expect(kid.kf![0]).toMatchObject({ opacity: 0, scale: 0.55 })
    // `of` and `dir`: the children wipe down
    const w = group(tiles(4), { effect: 'radial-stagger', params: { of: 'wipe', dir: 'top' } })
    const wt = buildTimeline(page([w]), CTX)
    expect(wt.auto.find((x) => x.id === 'k1')!.kf![0]!.inset).toEqual([0, 0, 100, 0])
  })

  it('an effect on a group plays on its children and is listed once', () => {
    const g = group(tiles(4), { effect: 'deal', duration: 1200 })
    const p = page([g])
    expect(listedSteps(p).map((s) => s.id)).toEqual(['g'])
    const t = buildTimeline(p, CTX)
    expect(t.auto.filter((s) => s.member).map((s) => s.id)).toEqual(['k0', 'k1', 'k2', 'k3'])
    // the Animate panel's preview plays it on the children too
    const pv = previewTimeline(p, ['g'], { effect: 'deal', duration: 1200 }, CTX)
    expect(pv.auto.map((s) => s.id)).toEqual(['g', 'k0', 'k1', 'k2', 'k3'])
    // a following step keeps its own start
    const after = { ...createShape(), id: 'after', animation: anim({ order: 1, delay: 100 }) }
    const t2 = buildTimeline(page([g, after]), CTX)
    expect(starts(t2.auto).get('after')).toBe(100)
  })
})

describe('the gallery effects', () => {
  it('ripple rings grow from the point and fade, gap ms apart', () => {
    const at = one(createShape(box(400, 400, 80, 80)), {
      effect: 'ripple-ring',
      duration: 1800,
    })
    const early = at(100).pieces!
    expect(early).toHaveLength(3)
    expect(early.every((p) => p.look === 'ring')).toBe(true)
    // centred on the element, `radius` 3 × its half size, at least 60 px
    expect(early[0]!.x + early[0]!.w / 2).toBe(40)
    expect(early[0]!.w).toBe(240)
    // the first ring has grown, the third has not started
    expect(early[0]!.frame.scale!).toBeGreaterThan(0.2)
    expect(early[2]!.frame.opacity).toBe(0)
    const late = at(1750).pieces!
    expect(late[0]!.frame.opacity!).toBeLessThan(0.05)
    // the element itself does not move
    expect(isRest(at(600))).toBe(true)
    expect(EFFECTS['ripple-ring']!.pptx).toBeNull()
  })

  it('quake attacks and decays to rest; the page variant shakes the page', () => {
    const at = one(createShape(box(400, 400, 300, 200)), { effect: 'quake', duration: 2400 })
    expect(Math.hypot(at(0).x ?? 0, at(0).y ?? 0)).toBeLessThan(0.5)
    const peak = Math.max(...Array.from({ length: 120 }, (_, i) => Math.abs(at(i * 20).x ?? 0)))
    expect(peak).toBeGreaterThan(6)
    expect(peak).toBeLessThan(20)
    expect(Math.abs(at(2380).x ?? 0)).toBeLessThan(0.3)
    expect(isRest(at(2400))).toBe(true)
    // seeded: the same again
    expect(at(700)).toEqual(at(700))
    const page = one(createShape(box(400, 400, 300, 200)), {
      effect: 'quake',
      duration: 2400,
      params: { page: true },
    })
    expect(Math.hypot(...page(700).shake!)).toBeGreaterThan(1)
    expect(page(700).x ?? 0).toBe(0)
  })

  it('the needle springs past its value and settles about its pivot', () => {
    const needle = createShape(box(900, 300, 20, 200))
    const at = one(needle, { effect: 'needle-sweep', duration: 1600 })
    expect(at(0).rotate).toBe(-120)
    const turns = Array.from({ length: 80 }, (_, i) => at(i * 20).rotate ?? 0)
    // overshoots the value, then settles
    expect(Math.max(...turns)).toBeGreaterThan(10)
    expect(Math.abs(at(1590).rotate ?? 0)).toBeLessThan(1)
    expect(isRest(at(1600))).toBe(true)
    // about the bottom of the needle: the bottom centre stays put
    const f = at(300)
    const a = ((f.rotate ?? 0) * Math.PI) / 180
    const bottom = { x: -100 * Math.sin(a), y: 100 * Math.cos(a) }
    expect((f.x ?? 0) + bottom.x).toBeCloseTo(0, 1)
    expect((f.y ?? 0) + bottom.y).toBeCloseTo(100, 1)
    // as a loop: a slow quiver
    const loop = one(needle, { effect: 'needle-sweep', duration: 6500, trigger: 'loop' })
    expect(Math.abs(loop(1625).rotate ?? 0)).toBeLessThanOrEqual(0.61)
  })

  it('neon strike flickers each letter in steps and ends lit', () => {
    const text = createText({ text: 'NIGHT MARKET', ...box(100, 100, 900, 160) })
    const s = compileEffect({ effect: 'neon-strike', duration: 1600 }, { ...text, id: 't' }, CTX, {
      text: text.text,
    })
    const per = s.seg!.per!
    expect(s.seg!.by).toBe('grapheme')
    expect(per).toHaveLength(11)
    const step = { id: 't', effect: 'neon-strike', delay: 0, duration: 1600, ...s } as Step
    // every letter is dark at the start and lit at the end, glow gone
    const start = segmentFrames(step, 0)
    const end = segmentFrames(step, 1600)
    expect(start.every((f) => f.opacity === 0)).toBe(true)
    expect(end.every((f) => f.opacity === 1 && (f.glow ?? 0) === 0)).toBe(true)
    // stepped: a letter's level holds between its steps
    const levels = new Set(
      Array.from({ length: 160 }, (_, i) => segmentFrames(step, i * 10)[0]!.opacity),
    )
    expect(levels.size).toBeGreaterThan(3)
    // seeded: another element strikes otherwise
    const other = compileEffect(
      { effect: 'neon-strike', duration: 1600 },
      { ...text, id: 'u' },
      CTX,
      { text: text.text },
    )
    expect(other.seg!.per).not.toEqual(per)
    // a picture strikes as one
    const whole = one(createShape(box(0, 0, 200, 100)), { effect: 'neon-strike', duration: 1200 })
    expect(whole(0).opacity).toBe(0)
    expect(whole(1200).opacity ?? 1).toBe(1)
  })

  it('skew-settle shears and kicks past level before resting', () => {
    const at = one(createShape(box(200, 300, 800, 200)), { effect: 'skew-settle', duration: 950 })
    expect(at(0)).toMatchObject({ opacity: 0, skew: [0, 2.4] })
    expect(at(0).y).toBeCloseTo(48, 0)
    const sk = Array.from({ length: 95 }, (_, i) => at(i * 10).skew?.[1] ?? 0)
    expect(Math.min(...sk)).toBeLessThan(-0.1)
    expect(isRest(at(950))).toBe(true)
    const side = one(createText({ text: 'GO', ...box(200, 300, 800, 200) }), {
      effect: 'skew-settle',
      duration: 750,
      params: { from: 'left' },
    })
    expect(side(0).skew![0]).toBe(-18)
    expect(side(0).x!).toBeLessThan(-150)
    expect(EFFECTS['skew-settle']!.pptx).toEqual({
      effect: 'flyIn',
      direction: 'bottom',
      lossy: true,
    })
  })

  it('deal waits on the stack and deals each child in turn', () => {
    const g = group(tiles(4), { effect: 'deal', duration: 1200, params: { stagger: 200 } })
    const at = (t: number) => samplePage(page([g]), t, CTX)
    // at the start every card is on the stack at the group's centre: the first card's
    // centre (50, 50) is moved to the group's (230, 110)
    const s0 = at(0)
    expect(s0.get('k0')!.visible).toBe(true)
    expect(s0.get('k0')!.x).toBeCloseTo(230 - 50, 0)
    expect(s0.get('k3')!.x).toBeCloseTo(230 - 410, 0)
    // the first card leaves first; the last still waits
    const s1 = at(400)
    expect(Math.abs(s1.get('k0')!.x! - 180)).toBeGreaterThan(5)
    expect(s1.get('k3')!.x).toBeCloseTo(230 - 410, 0)
    const end = at(1200)
    for (const id of ['k0', 'k1', 'k2', 'k3']) expect(isRest(end.get(id)!)).toBe(true)
  })

  it('explode spreads the parts, then draws the callouts', () => {
    const parts = [
      createShape(box(0, 0, 100, 100)),
      createShape(box(300, 0, 100, 100)),
      createShape(box(600, 0, 100, 100)),
    ]
    const leader = createLine({ ...box(650, 120, 10, 80) })
    const label = createText({ text: 'Plate', ...box(600, 210, 160, 40) })
    const g = group([...parts, leader, label], { effect: 'explode', duration: 1800 })
    const at = (t: number) => samplePage(page([g]), t, CTX)
    // the parts start gathered on the group's centre along x (380)
    const s0 = at(0)
    expect(s0.get('k0')!.x).toBeCloseTo(380 - 50, 0)
    expect(s0.get('k2')!.x).toBeCloseTo(380 - 650, 0)
    // the callouts wait until the parts are 80 % settled
    const t = buildTimeline(page([g]), CTX)
    const st = starts(t.auto)
    expect(st.get('k3')!).toBeGreaterThan(900)
    expect(st.get('k4')).toBe(st.get('k3'))
    expect(t.auto.find((s) => s.id === 'k3')!.effect).toBe('draw-on')
    expect(t.auto.find((s) => s.id === 'k4')!.effect).toBe('fade')
    // lifted on the way, at rest at the end
    expect(at(500).get('k2')!.lift!).toBeGreaterThan(0)
    for (const id of ['k0', 'k1', 'k2', 'k4']) expect(isRest(at(1800).get(id)!)).toBe(true)
    // callout-draw alone: the line and its label together
    const c = group([leader, label], { effect: 'callout-draw', duration: 900 })
    const cs = starts(buildTimeline(page([c]), CTX).auto)
    expect(cs.get('k0')).toBe(0)
    expect(cs.get('k1')).toBe(0)
  })

  it('inscribe draws stroke after stroke with a nib', () => {
    const a = createLine({ ...box(0, 0, 400, 20) })
    const b = createLine({ ...box(0, 100, 100, 20) })
    const word = createText({ text: 'Seal', ...box(0, 200, 200, 60) })
    const g = group([a, b, word], { effect: 'inscribe', duration: 2000 })
    const t = buildTimeline(page([g]), CTX)
    const st = starts(t.auto)
    const steps = t.auto.filter((s) => s.member)
    // the long stroke runs longer; the next starts before it is done (overlap)
    const sa = steps.find((s) => s.id === 'k0')!
    const sb = steps.find((s) => s.id === 'k1')!
    expect(sa.duration).toBeGreaterThan(sb.duration)
    expect(st.get('k1')!).toBeLessThan(sa.duration)
    expect(st.get('k1')!).toBeGreaterThan(0)
    expect(st.get('k2')!).toBeGreaterThan(st.get('k1')!)
    // strokes draw (their stroke part) with a nib riding the head
    expect(sa.parts!.map((p) => p.part)).toContain('stroke')
    expect(sa.pieces![0]!.look).toBe('dot')
    expect(t.auto.find((s) => s.id === 'k2')!.effect).toBe('wipe')
    // the whole within the run
    let end = 0
    let at = 0
    for (const s of t.auto) {
      at += s.delay
      end = Math.max(end, at + s.duration)
    }
    expect(end).toBeLessThanOrEqual(2000)
    const mid = samplePage(page([g]), sa.duration * 0.3, CTX)
    expect(mid.get('k0@stroke')!.draw!).toBeGreaterThan(0.1)
    expect(mid.get('k0@stroke')!.draw!).toBeLessThan(0.6)
  })

  it('the pendulum swing decays to rest; as a loop it repeats', () => {
    const el = createShape(box(500, 100, 60, 300))
    const at = one(el, { effect: 'pendulum', duration: 4000 })
    expect(Math.abs(at(0).rotate!)).toBe(18)
    const swing = (t0: number) =>
      Math.max(...Array.from({ length: 70 }, (_, i) => Math.abs(at(t0 + i * 20).rotate ?? 0)))
    expect(swing(0)).toBeGreaterThan(swing(2000))
    expect(swing(2000)).toBeGreaterThan(0.1)
    expect(isRest(at(4000))).toBe(true)
    // about its top: the top centre stays put
    const f = at(350)
    const a = ((f.rotate ?? 0) * Math.PI) / 180
    expect((f.x ?? 0) + 150 * Math.sin(a)).toBeCloseTo(0, 1)
    const loop = one(el, { effect: 'pendulum', duration: 3000, trigger: 'loop' })
    expect(loop(5000).rotate).toBeCloseTo(loop(8000).rotate!, 3)
    expect(Math.abs(loop(5700).rotate!)).toBeLessThanOrEqual(6)
  })

  it('the flicker loops are periodic', () => {
    for (const id of ['fire-flicker', 'lamp-flicker'] as const) {
      const d = EFFECTS[id]!.duration
      const at = one(createShape(box(0, 0, 300, 300)), { effect: id, duration: d, trigger: 'loop' })
      const a = at(0)
      const b = at(d)
      for (const k of ['opacity', 'bright', 'glow'] as const)
        if (a[k] !== undefined) expect(b[k]!, `${id} ${k}`).toBeCloseTo(a[k]!, 2)
      const values = Array.from({ length: 60 }, (_, i) => at((i * d) / 60))
      expect(new Set(values.map((v) => v.opacity ?? v.bright)).size, id).toBeGreaterThan(10)
    }
    const fire = one(createShape(box(0, 0, 300, 300)), {
      effect: 'fire-flicker',
      duration: 6000,
      trigger: 'loop',
    })
    expect(fire(1234).glow!).toBeGreaterThan(0)
  })

  it("letters converge on the text's centre", () => {
    const text = createText({ text: 'LUTHIER', ...box(100, 100, 900, 160) })
    const s = compileEffect(
      { effect: 'letters-converge', duration: 1800 },
      { ...text, id: 't' },
      CTX,
      { text: text.text },
    )
    const step = { id: 't', effect: 'letters-converge', delay: 0, duration: 1800, ...s } as Step
    const f0 = segmentFrames(step, 0)
    expect(f0).toHaveLength(7)
    // symmetric about the centre letter, which does not move
    expect(f0[3]!.xp).toBeCloseTo(0, 5)
    expect(f0[0]!.xp!).toBeLessThan(0)
    expect(f0[0]!.xp!).toBeCloseTo(-f0[6]!.xp!, 5)
    expect(f0.every((f) => f.opacity === 0)).toBe(true)
    // in reading order: the first letter is further along
    const mid = segmentFrames(step, 400)
    expect(mid[0]!.opacity!).toBeGreaterThan(mid[6]!.opacity!)
    expect(segmentFrames(step, 1800).every((f) => isRest(f))).toBe(true)
  })

  it('slider-reveal uncovers to its split, holds and ends whole; the handle rides the edge', () => {
    const at = one(createShape(box(100, 100, 800, 500)), {
      effect: 'slider-reveal',
      duration: 2400,
    })
    expect(at(0).inset).toEqual([0, 100, 0, 0])
    expect(at(1200).inset![1]).toBeCloseTo(50, 0)
    expect(isRest(at(2400))).toBe(true)
    const handle = (t: number) =>
      samplePage(
        page([
          {
            ...createShape(box(100, 100, 800, 500)),
            id: 'el',
            animation: anim({ effect: 'slider-reveal', duration: 2400 }),
          },
        ]),
        t,
        CTX,
      ).get('el@handle')!
    // the handle sits on the edge: at 50 % of the box, 400 px from its left
    expect(handle(1200).x).toBeCloseTo(400, 0)
    expect(handle(1200).opacity).toBe(1)
    expect(handle(2400)?.opacity ?? 0).toBe(0)
    expect(EFFECTS['slider-reveal']!.drag).toBe(true)
  })

  it('row-build uncovers in hard rows', () => {
    const at = one(createShape(box(0, 0, 400, 80)), { effect: 'row-build', duration: 700 })
    // 80 px in 8 px rows: ten rows, each held
    const tops = Array.from({ length: 70 }, (_, i) => at(i * 10).inset![2])
    const levels = [...new Set(tops)]
    expect(levels.length).toBeLessThanOrEqual(11)
    expect(levels.every((v) => Math.abs(v / 10 - Math.round(v / 10)) < 1e-6)).toBe(true)
    expect(isRest(at(700))).toBe(true)
  })
})

/** luminance as flashes are counted (humour.test.ts), with brightness */
const lum = (f: MotionFrame) => (f.opacity ?? 1) * (f.bright ?? 1)

/** the most flashes in any one second of a luminance curve sampled at `hz` */
function flashes(curve: number[], hz: number): number {
  const turns: number[] = []
  let anchor = curve[0]!
  let dir = 0
  curve.forEach((v, i) => {
    const d = v - anchor
    if (Math.abs(d) < 0.1) return
    const now = Math.sign(d)
    if (now !== dir) turns.push(i)
    dir = now
    anchor = v
  })
  let most = 0
  for (let i = 0; i < turns.length; i++) {
    let n = 0
    while (i + n < turns.length && turns[i + n]! - turns[i]! < hz) n++
    most = Math.max(most, Math.floor(n / 2))
  }
  return most
}

describe('safety, reduced motion and PowerPoint', () => {
  it('no gallery effect flashes more than three times a second', () => {
    const hz = 120
    const text = { ...createText({ text: 'OPEN ALL NIGHT', ...box(0, 0, 900, 160) }), id: 'f' }
    for (const id of ['neon-strike', 'fire-flicker', 'lamp-flicker', 'quake'] as const) {
      for (let seed = 0; seed < 10; seed++) {
        const loop = EFFECTS[id]!.kind === 'loop'
        const duration = EFFECTS[id]!.duration
        const step = {
          id: 'f',
          effect: id,
          duration,
          delay: 0,
          ...compileEffect(
            { effect: id, duration, ...(loop ? { trigger: 'loop' as const } : {}) },
            text,
            { ...SIZE, seed: `seed ${seed}` },
            { text: text.text },
          ),
          ...(loop ? { kind: 'loop' as const } : {}),
        } as Step
        const t = Array.from({ length: 4 * hz }, (_, i) => (i * 1000) / hz)
        expect(
          flashes(
            t.map((ms) => lum(stepFrame(step, ms))),
            hz,
          ),
          id,
        ).toBeLessThanOrEqual(3)
        if (step.seg?.per) {
          const frames = t.map((ms) => segmentFrames(step, ms))
          for (let k = 0; k < step.seg.n!; k++)
            expect(
              flashes(
                frames.map((f) => lum(f[k]!)),
                hz,
              ),
              `${id} letter ${k}`,
            ).toBeLessThanOrEqual(3)
        }
      }
    }
    // samples each effect at 120 Hz on ten seeds: slow on a loaded machine
  }, 30_000)

  it('the gallery effects fade under reduced motion and are listed in the PowerPoint notice', () => {
    for (const id of GALLERY) {
      const e = EFFECTS[id]!
      expect(e, id).toBeDefined()
      const loopy = e.kind === 'loop' || e.kind === 'emphasis'
      expect(e.reduced, id).toBe(loopy ? 'none' : 'fade')
      expect(e.pptx === null || e.pptx.lossy === true, id).toBe(true)
      // each module stays small
      const file = `./effects/${id}.ts`
      const src = (() => {
        try {
          return readFileSync(new URL(file, import.meta.url))
        } catch {
          return null
        }
      })()
      if (src) expect(gzipSync(src).length, id).toBeLessThan(2048)
    }
    // a group's members fade in 200 ms, at most 40 ms apart
    const g = group(tiles(4), { effect: 'deal', duration: 1200 })
    const t = reduceTimeline(buildTimeline(page([g]), CTX), 'reduced')
    for (const s of t.auto.filter((x) => x.member)) {
      expect(s.duration).toBe(200)
      expect(s.delay).toBeLessThanOrEqual(40)
      expect(withEnds(s.kf!)[0]!.opacity).toBe(0)
    }
    expect(frameAt(withEnds([{ o: 0, skew: [10, 0] }]), 0.5).skew).toEqual([5, 0])
  })
})
