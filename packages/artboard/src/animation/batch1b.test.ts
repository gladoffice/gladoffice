// SPDX-License-Identifier: Apache-2.0
// Batch 1, items 4, 5 and 7 (docs/spec/motion.md, 9.9): masks and pictures, text and
// numbers, material reveals and assembly signatures.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createImage, createPage, createText } from '../utils/factory'
import type { AnimationEffect, CanvasElement, ElementAnimation, Page } from '../types'
import { EFFECTS } from './effects/index'
import { isRest } from './frame'
import { artboardPieces, livePieces, type PieceStep } from './pieces'
import { artboardPlayer, PLAYER_SOURCE } from './player'
import { reduceTimeline } from './reduce'
import { samplePage, segmentTiming } from './sample'
import { segmentText } from './segment'
import { buildTimeline, compileEffect, type Step } from './timeline'

const SIZE = { width: 1920, height: 1080 }
const CTX = { ...SIZE, seed: 'b1b' }

/** the effects of this batch, and whether each plays on text */
const NEW: Record<string, 'text' | 'picture'> = {
  iris: 'picture',
  'diagonal-wipe': 'picture',
  blinds: 'picture',
  'torn-reveal': 'picture',
  'focus-in': 'picture',
  'colour-in': 'picture',
  'ken-burns': 'picture',
  polaroid: 'picture',
  'film-develop': 'picture',
  spotlight: 'picture',
  'light-sweep': 'picture',
  'text-rise': 'text',
  'text-blur': 'text',
  'text-pop': 'text',
  'track-in': 'text',
  odometer: 'text',
  'flip-board': 'text',
  decode: 'text',
  'chalk-write': 'text',
  'neon-on': 'text',
  'ink-roll': 'picture',
  'brush-reveal': 'picture',
  'hatch-in': 'picture',
  'scribble-in': 'picture',
  'ink-bleed': 'picture',
  'plate-register': 'picture',
  'layer-stack': 'picture',
  'fold-up': 'picture',
  'grid-slide': 'picture',
  'grid-push': 'picture',
  'parts-reveal': 'picture',
  'fan-reveal': 'picture',
  'blueprint-build': 'picture',
  'glass-focus': 'picture',
  'block-slam': 'picture',
}

const anim = (effect: string, over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: effect as AnimationEffect,
  duration: EFFECTS[effect]?.duration ?? 800,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]): Page => ({ ...createPage(), elements })
const textEl = (text: string, a: ElementAnimation) => ({
  ...createText({ text, x: 100, y: 100, width: 800, height: 200 }),
  animation: a,
})
const picture = (a: ElementAnimation) => ({
  ...createImage({ x: 200, y: 150, width: 800, height: 500 }),
  animation: a,
})
const one = (effect: string, over: Partial<ElementAnimation> = {}) => {
  const a = anim(effect, over)
  const el = NEW[effect] === 'text' ? textEl('Grand opening 2026', a) : picture(a)
  return { el, p: page([el]) }
}

describe('the batch 1 effects', () => {
  it('every new effect is registered with its kind, reduced form and PowerPoint mapping', () => {
    for (const id of Object.keys(NEW)) {
      const e = EFFECTS[id]
      expect(e, id).toBeDefined()
      // the ambient Ken Burns has no PowerPoint preset; every other is a listed fallback,
      // but the iris, PowerPoint's Circle
      if (id === 'ken-burns') {
        expect(e!.kind).toBe('loop')
        expect(e!.pptx).toBeNull()
        expect(e!.reduced).toBe('none')
      } else {
        expect(e!.kind).toBe('entrance')
        expect(e!.reduced).toBe('fade')
        expect(!!e!.pptx?.lossy, id).toBe(id !== 'iris')
      }
    }
  })

  it('every new effect ends at rest', () => {
    for (const id of Object.keys(NEW)) {
      const { el, p } = one(id)
      const end = samplePage(p, (EFFECTS[id]!.duration ?? 0) + 1, CTX).get(el.id)!
      expect(end.visible, id).toBe(true)
      expect(isRest(end), id).toBe(true)
      expect(end.segments, id).toBeUndefined()
      // and a static export draws it as designed
      expect(isRest(samplePage(p, 0, { ...CTX, final: true }).get(el.id)!), id).toBe(true)
    }
  })

  it('the reduced form of every new effect is a 200 ms fade', () => {
    for (const id of Object.keys(NEW)) {
      if (id === 'ken-burns') continue
      const { p } = one(id)
      const [s] = reduceTimeline(buildTimeline(p, CTX), 'reduced').auto
      expect(s!.duration, id).toBe(200)
      expect(s!.kf, id).toEqual([
        { o: 0, opacity: 0 },
        { o: 1, opacity: 1 },
      ])
      expect([s!.seg, s!.mask, s!.ov, s!.sty], id).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
      ])
    }
  })

  it('masks and pictures sample their look', () => {
    const at = (id: string, t: number, over: Partial<ElementAnimation> = {}) => {
      const { el, p } = one(id, over)
      return samplePage(p, t, CTX).get(el.id)!
    }
    // iris: a circle from the centre to past the corners
    expect(at('iris', 0).circle).toEqual([0, 50, 50])
    expect(at('iris', 500).circle![0]).toBeGreaterThan(40)
    // the farthest corner of a box is at 70.7 % of its circle() reference
    expect(at('iris', 999).circle![0]).toBeGreaterThanOrEqual(70.71)
    // diagonal wipe: a slanted edge moving right
    const d0 = at('diagonal-wipe', 0).polygon!
    const d1 = at('diagonal-wipe', 500).polygon!
    expect(d1[2]).toBeGreaterThan(d0[2]!)
    expect(d1[2]).toBeGreaterThan(d1[4]!)
    // blinds: the first slat opens before the last
    const b = at('blinds', 300).polygon!
    const open = (i: number) => b[i * 8 + 5]! - b[i * 8 + 1]!
    expect(open(0)).toBeGreaterThan(open(7))
    // spotlight: the pool widens
    expect(at('spotlight', 100).spot![0]).toBeLessThan(at('spotlight', 900).spot![0])
    // focus in and film develop: from blurred, from bright
    expect(at('focus-in', 0)).toMatchObject({ opacity: 0, blur: 14, bright: 1.15 })
    expect(at('film-develop', 0).bright).toBe(3)
    // colour in: from grey
    expect(at('colour-in', 0).gray).toBe(1)
    expect(at('colour-in', 0, { params: { from: 'sepia' } }).sepia).toBe(1)
    // Ken Burns: pushed in half way, back at the end; the picture moves inside its frame, its
    // box stays where it is (docs/spec/motion.md, 2.4)
    const kbBox = at('ken-burns', 7000)
    expect(kbBox.scale ?? 1).toBe(1)
    const { el: kbEl, p: kbPage } = one('ken-burns')
    const kb = samplePage(kbPage, 7000, CTX).get(`${kbEl.id}@picture`)!
    expect(kb.scale).toBeCloseTo(1.08, 3)
    expect(kb.inset).toBeUndefined()
    // block slam: from beyond the nearer page edge
    expect(at('block-slam', 0).x).toBe(-1000)
    // grid slide: one twelfth of the page, clipped to its box
    expect(at('grid-slide', 0)).toMatchObject({ x: -160, inset: [0, 0, 0, 20] })
  })

  it('a wipe out covers from its side', () => {
    const { el, p } = one('fade')
    el.animations = [anim('wipe-out', { params: { to: 'top' }, order: 1 })]
    expect(samplePage(p, 1000 + 500, CTX).get(el.id)!.visible).toBe(false)
    const out = buildTimeline(p, CTX).auto[1]!
    expect(out.kf!.at(-1)!.inset).toEqual([100, 0, 0, 0])
  })

  it('neon flickers at most three times a second, whatever the seed', () => {
    for (let k = 0; k < 40; k++) {
      const c = compileEffect(
        { effect: 'neon-on', duration: 900 },
        { ...picture(anim('neon-on')), id: `n${k}` },
        { ...SIZE, seed: `s${k}` },
      )
      const frames = c.kf!
      let dips = 0
      for (let i = 1; i < frames.length; i++)
        if (frames[i - 1]!.opacity! > 0.9 && frames[i]!.opacity! < 0.5) dips++
      expect(dips).toBeGreaterThanOrEqual(1)
      expect(dips).toBeLessThanOrEqual(3)
      expect(frames.at(-1)).toMatchObject({ opacity: 1, glow: 0 })
    }
  })
})

describe('text effects', () => {
  it('segments are staggered so the last ends with the effect', () => {
    for (const n of [1, 3, 12, 60]) {
      const { d, st } = segmentTiming({ st: 60, m: 0.4 }, 800, n)
      expect(d + st * (n - 1)).toBeCloseTo(800, 6)
      expect(st).toBeLessThanOrEqual(60)
      expect(d).toBeGreaterThanOrEqual(320 - 1e-9)
    }
    const { el, p } = one('text-pop')
    const mid = samplePage(p, 300, CTX).get(el.id)!
    // three words, the first ahead of the last
    expect(mid.segments).toHaveLength(3)
    expect(mid.segments![0]!.opacity).toBeGreaterThan(mid.segments![2]!.opacity ?? 0)
  })

  it('text rise, blur and pop split by `split`', () => {
    const steps = (effect: string, split?: ElementAnimation['split']) =>
      buildTimeline(page([textEl('Grand opening 2026', anim(effect, split ? { split } : {}))]), CTX)
        .auto[0]!
    expect(steps('text-rise').seg).toMatchObject({ by: 'line', c: true, st: 90 })
    expect(steps('text-rise', 'word').seg).toMatchObject({ by: 'word', n: 3, st: 60 })
    expect(steps('text-blur').seg).toMatchObject({ by: 'word', n: 3 })
    expect(steps('text-pop', 'grapheme').seg).toMatchObject({ by: 'grapheme', n: 16 })
  })

  it('odometer, flip board and decode end on the text as written', () => {
    for (const effect of ['odometer', 'flip-board', 'decode']) {
      const s = buildTimeline(page([textEl('$1,250', anim(effect))]), CTX).auto[0]!
      const graphemes = segmentText('$1,250', 'grapheme').map((g) => g.s)
      s.seg!.per!.forEach((cell, i) => {
        if (cell.x === undefined) return
        const lines = cell.x.split('\n')
        // the strip ends on the grapheme, and its last keyframe shows that line
        expect(lines.at(-1), effect).toBe(graphemes[i])
        const last = cell.xk!.at(-1)!
        expect(last.o).toBe(1)
        expect(last.yp).toBeCloseTo(-((lines.length - 1) / lines.length) * 100, 2)
      })
    }
    // the units column turns twice, the tens once, the hundreds and thousands not at all
    const o = buildTimeline(page([textEl('1,250', anim('odometer'))]), CTX).auto[0]!.seg!.per!
    expect(o.map((c) => (c.x ? c.x.split('\n').length : 0))).toEqual([2, 0, 3, 16, 21])
  })

  it('the typewriter keeps its look; with a caret it types grapheme by grapheme', () => {
    const plain = buildTimeline(page([textEl('Hello', anim('typewriter'))]), CTX).auto[0]!
    expect(plain.seg).toBeUndefined()
    expect(plain.ease).toBe('steps(5,end)')
    const caret = buildTimeline(
      page([textEl('Hello', anim('typewriter', { params: { caret: true } }))]),
      CTX,
    ).auto[0]!
    expect(caret.kf).toBeUndefined()
    expect(caret.seg).toMatchObject({ by: 'grapheme', n: 5, caret: true, st: 160, d: 160 })
  })
})

describe('the material reveal engine', () => {
  it('a material reveal steps through its mask frames', () => {
    const { el, p } = one('ink-roll')
    const s = buildTimeline(p, CTX).auto[0]!
    expect(s.mask).toMatchObject({ p: 'ink-roll', n: 24, from: 'left' })
    expect(s.mask!.w).toBeLessThanOrEqual(160)
    expect(s.mask!.ps[0]).toBe(0)
    expect(s.mask!.ps.at(-1)).toBe(1)
    expect(samplePage(p, 0, CTX).get(el.id)!.mk).toBe(0)
    expect(samplePage(p, 900, CTX).get(el.id)!.mk).toBeGreaterThan(0.3)
  })

  it('a material reveal over budget falls back to a wipe', () => {
    const els = ['ink-roll', 'brush-reveal', 'hatch-in', 'ink-bleed'].map((e, i) => ({
      ...picture(anim(e, { params: { from: i === 2 ? 'top' : 'left' } })),
      id: `m${i}`,
    }))
    const auto = buildTimeline(page(els), CTX).auto
    expect(auto.map((s) => !!s.mask)).toEqual([true, true, false, false])
    expect(auto[2]!.kf![0]!.inset).toEqual([0, 0, 100, 0])
    expect(auto[3]!.kf![0]!.inset).toEqual([0, 100, 0, 0])
    // one after another, they all keep their masks
    const later = els.map((el, i) => ({
      ...el,
      animation: { ...el.animation, delay: i ? 2000 : 0 },
    }))
    expect(buildTimeline(page(later), CTX).auto.every((s) => s.mask)).toBe(true)
  })
})

describe('the runtime pieces', () => {
  let animations: { el: Element; keyframes: Keyframe[]; options: KeyframeAnimationOptions }[] = []
  beforeEach(() => {
    animations = []
    for (const proto of [HTMLElement.prototype, SVGElement.prototype])
      Object.assign(proto, {
        animate(this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
          animations.push({ el: this, keyframes, options })
          return { cancel: vi.fn(), pause: vi.fn(), play: vi.fn() }
        },
      })
  })
  afterEach(() => {
    for (const proto of [HTMLElement.prototype, SVGElement.prototype])
      delete (proto as { animate?: unknown }).animate
  })
  const host = {
    css: (f: { o: number; opacity?: number }, ease: string) =>
      ({
        offset: f.o,
        easing: ease,
        ...(f.opacity !== undefined ? { opacity: f.opacity } : {}),
      }) as Keyframe,
    paused: () => false,
  }

  it("the runtime pieces put the element's own text nodes back", () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<div data-el-id="t"><div><div data-para-index="0"><span data-list-marker>1.</span><span><span>Grand </span><span>opening</span></span></div>\n<div data-para-index="1">2026, here</div></div></div>'
    const el = root.firstElementChild as HTMLElement
    const before = el.innerHTML
    const texts: Node[] = []
    const walker = document.createTreeWalker(el, 4)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n)
    const s = compileEffect(
      { effect: 'text-pop', duration: 900, split: 'grapheme' },
      { ...createText(), id: 't' },
      CTX,
      {
        text: 'Grand opening2026, here',
      },
    ) as PieceStep
    const pieces = livePieces(host)
    pieces.mount(el, { ...s, duration: 900 }, 0)
    // graphemes wrapped (the marker left alone), each animated, staggered
    const cells = el.querySelectorAll('span[style*="inline-block"]')
    expect(cells).toHaveLength(21)
    expect(el.querySelector('[data-list-marker]')!.textContent).toBe('1.')
    expect(animations).toHaveLength(21)
    expect(animations[20]!.options.delay).toBeGreaterThan(animations[0]!.options.delay as number)
    pieces.restore(el)
    expect(el.innerHTML).toBe(before)
    const again: Node[] = []
    const walk2 = document.createTreeWalker(el, 4)
    for (let n = walk2.nextNode(); n; n = walk2.nextNode()) again.push(n)
    // the very same nodes, so the editor keeps them
    expect(again).toHaveLength(texts.length)
    again.forEach((n, i) => expect(n).toBe(texts[i]))
  })

  it('the words of a right-to-left line keep their places: marks around each, a number in one piece', () => {
    const el = document.createElement('div')
    document.body.replaceChildren(el)
    const mount = (text: string, split: 'word' | 'grapheme') => {
      el.textContent = text
      const s = compileEffect(
        { effect: 'text-pop', duration: 900, split },
        { ...createText(), id: 't' },
        CTX,
        { text },
      ) as PieceStep
      const pieces = livePieces(host)
      pieces.mount(el, { ...s, duration: 900 }, 0)
      const wrapped = el.textContent
      const numbers = [...el.querySelectorAll('[style*="isolate"]')].map((n) => n.textContent)
      pieces.restore(el)
      expect(el.textContent).toBe(text)
      return { wrapped, numbers }
    }
    const R = '\u200f'
    const L = '\u200e'
    for (const split of ['word', 'grapheme'] as const) {
      expect(mount('שלום Ann 10:30 טוב', split)).toEqual({
        wrapped: `${R}שלום${R} ${L}Ann${L} ${L}10:30${L} ${R}טוב${R}`,
        numbers: ['10:30'],
      })
      // Arabic-Indic digits are a number too, not letters
      expect(mount('الساعة ١٠:٣٠', split)).toEqual({
        wrapped: `${R}الساعة${R} ${R}١٠:٣٠${R}`,
        numbers: ['١٠:٣٠'],
      })
      // left-to-right text is wrapped as ever
      expect(mount('Hello 10:30', split)).toEqual({ wrapped: 'Hello 10:30', numbers: [] })
      el.style.direction = 'rtl'
      expect(mount('Hello big', split).wrapped).toBe(`${L}Hello${L} ${L}big${L}`)
      el.style.direction = ''
    }
  })

  it('strips, overlays and parts are added for the run and removed after', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<div data-el-id="n">1,250</div><div data-el-id="p">x</div><div data-el-id="g"><div><div data-el-id="a"></div><div data-el-id="b"></div></div></div>'
    const [n, p, g] = Array.from(root.children) as HTMLElement[]
    const pieces = artboardPieces(host, null, segmentText)
    const odo = compileEffect(
      { effect: 'odometer', duration: 1400 },
      { ...createText(), id: 'n' },
      CTX,
      { text: '1,250' },
    )
    pieces.mount(n!, { ...odo, duration: 1400 } as PieceStep, 0)
    expect(n!.querySelectorAll('[aria-hidden]')).toHaveLength(4)
    const sweep = compileEffect(
      { effect: 'light-sweep', duration: 1100 },
      { ...createImage(), id: 'p' },
      CTX,
    )
    pieces.mount(p!, { ...sweep, duration: 1100 } as PieceStep, 0)
    // the light band, inside the element
    expect(p!.querySelectorAll('[aria-hidden]')).toHaveLength(1)
    const print = compileEffect(
      { effect: 'blueprint-build', duration: 1600 },
      { ...createImage(), id: 'p' },
      CTX,
    )
    // the grid and four construction lines beside the element, out of its fade
    pieces.mount(p!, { ...print, duration: 1600 } as PieceStep, 0)
    expect(root.querySelectorAll(':scope > [aria-hidden]')).toHaveLength(5)
    const parts = compileEffect(
      { effect: 'parts-reveal', duration: 1200 },
      { ...createImage(), id: 'g' },
      CTX,
    )
    animations = []
    pieces.mount(g!, { ...parts, duration: 1200 } as PieceStep, 0)
    expect(animations.map((a) => a.el.getAttribute('data-el-id'))).toEqual(['a', 'b'])
    expect(animations[1]!.options.delay).toBe(40)
    pieces.restoreAll()
    expect(root.querySelectorAll('[aria-hidden]')).toHaveLength(0)
    expect(n!.innerHTML).toBe('1,250')
  })

  it('a mask that cannot be drawn plays a wipe from its side', () => {
    const el = document.createElement('div')
    const s = compileEffect(
      { effect: 'ink-roll', duration: 1800, params: { from: 'top' } },
      { ...createImage(), id: 'i' },
      CTX,
    )
    artboardPieces(host, null, segmentText).mount(el, { ...s, duration: 1800 } as PieceStep, 0)
    expect(animations[0]!.keyframes[0]).toEqual({ clipPath: 'inset(0 0 100% 0)' })
  })

  it('the player mounts the pieces with each step and restores them when it ends', () => {
    vi.useFakeTimers()
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="t">Grand opening</div>'
    const el = root.firstElementChild as HTMLElement
    const step: Step = {
      id: 't',
      effect: 'text-blur',
      duration: 600,
      delay: 0,
      ...compileEffect({ effect: 'text-blur', duration: 600 }, { ...createText(), id: 't' }, CTX, {
        text: 'Grand opening',
      }),
    }
    // the app passes the pieces; an export defines them as `motionPieces`
    const exported = new Function('pieces', `var motionPieces = pieces; return (${PLAYER_SOURCE})`)(
      (h: never) => artboardPieces(h, null, segmentText),
    ) as typeof artboardPlayer
    for (const player of [
      artboardPlayer(root, { auto: [step], clicks: [] }, livePieces),
      exported(root, { auto: [step], clicks: [] }),
    ]) {
      player.reset()
      void player.playAuto()
      expect(el.querySelectorAll('span')).toHaveLength(2)
      vi.advanceTimersByTime(700)
      expect(el.innerHTML).toBe('Grand opening')
      player.reset()
    }
    vi.useRealTimers()
  })
})
