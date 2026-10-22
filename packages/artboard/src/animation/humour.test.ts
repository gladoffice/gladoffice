// SPDX-License-Identifier: Apache-2.0
// The humour families' effects (docs/spec/motion.md, 3.12 and 9.8): their sampled looks,
// their loops' 5 s stop, flash safety, reduced motion and the kitsch transitions.
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { EFFECTS } from './effects/index'
import { KITSCH_TRANSITIONS, PLAYED_TRANSITIONS, TRANSITIONS } from './effects/transitions'
import { exportAnimationCss, ANIMATION_CSS, transitionAnimation } from './keyframes'
import { buildTimeline, compileEffect, type Step } from './timeline'
import { samplePage, stepFrame, type ElementState } from './sample'
import { reduceTimeline } from './reduce'
import { frameAt, isRest, withEnds } from './frame'

const SIZE = { width: 1920, height: 1080 }
const W = SIZE.width
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[], over: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements,
  ...over,
})
/** one element with one effect, sampled at `t` */
function one(el: CanvasElement, a: Partial<ElementAnimation>, seed = 'tmpl') {
  // a fixed id: an effect's randomness is seeded by the element's id, which the factories make random
  const p = page([{ ...el, id: 'el', animation: anim(a) }])
  return (t: number): ElementState => samplePage(p, t, { ...SIZE, seed }).get('el')!
}
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

const HUMOUR = [
  'window-drag',
  'popup-slam',
  'wordart-bounce',
  'caption-slam',
  'crash-zoom',
  'annotate',
  'tier-drop',
  'chat-pop',
  'danmaku',
  'deep-fry',
  'blink',
  'rainbow-cycle',
  'glitter',
  'stuck-progress',
  'hourglass',
  'fireworks',
  'cursor-trail',
] as const

describe('the humour entrances', () => {
  it('a dialog slams in three frames and shakes twice', () => {
    const at = one(createShape(box(600, 300, 400, 240)), { effect: 'popup-slam', duration: 1000 })
    expect(at(50)).toMatchObject({ visible: true, opacity: 1, scale: 0.3, x: 0 })
    expect(at(180)).toMatchObject({ scale: 1.08 })
    expect(at(300)).toMatchObject({ scale: 1, x: 0 })
    expect([400, 520, 650, 780].map((t) => at(t).x)).toEqual([6, -6, 6, -6])
    expect(at(900)).toMatchObject({ scale: 1, x: 0 })
    expect(isRest(at(1000))).toBe(true)
    // on threes: the frame holds for 125 ms
    expect(at(410)).toEqual(at(490))
  })

  it('a caption slams and the page shakes for four frames', () => {
    const caption = createText({ text: 'WHEN THE', ...box(200, 100, 1200, 160) })
    const at = one(caption, { effect: 'caption-slam', duration: 500 })
    expect(at(20)).toMatchObject({ opacity: 1, scale: 1.4, shake: [0, 0] })
    const sizes = [100, 180, 260, 340].map((t) => Math.hypot(...at(t).shake!))
    expect(at(100).scale).toBe(1)
    expect(sizes[0]).toBeGreaterThan(5)
    expect(sizes[0]).toBeLessThanOrEqual(10)
    for (let i = 1; i < 4; i++) expect(sizes[i]).toBeLessThan(sizes[i - 1]!)
    expect(at(430).shake).toEqual([0, 0])
    // the directions are seeded
    const other = one(caption, { effect: 'caption-slam', duration: 500 }, 'other')
    expect(other(100).shake).not.toEqual(at(100).shake)
    expect(one(caption, { effect: 'caption-slam', duration: 500 })(100)).toEqual(at(100))
  })

  it('a window is dragged in on threes with fading trail copies', () => {
    const win = createShape(box(500, 200, 600, 400))
    const at = one(win, { effect: 'window-drag', duration: 1000 })
    expect(at(0).x).toBeCloseTo(-0.25 * W, 6)
    expect(Math.abs(at(0).y! - 0.08 * 1080)).toBeLessThanOrEqual(0.02 * 1080)
    expect(at(130)).toEqual(at(240))
    expect(at(130).x).not.toBe(at(260).x)
    // a copy shows where the window was a frame before, at half strength
    const now = at(400)
    expect(now.pieces).toHaveLength(3)
    const [first] = now.pieces!
    expect(first).toMatchObject({ look: 'ghost', w: 600, h: 400 })
    expect(first!.frame.opacity).toBeCloseTo(0.5, 5)
    expect(first!.frame.x).toBeCloseTo(at(260).x!, 1)
    // landed: the copies are gone
    expect(at(950).pieces!.every((p) => p.frame.opacity === 0)).toBe(true)
    expect(isRest(at(1000))).toBe(true)
    const plain = one(win, { effect: 'window-drag', duration: 1000, params: { trail: false } })
    expect(plain(400).pieces).toBeUndefined()
  })

  it('crash zoom punches into its focus inside the frame and releases', () => {
    const pic = createImage(box(400, 100, 800, 600))
    const at = one(pic, { effect: 'crash-zoom', duration: 1600 })
    expect(at(60)).toMatchObject({ opacity: 1, scale: 1, blur: 0 })
    expect(at(140)).toMatchObject({ scale: 1.4, blur: 3 })
    expect(at(400)).toMatchObject({ scale: 2.2, blur: 1 })
    expect(at(800)).toMatchObject({ scale: 2.2, blur: 0 })
    // the focus (0.5, 0.4 of the box) stays put; the visible part is the frame
    const f = at(800)
    const screen = (u: number, size: number, d: number) =>
      size / 2 + (u - 0.5) * size * f.scale! + d
    expect(screen(0.5, 800, f.x!)).toBeCloseTo(400, 6)
    expect(screen(0.4, 600, f.y!)).toBeCloseTo(240, 6)
    const [top, right, bottom, left] = f.inset!
    expect(screen(left / 100, 800, f.x!)).toBeCloseTo(0, 1)
    expect(screen(1 - right / 100, 800, f.x!)).toBeCloseTo(800, 1)
    expect(screen(top / 100, 600, f.y!)).toBeCloseTo(0, 1)
    expect(screen(1 - bottom / 100, 600, f.y!)).toBeCloseTo(600, 1)
    expect(at(1450).scale).toBeLessThan(2.2)
    expect(isRest(at(1600))).toBe(true)
  })

  it('annotate draws a circle in one sweep from a seeded start', () => {
    const ring = createShape(box(700, 300, 300, 200))
    const at = one(ring, { effect: 'annotate', duration: 450 })
    const angle = (poly: number[], i: number) =>
      Math.atan2(poly[2 * i + 1]! - 50, poly[2 * i]! - 50)
    const start = at(10).polygon!
    // nothing swept yet: every point at the start angle
    expect(new Set(start.slice(2).map((v) => Math.round(v)))).not.toHaveProperty('size', 0)
    expect(angle(start, 1)).toBeCloseTo(angle(start, 25), 5)
    const mid = at(200).polygon!
    expect(mid).toHaveLength(start.length)
    expect(angle(mid, 1)).toBeCloseTo(angle(start, 1), 5)
    expect(angle(mid, 25)).not.toBeCloseTo(angle(start, 1), 1)
    expect(Math.abs(at(100).rotate!)).toBe(0.6)
    expect(isRest(at(450))).toBe(true)
    const elsewhere = one(ring, { effect: 'annotate', duration: 450 }, 'other')(10).polygon!
    expect(angle(elsewhere, 1)).not.toBeCloseTo(angle(start, 1), 3)
    // an underline is wiped from its side
    const line = one(ring, { effect: 'annotate', duration: 450, params: { shape: 'underline' } })
    expect(line(10).inset).toEqual([0, 100, 0, 0])
    expect(line(200).inset![1]).toBeLessThan(100)
  })

  it('tier drop falls from above the page, squashes and settles; the worst row wobbles', () => {
    const card = createShape(box(300, 500, 140, 140))
    const at = one(card, { effect: 'tier-drop', duration: 1530 })
    const start = at(0)
    expect(500 + start.y! + 140).toBeLessThan(0)
    let squashed = false
    for (let t = 0; t < 1530; t += 20) {
      const f = at(t)
      // never below its row (its bottom stays on the row when squashed)
      expect(f.y! - ((1 - f.squash!) * 140) / 2).toBeLessThanOrEqual(1e-6)
      if (f.squash! < 0.95) squashed = true
      expect(f.rotate).toBe(0)
    }
    expect(squashed).toBe(true)
    expect(isRest(at(1530))).toBe(true)
    const worst = one(card, { effect: 'tier-drop', duration: 1530, params: { wobble: true } })
    expect(
      Math.max(...[800, 900, 1000, 1100].map((t) => Math.abs(worst(t).rotate!))),
    ).toBeGreaterThan(0.5)
  })

  it('chat pop types for a seeded time, then pops from its side', () => {
    const typed = (seed: string, x = 100) => {
      const at = one(
        createShape(box(x, 600, 500, 90)),
        { effect: 'chat-pop', duration: 1300 },
        seed,
      )
      let t = 0
      while (at(t).opacity === 0) t += 10
      return { t, at }
    }
    const times = ['a', 'b', 'c', 'd', 'e', 'f'].map((s) => typed(s).t)
    for (const t of times) {
      expect(t).toBeGreaterThanOrEqual(500)
      expect(t).toBeLessThanOrEqual(930)
    }
    expect(new Set(times).size).toBeGreaterThan(1)
    const left = typed('a')
    // typing: three grey dots at the lower left, then gone
    const dots = left.at(100).pieces!
    expect(dots.map((d) => d.look)).toEqual(['dot', 'dot', 'dot'])
    expect(dots[0]!.color).toBe('#8e8e93')
    expect(dots[0]!.x).toBeLessThan(100)
    expect(dots.some((d) => d.frame.opacity! > 0)).toBe(true)
    expect(left.at(left.t + 20).pieces!.every((d) => d.frame.opacity === 0)).toBe(true)
    // it grows out of its lower-left corner; a bubble on the right from its lower right
    expect(left.at(left.t + 20).x).toBeLessThan(0)
    expect(typed('a', 1300).at(left.t + 20).x).toBeGreaterThan(0)
    expect(isRest(left.at(1300))).toBe(true)
  })

  it('stuck progress jumps to 99 %, holds, then fills', () => {
    const bar = createShape(box(200, 500, 1000, 40))
    const at = one(bar, { effect: 'stuck-progress', duration: 3200 })
    const levels = Array.from({ length: 32 }, (_, i) => 100 - at(i * 100).inset![1])
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]!)
    expect(new Set(levels.filter((l) => l > 0 && l < 99)).size).toBeGreaterThanOrEqual(3)
    expect(100 - at(2000).inset![1]).toBe(99)
    expect(100 - at(3150).inset![1]).toBe(100)
    expect(at(1010)).toEqual(at(1110))
    const stuck = one(bar, { effect: 'stuck-progress', duration: 3200, params: { stuck: true } })
    expect(100 - stuck(3150).inset![1]).toBe(99)
  })

  it('wordart bounces in, then waves and cycles its hue as a loop', () => {
    const title = createText({ text: 'WELCOME!!', ...box(300, 200, 1000, 200) })
    const at = one(title, { effect: 'wordart-bounce', duration: 900 })
    expect(at(0).y).toBeLessThan(-100)
    expect(at(0).hue).toBe(180)
    expect(isRest(at(900))).toBe(true)
    const wave = one(title, { effect: 'wordart-bounce', duration: 4000, trigger: 'loop' })
    expect(wave(1000).hue).toBeCloseTo(90, 0)
    expect(Math.abs(wave(250).y!)).toBeGreaterThan(10)
    expect(wave(250).opacity).toBeUndefined()
    // one 4 s period fits in the 5 s stop
    expect(isRest(wave(4100))).toBe(true)
  })
})

describe('the humour loops', () => {
  it('danmaku flies each paragraph right to left in seeded lanes', () => {
    const comments = createText({ text: 'lol\n666\nfirst!', ...box(100, 120, 900, 300) })
    const p = page([
      { ...comments, animation: anim({ effect: 'danmaku', duration: 8000, trigger: 'loop' }) },
    ])
    const loops = buildTimeline(p, { ...SIZE, seed: 'tmpl' }).loops!
    expect(loops.map((s) => s.paragraph)).toEqual([0, 1, 2])
    expect(loops.every((s) => s.reps === undefined)).toBe(true)
    const speeds = loops.map((s, i) => {
      const xs = s.kf!.map((f) => f.x!)
      expect(Math.max(...xs)).toBeCloseTo(W - 100, 6)
      expect(Math.min(...xs)).toBeCloseTo(-1000, 6)
      // in one of six lanes of the box
      const rest = 120 + ((i + 0.5) * 300) / 3
      const lane = ((s.kf![0]!.y! + rest - 120) / 300) * 6 - 0.5
      expect(Math.abs(lane - Math.round(lane))).toBeLessThan(1e-6)
      const fly = s.kf!.filter((f) => f.opacity === 1)
      return fly.length
    })
    expect(speeds.length).toBe(3)
    const states = samplePage(p, 3000, { ...SIZE, seed: 'tmpl' })
    expect(states.get(`${comments.id}#1`)).toBeDefined()
    // a line flies leftwards
    const s0 = loops[0]!
    const flying = [0.2, 0.3, 0.4, 0.5, 0.6].map((o) => frameAt(s0.kf!, o))
    const shown = flying.filter((f) => f.opacity === 1).map((f) => f.x!)
    for (let i = 1; i < shown.length; i++) expect(shown[i]).toBeLessThan(shown[i - 1]!)
  })

  it('deep fry pulses and jitters on threes', () => {
    const pic = createImage(box(0, 0, 800, 800))
    const at = one(pic, { effect: 'deep-fry', duration: 1000, trigger: 'loop' })
    expect(at(250).saturate).toBeCloseTo(1.8, 1)
    expect(at(500).saturate).toBeCloseTo(1, 1)
    for (const t of [130, 380, 640, 900]) {
      const f = at(t)
      expect(Number.isInteger(f.x)).toBe(true)
      expect(Math.abs(f.x!)).toBeLessThanOrEqual(2)
    }
    expect(at(130)).toEqual(at(240))
    expect(isRest(at(5100))).toBe(true)
  })

  it('blink is on at rest and at its end', () => {
    const label = createText({ text: 'NEW!' })
    const at = one(label, { effect: 'blink', duration: 1000, trigger: 'loop' })
    expect(at(100).opacity).toBe(1)
    expect(at(600).opacity).toBe(0)
    expect(at(1100).opacity).toBe(1)
    expect(at(4600).opacity).toBe(0)
    expect(isRest(at(5000))).toBe(true)
    expect(at(5000).visible).toBe(true)
  })

  it('rainbow cycle turns the hue once a period', () => {
    const at = one(createText({ text: 'WOW' }), {
      effect: 'rainbow-cycle',
      duration: 4000,
      trigger: 'loop',
    })
    expect(at(1000).hue).toBeCloseTo(90, 6)
    expect(at(3000).hue).toBeCloseTo(270, 6)
    expect(isRest(at(4000))).toBe(true)
  })

  it('glitter twinkles seeded sparks over the element', () => {
    const el = createShape(box(100, 100, 400, 300))
    const at = one(el, { effect: 'glitter', duration: 1600, trigger: 'loop' })
    const sparks = at(0).pieces!
    expect(sparks).toHaveLength(12)
    for (const s of sparks) {
      expect(s.look).toBe('spark')
      expect(s.x).toBeGreaterThanOrEqual(0)
      expect(s.y).toBeGreaterThanOrEqual(0)
      expect(s.x + s.w).toBeLessThanOrEqual(400)
      expect(s.y + s.h).toBeLessThanOrEqual(300)
    }
    // each one shows once a period
    const shown = sparks.map((_, i) =>
      Array.from({ length: 32 }, (_, k) => at(k * 50).pieces![i]!.frame.opacity!).some(
        (o) => o > 0.8,
      ),
    )
    expect(shown.every(Boolean)).toBe(true)
    expect(
      one(el, { effect: 'glitter', duration: 1600, trigger: 'loop' }, 'x')(0).pieces![0]!.x,
    ).not.toBe(sparks[0]!.x)
  })

  it('the hourglass flips every 2 s with falling grains', () => {
    const at = one(createImage(box(900, 400, 120, 200)), {
      effect: 'hourglass',
      duration: 4000,
      trigger: 'loop',
    })
    expect(at(500).rotate).toBe(0)
    expect(at(2500).rotate).toBe(180)
    expect(at(1900).rotate).toBeGreaterThan(180)
    const grains = at(300).pieces!
    expect(grains).toHaveLength(3)
    expect(grains[0]!.frame.opacity).toBe(1)
    expect(at(400).pieces![0]!.frame.y).toBeGreaterThan(grains[0]!.frame.y!)
    expect(isRest(at(4000))).toBe(true)
  })

  it('humour loops stop after 5 s unless stop is 0', () => {
    const label = createText({ text: 'LIVE' })
    const steps = (params?: Record<string, number>) =>
      buildTimeline(
        page([
          {
            ...label,
            animation: anim({
              effect: 'blink',
              duration: 1000,
              trigger: 'loop',
              ...(params ? { params } : {}),
            }),
          },
        ]),
        {
          ...SIZE,
          seed: 's',
        },
      ).loops!
    expect(steps()[0]!.reps).toBe(5)
    expect(steps({ stop: 0 })[0]!.reps).toBeUndefined()
    const going = one(label, {
      effect: 'blink',
      duration: 1000,
      trigger: 'loop',
      params: { stop: 0 },
    })
    expect(going(7600).opacity).toBe(0)
    for (const id of [
      'deep-fry',
      'blink',
      'rainbow-cycle',
      'glitter',
      'hourglass',
      'wordart-bounce',
    ])
      expect(EFFECTS[id]!.params!.stop, id).toBe(5000)
    expect(EFFECTS.danmaku!.params!.stop).toBe(0)
  })
})

describe('bursts and the pointer', () => {
  it("fireworks burst seeded shells inside the element's box", () => {
    const sky = createShape(box(0, 0, 1200, 700))
    const at = one(sky, { effect: 'fireworks', duration: 1800 })
    const pieces = at(0).pieces!
    expect(pieces).toHaveLength(3 * 17)
    const shells = pieces.filter((p) => p.look === 'dot')
    expect(shells).toHaveLength(3)
    for (const s of shells) {
      expect(s.x).toBeGreaterThan(0)
      expect(s.x).toBeLessThan(1200)
      expect(s.y).toBeLessThan(700 / 2)
    }
    const colours = new Set(pieces.filter((p) => p.look === 'spark').map((p) => p.color))
    expect(colours).toEqual(new Set(['#ffcc33', '#ff3b30']))
    // the shells burst at least 350 ms apart
    const bursts = shells.map((s, i) => {
      let t = 0
      while (at(t).pieces![pieces.indexOf(s)]!.frame.opacity === 0) t += 5
      while (at(t).pieces![pieces.indexOf(s)]!.frame.opacity! > 0) t += 5
      return t + i * 0
    })
    for (let i = 1; i < bursts.length; i++)
      expect(bursts[i]! - bursts[i - 1]!).toBeGreaterThanOrEqual(345)
    expect(at(1800).pieces).toBeUndefined()
  })

  it('cursor trail is a hover effect with one star to copy', () => {
    const e = EFFECTS['cursor-trail']!
    expect(e.kind).toBe('hover')
    const step = compileEffect(
      { effect: 'cursor-trail', duration: 600, trigger: 'hover' },
      { ...createShape(), id: 'c' },
      { ...SIZE, seed: 's' },
    )
    expect(step.pieces).toHaveLength(1)
    expect(step.pieces![0]).toMatchObject({ look: 'spark', color: '#ffd84a', w: 16 })
  })
})

/** a luminance stand-in: opacity, darkened by contrast (the deep end of a pulse) */
const lum = (f: { opacity?: number; contrast?: number }) =>
  (f.opacity ?? 1) - 0.5 * Math.abs((f.contrast ?? 1) - 1)

/** the most flashes in any one second of a luminance curve sampled at `hz` */
function flashes(curve: number[], hz: number): number {
  // turning points of changes of 10 % or more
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

describe('flash safety', () => {
  it('no humour effect flashes more than three times a second', () => {
    const el = { ...createShape(box(200, 200, 600, 400)), id: 'f' }
    const hz = 120
    for (const id of HUMOUR) {
      for (const params of [{}, { rate: 10, pulse: 10 }] as Record<string, number>[]) {
        for (let seed = 0; seed < 12; seed++) {
          const step = {
            id: 'f',
            effect: id,
            duration: EFFECTS[id]!.duration,
            delay: 0,
            ...compileEffect(
              { effect: id, duration: EFFECTS[id]!.duration, params, trigger: 'loop' },
              el,
              { ...SIZE, seed: `seed ${seed}` },
            ),
            kind: 'loop',
          } as Step
          const t = Array.from({ length: 6 * hz }, (_, i) => (i * 1000) / hz)
          expect(
            flashes(
              t.map((ms) => lum(stepFrame(step, ms))),
              hz,
            ),
            id,
          ).toBeLessThanOrEqual(3)
          for (const piece of step.pieces ?? []) {
            const kf = withEnds(piece.kf)
            const curve = t.map((ms) => lum(frameAt(kf, (ms % step.duration) / step.duration)))
            expect(flashes(curve, hz), `${id} piece`).toBeLessThanOrEqual(3)
          }
        }
      }
    }
    // samples every humour loop at 120 Hz for 24 seeds and params: slow on a loaded machine
  }, 120_000)

  it('the flash counter finds a fast blink', () => {
    const curve = Array.from({ length: 240 }, (_, i) => (Math.floor(i / 10) % 2 ? 0 : 1))
    expect(flashes(curve, 120)).toBeGreaterThan(3)
  })
})

describe('reduced motion', () => {
  it('reduced: humour entrances fade; loops, shakes and pieces are off', () => {
    const p = page([
      {
        ...createText({ text: 'CAPTION' }),
        animation: anim({ effect: 'caption-slam', duration: 500 }),
      },
      { ...createShape(), animation: anim({ effect: 'chat-pop', duration: 1300 }) },
      { ...createShape(), animation: anim({ effect: 'fireworks', duration: 1800 }) },
      { ...createShape(), animation: anim({ effect: 'blink', duration: 1000, trigger: 'loop' }) },
    ])
    const reduced = reduceTimeline(buildTimeline(p, { ...SIZE, seed: 's' }), 'reduced')
    expect(reduced.loops).toBeUndefined()
    for (const s of reduced.auto) expect(s.pieces).toBeUndefined()
    const [caption, chat, burst] = reduced.auto
    expect(caption!.kf).toEqual([
      { o: 0, opacity: 0 },
      { o: 1, opacity: 1 },
    ])
    expect(chat!.duration).toBe(200)
    expect(burst!.kf).toBeUndefined()
    for (const state of samplePage(p, 100, { ...SIZE, motion: 'reduced' }).values()) {
      expect(state.shake).toBeUndefined()
      expect(state.scale).toBeUndefined()
      expect(state.pieces).toBeUndefined()
    }
  })

  it("a static export equals the page's final motion state, with no pieces", () => {
    const p = page(
      HUMOUR.map((effect) => ({
        ...createShape(),
        animation: anim({ effect, duration: EFFECTS[effect]!.duration }),
      })),
    )
    for (const state of samplePage(p, Infinity, { ...SIZE, final: true }).values()) {
      expect(state.visible).toBe(true)
      expect(isRest(state)).toBe(true)
      expect(state.pieces).toBeUndefined()
    }
  })
})

describe('the kitsch transitions', () => {
  it('the kitsch transitions play, never by random, and travel only when used', () => {
    expect(KITSCH_TRANSITIONS).toEqual(['checkerboard', 'blinds-tr', 'newsflash'])
    for (const id of KITSCH_TRANSITIONS) {
      expect(PLAYED_TRANSITIONS).not.toContain(id)
      expect(ANIMATION_CSS).toContain(`@keyframes artboard-tr-${id}{`)
      expect(exportAnimationCss()).not.toContain(`artboard-tr-${id}{`)
      expect(TRANSITIONS[id]!.pptx).toMatchObject({ lossy: true })
    }
    expect(transitionAnimation('checkerboard', 900)).toBe(
      'artboard-tr-checkerboard 900ms linear both',
    )
    expect(transitionAnimation('newsflash', 1000, 'reduced')).toBe(
      'artboard-tr-fade 200ms linear both',
    )
    const used = exportAnimationCss([transitionAnimation('blinds-tr', 800)])
    expect(used).toContain('@keyframes artboard-tr-blinds-tr{')
    expect(used).not.toContain('artboard-tr-checkerboard{')
    expect(used).toContain('@keyframes artboard-tr-fade{')
  })

  it('the checkerboard fills one colour of cells, then the other', () => {
    const [start, half, end] = withEnds(TRANSITIONS.checkerboard!.keyframes!({} as never))
    expect(start!.polygon).toHaveLength(half!.polygon!.length)
    // cell (0, 0): its right edge at 0 %, 12.5 %, 12.5 %; cell (0, 1): 12.5 %, 12.5 %, 25 %
    const right = (k: { polygon?: number[] }, cell: number) => k.polygon![cell * 8 + 4]
    expect([start, half, end].map((k) => right(k!, 0))).toEqual([0, 12.5, 12.5])
    expect([start, half, end].map((k) => right(k!, 1))).toEqual([12.5, 12.5, 25])
    const blinds = withEnds(TRANSITIONS['blinds-tr']!.keyframes!({} as never))
    expect(blinds[0]!.polygon![5]).toBe(0)
    expect(blinds[1]!.polygon![5]).toBeCloseTo(100 / 6, 2)
  })
})

describe('budgets', () => {
  it('each humour effect module is within 2 KB', () => {
    for (const id of HUMOUR) {
      const source = readFileSync(new URL(`./effects/${id}.ts`, import.meta.url))
      expect(gzipSync(source).length, id).toBeLessThan(2048)
    }
  })

  it('a compiled humour step stays small', () => {
    const el = { ...createShape(box(0, 0, 1200, 700)), id: 'b' }
    for (const id of HUMOUR) {
      const step = compileEffect({ effect: id, duration: EFFECTS[id]!.duration }, el, {
        ...SIZE,
        seed: 's',
      })
      expect(JSON.stringify(step).length, id).toBeLessThan(24 * 1024)
    }
  })
})
