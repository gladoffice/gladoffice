// SPDX-License-Identifier: Apache-2.0
// The motion engine's foundation (docs/spec/motion.md, 1 and 9.1): easings, seeds, the
// effect registry, the sampler, reduced motion, depth, the camera and scroll parallax.
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { cssEasing, easing, isEasingId, springAt, springDuration, SPRINGS, stepped } from './easing'
import { documentSeed, fnv1a, mulberry32, seedOf, valueNoise } from './random'
import { EFFECTS, effectOf } from './effects/index'
import { compileEffect, buildTimeline } from './timeline'
import { samplePage } from './sample'
import { reduceTimeline } from './reduce'
import { cover, depthOf } from './depth'
import { PARALLAX_MIN_RATE, parallaxRates } from './parallax-rate.mjs'
import { PLAYER_SOURCE } from './player'
import { REDUCE_SOURCE } from './reduce'
import { HOOKS_SOURCE } from './hooks'
import { isRest } from './frame'

const SIZE = { width: 1920, height: 1080 }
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

describe('easings', () => {
  it('the named curves are the CSS curves of the easing set', () => {
    expect(cssEasing('settle')).toBe('cubic-bezier(0.22,1,0.36,1)')
    expect(cssEasing('glide')).toBe('cubic-bezier(0.65,0,0.35,1)')
    expect(cssEasing('steps(8,end)')).toBe('steps(8,end)')
    // CSS's own ease at a few points (reference values)
    expect(easing('ease')(0.25)).toBeCloseTo(0.40851, 4)
    expect(easing('ease-in-out')(0.5)).toBeCloseTo(0.5, 6)
    expect(easing('steps(4,end)')(0.3)).toBe(0.25)
    expect(easing('steps(4,end)')(1)).toBe(1)
  })

  it('springs are closed form and settled at their duration', () => {
    expect(springDuration(SPRINGS['spring-gentle'])).toBe(1010)
    expect(springDuration(SPRINGS['spring-bouncy'])).toBe(1530)
    expect(springDuration(SPRINGS['spring-snappy'])).toBe(550)
    for (const spring of Object.values(SPRINGS)) {
      const end = springDuration(spring) / 1000
      // the decay envelope is at 0.1 %; the last frame snaps to rest unseen
      expect(Math.abs(1 - springAt(spring, end))).toBeLessThan(0.002)
    }
    // a bouncy spring overshoots
    const bouncy = easing('spring-bouncy')
    expect(Math.max(...Array.from({ length: 100 }, (_, i) => bouncy(i / 100)))).toBeGreaterThan(1.1)
    // CSS has no spring: the browser plays sampled keyframes
    expect(cssEasing('spring-gentle')).toBeNull()
  })

  it('on twos holds each frame for 1/12 s', () => {
    expect(stepped(0.05, 1000, 12)).toBe(0)
    expect(stepped(0.09, 1000, 12)).toBeCloseTo(1000 / 12 / 1000, 6)
    expect(stepped(1, 1000, 12)).toBe(1)
    const el = { ...createText(), id: 't' }
    const c = compileEffect({ effect: 'fly-up', duration: 1000, easing: 'on-twos' }, el, {
      ...SIZE,
      seed: '',
    })
    expect(c.ease).toBe('steps(1,end)')
    expect(c.kf).toHaveLength(13)
  })

  it('a spring easing plays as sampled keyframes over the effect', () => {
    const el = { ...createText(), id: 't' }
    const c = compileEffect({ effect: 'zoom', duration: 1000, easing: 'spring-bouncy' }, el, {
      ...SIZE,
      seed: '',
    })
    expect(c.ease).toBe('linear')
    expect(c.kf!.length).toBeGreaterThan(50)
    // overshoot: the scale passes 1 on its way to rest
    expect(Math.max(...c.kf!.map((f) => f.scale ?? 0))).toBeGreaterThan(1)
    expect(c.kf!.at(-1)!.scale).toBeCloseTo(1, 3)
  })

  it('sampled keyframes end at exactly 1 for every length, so an exit does not come back', () => {
    const el = { ...createText(), id: 't' }
    for (let duration = 100; duration <= 8000; duration += 10) {
      const c = compileEffect({ effect: 'fade', exit: true, duration, easing: 'spring' }, el, {
        ...SIZE,
        seed: '',
      })
      expect(c.kf!.at(-1)!.o, `${duration} ms`).toBe(1)
    }
  })
})

describe('seeds', () => {
  it('fnv1a and mulberry32 give the same numbers everywhere', () => {
    expect(fnv1a('')).toBe(0x811c9dc5)
    expect(fnv1a('a')).toBe(0xe40c292c)
    const a = mulberry32(42)
    const b = mulberry32(42)
    const first = [a(), a(), a()]
    expect([b(), b(), b()]).toEqual(first)
    expect(first.every((n) => n >= 0 && n < 1)).toBe(true)
    expect(valueNoise(7, 3.5)).toBe(valueNoise(7, 3.5))
  })

  it('the document seed is its own, else its template, else its id', () => {
    expect(documentSeed({ id: 'd', template: 't', motion: { seed: 's' } })).toBe('s')
    expect(documentSeed({ id: 'd', template: 't' })).toBe('t')
    expect(documentSeed({ id: 'd' })).toBe('d')
    expect(seedOf('t', 'el', 0)).toBe(fnv1a('t:el:0'))
  })
})

describe('the effect registry', () => {
  const ctx = { ...SIZE, seed: 'tmpl' }
  const el = { ...createImage({ x: 0, y: 0, width: 400, height: 300 }), id: 'e', depth: -0.5 }

  it('every effect says its kind, defaults, reduced form, PowerPoint mapping and video notes', () => {
    for (const e of Object.values(EFFECTS)) {
      expect(e.kind).toBeTruthy()
      expect(e.duration).toBeGreaterThanOrEqual(0)
      expect(['fade', 'final', 'none']).toContain(e.reduced)
      expect(e).toHaveProperty('pptx')
      expect(e.video).toBeTruthy()
    }
  })

  it('every effect returns the same frame for the same time and seed', () => {
    for (const id of Object.keys(EFFECTS)) {
      const a = compileEffect({ effect: id, duration: 800, path: 'M0 0 L100 50' }, el, ctx, {
        text: 'Hello',
        depth: -0.5,
      })
      const b = compileEffect({ effect: id, duration: 800, path: 'M0 0 L100 50' }, el, ctx, {
        text: 'Hello',
        depth: -0.5,
      })
      expect(b).toEqual(a)
    }
  })

  it('sampling frames out of order gives the same frames as in order', () => {
    const p = page([
      {
        ...createText({ text: '1,250 km' }),
        animation: anim({ effect: 'count-up', duration: 1200 }),
      },
      { ...createShape(), animation: anim({ effect: 'teeter', duration: 900, delay: 100 }) },
    ])
    const times = [0, 50, 333, 600, 901, 1200, 1500]
    const inOrder = times.map((t) => samplePage(p, t, SIZE))
    const shuffled = [...times]
      .reverse()
      .map((t) => samplePage(p, t, SIZE))
      .reverse()
    expect(shuffled).toEqual(inOrder)
  })

  it('no effect reads the clock or Math.random', () => {
    const dir = new URL('./effects/', import.meta.url)
    for (const file of readdirSync(dir)) {
      const source = readFileSync(new URL(file, dir), 'utf8')
      expect(source, file).not.toMatch(/Math\.random|Date\.now|performance\.now|new Date/)
    }
  })

  it('an unknown effect id is an entrance without motion', () => {
    const e = effectOf('no-such-effect')
    expect(e.kind).toBe('entrance')
    expect(e.keyframes!({} as never)).toEqual([])
  })
})

describe("a step's own easing", () => {
  it("a step's easing may be a cubic-bezier, as a keyframe's", () => {
    expect(isEasingId('cubic-bezier(0.3, 0, 0.6, 1)')).toBe(true)
    expect(isEasingId('cubic-bezier(.34,1.56,.64,1)')).toBe(true)
    // CSS takes x1 and x2 in 0-1 only; four numbers
    expect(isEasingId('cubic-bezier(1.2, 0, 0.6, 1)')).toBe(false)
    expect(isEasingId('cubic-bezier(0.3, 0, 0.6)')).toBe(false)
    expect(isEasingId('cubic-bezier(a, 0, 0.6, 1)')).toBe(false)
    // it plays as written
    const text = {
      ...createText(),
      animation: anim({ effect: 'fly-up', duration: 1000, easing: 'cubic-bezier(1, 0, 1, 0)' }),
    }
    const p = page([text])
    expect(samplePage(p, 500, SIZE).get(text.id)!.y).toBeGreaterThan(100)
  })
  // docs/spec/motion/custom-motion-extras.md, 12.6
  it('spring, back and elastic easings are accepted and shaped', () => {
    for (const id of ['spring(0.45,10)', 'spring(1, 20)', 'back(1.70158)', 'elastic(3)'])
      expect(isEasingId(id), id).toBe(true)
    for (const id of [
      'spring(0,10)',
      'spring(0.5)',
      'spring(0.5,500)',
      'back(-1)',
      'back(11)',
      'elastic(0)',
      'elastic(x)',
      'bounce(2)',
    ])
      expect(isEasingId(id), id).toBe(false)
    // spring(0.45,10) is spring-bouncy
    const custom = easing('spring(0.45,10)')
    const named = easing('spring-bouncy')
    for (const p of [0, 0.1, 0.3, 0.5, 0.8, 1]) expect(custom(p)).toBeCloseTo(named(p), 6)
    // back overshoots by about 10 % and lands
    const back = easing('back(1.70158)')
    const peak = Math.max(...Array.from({ length: 101 }, (_, i) => back(i / 100)))
    expect(peak).toBeGreaterThan(1.09)
    expect(peak).toBeLessThan(1.11)
    expect(back(0)).toBeCloseTo(0, 6)
    expect(back(1)).toBe(1)
    // elastic wobbles about 1 and ends there
    const el = easing('elastic(3)')
    expect(el(0)).toBeCloseTo(0, 6)
    expect(el(1)).toBe(1)
    const values = Array.from({ length: 200 }, (_, i) => el(i / 200))
    expect(values.some((v) => v > 1.01)).toBe(true)
    expect(values.some((v, i) => i > 50 && v < 0.99)).toBe(true)
    // CSS has none: the browser samples them
    expect(cssEasing('back(2)')).toBeNull()
    expect(cssEasing('spring(0.5,12)')).toBeNull()
    // a step plays them
    const text = {
      ...createText(),
      animation: anim({ effect: 'fly-up', duration: 1000, easing: 'back(3)' }),
    }
    expect(samplePage(page([text]), 600, SIZE).get(text.id)!.y).toBeLessThan(0)
  })
})

describe('the sampler', () => {
  it('an entrance is hidden until it plays, then moves to rest', () => {
    const text = {
      ...createText(),
      animation: anim({ effect: 'fly-up', duration: 600, delay: 200 }),
    }
    const p = page([text])
    // waiting: hidden, not shown at its first frame (review2.test.ts)
    expect(samplePage(p, 100, SIZE).get(text.id)).toMatchObject({ visible: false })
    const mid = samplePage(p, 500, SIZE).get(text.id)!
    expect(mid.y).toBeGreaterThan(0)
    expect(mid.y).toBeLessThan(120)
    expect(isRest(samplePage(p, 900, SIZE).get(text.id)!)).toBe(true)
  })

  it('an element with an entrance is hidden until it, whatever effect starts before it', () => {
    // a keyframes drift from the page start and a text entrance at 700 ms (a video title)
    const text = {
      ...createText(),
      animation: anim({ effect: 'keyframes', duration: 3000, order: 0, at: 0 }),
      animations: [anim({ effect: 'text-rise', duration: 600, order: 1, at: 700 })],
    }
    const p = page([text])
    expect(samplePage(p, 0, SIZE).get(text.id)!.visible).toBe(false)
    expect(samplePage(p, 600, SIZE).get(text.id)!.visible).toBe(false)
    expect(samplePage(p, 800, SIZE).get(text.id)!.visible).toBe(true)
    // an emphasis alone plays on a shown element
    const plain = { ...createText(), animation: anim({ effect: 'pulse', delay: 500 }) }
    expect(samplePage(page([plain]), 0, SIZE).get(plain.id)!.visible).toBe(true)
  })

  it('a click step waits for its click; an exit leaves its element hidden', () => {
    const shape = {
      ...createShape(),
      animation: anim({ effect: 'fade', trigger: 'click', order: 1 }),
      animations: [anim({ effect: 'fade-out', trigger: 'click', order: 2, duration: 300 })],
    }
    const p = page([shape])
    expect(samplePage(p, 5000, SIZE).get(shape.id)!.visible).toBe(false)
    expect(samplePage(p, 5000, { ...SIZE, clicks: [1000] }).get(shape.id)!.visible).toBe(true)
    expect(samplePage(p, 5000, { ...SIZE, clicks: [1000, 2000] }).get(shape.id)!.visible).toBe(
      false,
    )
    expect(samplePage(p, 2100, { ...SIZE, clicks: [1000, 2000] }).get(shape.id)!.visible).toBe(true)
  })

  it('a count up reads its number for the time', () => {
    const text = {
      ...createText({ text: '$1,900 t' }),
      animation: anim({ effect: 'count-up', duration: 1200 }),
    }
    const p = page([text])
    expect(samplePage(p, 0, SIZE).get(text.id)!.text).toBe('$0 t')
    const mid = Number(samplePage(p, 400, SIZE).get(text.id)!.text!.replace(/\D/g, ''))
    expect(mid).toBeGreaterThan(500)
    expect(samplePage(p, 1200, SIZE).get(text.id)!.text).toBe('$1,900 t')
  })

  it('a motion path keeps its end; later paths start there', () => {
    const shape = {
      ...createShape(),
      animation: anim({ effect: 'path', path: 'M0 0 L100 0', duration: 500 }),
      animations: [
        anim({ effect: 'path', path: 'M0 0 L0 50', duration: 500, trigger: 'click', order: 1 }),
      ],
    }
    const p = page([shape])
    expect(samplePage(p, 900, SIZE).get(shape.id)).toMatchObject({ x: 100, y: 0 })
    expect(samplePage(p, 1600, { ...SIZE, clicks: [1000] }).get(shape.id)).toMatchObject({
      x: 100,
      y: 50,
    })
  })

  it("a static export equals the page's final motion state", () => {
    const p = page(
      [
        { ...createText(), animation: anim({ effect: 'zoom' }) },
        { ...createShape(), animation: anim({ effect: 'fly-left', trigger: 'click', order: 1 }) },
        { ...createShape(), animation: anim({ effect: 'fade-out', trigger: 'click', order: 2 }) },
        { ...createImage({ x: 0, y: 0, width: 1920, height: 1080 }) },
      ],
      { camera: { move: 'drift' } },
    )
    for (const state of samplePage(p, Infinity, { ...SIZE, final: true }).values()) {
      expect(state.visible).toBe(true)
      expect(isRest(state)).toBe(true)
    }
  })
})

describe('reduced motion', () => {
  const p = page(
    [
      { ...createText(), animation: anim({ effect: 'fly-up', duration: 600, delay: 300 }) },
      { ...createShape(), animation: anim({ effect: 'spin', duration: 1000, delay: 0 }) },
      { ...createImage({ x: 0, y: 0, width: 1920, height: 1080 }) },
    ],
    { camera: { move: 'drift' } },
  )
  const timeline = buildTimeline(p, { ...SIZE, seed: '' })

  it('reduced: entrances fade in 200 ms with 40 ms staggers; no transforms, no camera', () => {
    const reduced = reduceTimeline(timeline, 'reduced')
    const [fly, spin] = reduced.auto
    expect(fly).toMatchObject({ duration: 200, delay: 40 })
    expect(fly!.kf).toEqual([
      { o: 0, opacity: 0 },
      { o: 1, opacity: 1 },
    ])
    expect(spin!.kf).toBeUndefined()
    expect(reduced.camera ?? []).toEqual([])
    expect(timeline.camera?.length).toBeGreaterThan(0)
  })

  it('off: everything at its end state at once', () => {
    const off = reduceTimeline(timeline, 'off')
    for (const s of off.auto) expect(s).toMatchObject({ duration: 0, delay: 0 })
    for (const state of samplePage(p, 0, { ...SIZE, motion: 'off' }).values())
      expect(isRest(state)).toBe(true)
  })

  it('the reduction travels into exported HTML on its own', () => {
    const revived = new Function(`return ${REDUCE_SOURCE}`)() as typeof reduceTimeline
    expect(revived(timeline, 'reduced')).toEqual(reduceTimeline(timeline, 'reduced'))
  })
})

describe('depth', () => {
  it('is inferred from what an element is', () => {
    const ground = createImage({ x: 0, y: 0, width: 1920, height: 1080 })
    const large = createImage({ x: 200, y: 100, width: 900, height: 600 })
    const small = createImage({ x: 200, y: 100, width: 200, height: 200 })
    expect(depthOf(ground, SIZE)).toBe(-1)
    expect(depthOf(large, SIZE)).toBe(-0.5)
    expect(depthOf(small, SIZE)).toBe(0)
    expect(depthOf(createText(), SIZE)).toBe(0)
    expect(depthOf({ ...createText(), role: 'footer' }, SIZE)).toBeNull()
    expect(depthOf({ ...createShape(), deco: 'texture' }, SIZE)).toBeNull()
    expect(depthOf({ ...createShape(), deco: 'ornament', ornamentKind: 'corner' }, SIZE)).toBe(0.2)
    expect(depthOf({ ...createShape(), deco: 'ornament', ornamentKind: 'edge' }, SIZE)).toBe(-0.2)
    expect(depthOf({ ...small, depth: 0.4 }, SIZE)).toBe(0.4)
  })
})

describe('camera drift', () => {
  const ground = createImage({ x: 0, y: 0, width: 1920, height: 1080 })
  const cutout = { ...createImage({ x: 700, y: 300, width: 400, height: 600 }), depth: 0.4 }
  const title = { ...createText({ text: 'Title' }), animation: anim({ duration: 800 }) }
  const p = page([ground, cutout, title], { camera: { move: 'drift', direction: 'right' } })

  it('drift moves each layer by its depth and keeps text still', () => {
    const timeline = buildTimeline(p, { ...SIZE, seed: 's' })
    // the automatic sequence plus 4 s
    expect(timeline.camera!.map((s) => [s.id, s.duration])).toEqual([
      [ground.id, 4800],
      [cutout.id, 4800],
    ])
    const end = samplePage(p, 4800, { ...SIZE, seed: 's' })
    // the camera travels right: far layers go with it, near ones against it
    expect(end.get(ground.id)!.x).toBeCloseTo(19.2, 3)
    expect(end.get(cutout.id)!.x).toBeCloseTo(-7.68, 3)
    expect(end.get(title.id)!.x).toBeUndefined()
  })

  it('the camera adds to an entrance on the same element', () => {
    const flying = { ...cutout, animation: anim({ effect: 'fly-left', duration: 600 }) }
    const q = page([ground, flying], { camera: { move: 'drift', direction: 'right' } })
    const mid = samplePage(q, 300, { ...SIZE, seed: 's' }).get(flying.id)!
    const fly = samplePage(page([{ ...flying }]), 300, SIZE).get(flying.id)!
    expect(mid.x).toBeLessThan(fly.x!)
  })

  it('without a direction the camera picks one from the seed, the same every time', () => {
    const q = page([ground], { camera: { move: 'drift' } })
    const a = buildTimeline(q, { ...SIZE, seed: 'x' }).camera
    expect(buildTimeline(q, { ...SIZE, seed: 'x' }).camera).toEqual(a)
  })
})

describe("parallax never shows a picture's edge", () => {
  /** the picture's visible part, in page px, for a frame (move, scale and clip) */
  const visible = (
    box: { width: number; height: number },
    f: ReturnType<typeof cover> & { x?: number; y?: number },
  ) => {
    const s = f.scale ?? 1
    const [t, r, b, l] = f.inset ?? [0, 0, 0, 0]
    const cx = box.width / 2 + (f.x ?? 0)
    const cy = box.height / 2 + (f.y ?? 0)
    return {
      left: cx + s * ((l / 100) * box.width - box.width / 2),
      right: cx + s * (box.width / 2 - (r / 100) * box.width),
      top: cy + s * ((t / 100) * box.height - box.height / 2),
      bottom: cy + s * (box.height / 2 - (b / 100) * box.height),
    }
  }

  it('a far picture panned by the camera stays inside its own frame', () => {
    const box = { type: 'image', width: 1920, height: 1080, rotation: 0 }
    for (const [x, y] of [
      [19.2, 0],
      [-19.2, 0],
      [0, 36],
      [0, -36],
    ] as const) {
      const f = { ...cover(box, -1, x, y), x, y }
      const v = visible(box, f)
      // exactly the frame: nothing outside the picture shows, nothing of the frame is empty
      expect(v.left).toBeCloseTo(0, 1)
      expect(v.right).toBeCloseTo(1920, 1)
      expect(v.top).toBeCloseTo(0, 1)
      expect(v.bottom).toBeCloseTo(1080, 1)
      expect(Math.min(...f.inset!)).toBeGreaterThanOrEqual(0)
    }
  })

  it('scroll parallax moves by depth over the section and pans far pictures inside their frame', () => {
    const W = 1440
    const ground = {
      ...createImage({ x: 0, y: 0, width: W, height: 800 }),
      animation: anim({ effect: 'scroll-parallax', trigger: 'scroll', duration: 1000 }),
    }
    const section = {
      ...createShape({ x: 0, y: 0, width: W, height: 800 }),
      role: 'section' as const,
    }
    const p = page([section, ground])
    const sample = (progress: number) =>
      samplePage(p, 0, { width: W, height: 3000, scroll: () => progress })
    // the picture pans inside its frame (2.4, Inside the frame): its box never moves or scales
    const at = (progress: number) => sample(progress).get(`${ground.id}@picture`)!
    for (const q of [0, 0.5, 1]) {
      const box = sample(q).get(ground.id)!
      expect([box.x ?? 0, box.y ?? 0, box.scale ?? 1, box.inset]).toEqual([0, 0, 1, undefined])
    }
    // a ground picture (depth −1, × 0.3) would move 0.3 × its passage (800 + 900 px), lagging;
    // its frame holds 30 % of its height: 240 px, at one scale for the whole passage
    const px = (f: { yp?: number }) => ((f.yp ?? 0) / 100) * 800
    expect(px(at(0))).toBeCloseTo(-120, 6)
    expect(px(at(0.5))).toBeCloseTo(0, 6)
    expect(px(at(1))).toBeCloseTo(120, 6)
    for (const q of [0, 0.25, 0.5, 1]) expect(at(q).scale).toBeCloseTo(1.3, 6)
    expect(buildTimeline(p, { width: W, height: 3000, seed: '' }).scroll![0]!.range).toEqual({
      top: 0,
      height: 800,
    })
    for (let i = 0; i <= 20; i++) {
      const f = at(i / 20)
      expect(f.inset).toBeUndefined()
      // scaled about its centre and moved, the picture still covers its whole frame
      const s = f.scale ?? 1
      const y = px(f)
      expect(400 + y - (s * 800) / 2).toBeLessThanOrEqual(1e-6)
      expect(400 + y + (s * 800) / 2).toBeGreaterThanOrEqual(800 - 1e-6)
    }
  })
})

describe('scroll parallax is clearly visible or not there (6.3)', () => {
  const W = 1440
  const section = {
    ...createShape({ x: 0, y: 1000, width: W, height: 600 }),
    role: 'section' as const,
  }
  const moves = (el: CanvasElement) => {
    const step = buildTimeline(page([section, el]), { width: W, height: 3000, seed: '' })
      .scroll![0]!
    return { kf: step.kf ?? [], parts: step.parts ?? [] }
  }

  it('an element moves at depth × strength of the scroll over its band, no further than its edges', () => {
    // a cut-out (+0.4 × 0.3 = 0.12 of the scroll) over a 600 px band: 0.12 × (600 + 900) px
    const cut = {
      ...createImage({ x: 100, y: 1200, width: 200, height: 200 }),
      depth: 0.4,
      animation: anim({ effect: 'scroll-parallax', trigger: 'scroll', duration: 1000 }),
    }
    const { kf } = moves(cut)
    expect(kf.map((f) => f.y)).toEqual([90, 0, -90].map((n) => expect.closeTo(n, 6)))
    // 40 px from the band's bottom: it stops at the edge, never leaves its section
    const low = moves({ ...cut, y: 1360 }).kf
    expect(Math.max(...low.map((f) => Math.abs(f.y ?? 0)))).toBeCloseTo(40, 6)
  })

  it('the rate the validator and the choreographer read is the move the timeline plays', () => {
    const W2 = { width: W, height: 3000 }
    const pic = {
      ...createImage({ id: 'p', x: 0, y: 1000, width: W, height: 600 }),
      depth: -0.5,
      animations: [
        anim({
          effect: 'scroll-parallax',
          trigger: 'scroll',
          duration: 1000,
          params: { strength: 0.3 },
        }),
      ],
    }
    const [r] = parallaxRates({ elements: [section, pic] }, W2)
    // 0.15 of the scroll: 225 px over a 1,500 px passage, under the 180 px its frame holds
    expect(r!.rate).toBeCloseTo(0.12, 4)
    const parts = moves(pic).parts[0]!.kf
    expect((((parts[2]!.yp ?? 0) - (parts[0]!.yp ?? 0)) / 100) * 600).toBeCloseTo(0.12 * 1500, 4)
    expect(r!.rate).toBeGreaterThanOrEqual(PARALLAX_MIN_RATE)
    // half the strength: under the minimum
    const weak = {
      ...pic,
      animations: [anim({ ...pic.animations[0]!, params: { strength: 0.15 } })],
    }
    expect(parallaxRates({ elements: [section, weak] }, W2)[0]!.rate).toBeLessThan(
      PARALLAX_MIN_RATE,
    )
  })
})

describe('the exported runtime', () => {
  it('the player, the reduction and the hooks fit the 14 KB budget', () => {
    const size = gzipSync(PLAYER_SOURCE + REDUCE_SOURCE + HOOKS_SOURCE).length
    expect(size).toBeLessThan(14 * 1024)
  })
})
