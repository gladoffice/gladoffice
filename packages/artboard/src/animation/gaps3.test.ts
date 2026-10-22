// SPDX-License-Identifier: Apache-2.0
// Gaps the flagship designers found (docs/spec/motion.md, 9.18): unregistered catalogue
// ids, the sheen on text, the press of a whole button, the link's own arrival and the
// transition options of the Animate panel.
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../types'
import { createDocument, createImage, createPage, createShape, createText } from '../utils/factory'
import { arrivalQuery } from './arrive'
import { TRANSITION_ROWS, effectRow, transitionRow } from './catalogue'
import { setTransition, transitionToAll } from './effects'
import { EFFECTS } from './effects/index'
import { TRANSITIONS } from './effects/transitions'
import { frameAt, withEnds } from './frame'
import { HOOKS_SOURCE } from './hooks'
import { MATERIAL_SOURCE } from './material'
import { PIECES_SOURCE } from './pieces'
import { PLAYER_SOURCE } from './player'
import { REDUCE_SOURCE, reduceTimeline } from './reduce'
import { samplePage } from './sample'
import { SCROLL_SOURCE } from './scroll'
import { SEGMENT_SOURCE } from './segment'
import { buildTimeline } from './timeline'
import effectsData from './data/motion-effects.json'

const SIZE = { width: 1920, height: 1080 }
const CTX = { ...SIZE, seed: 'gaps3' }

const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]): Page => ({ ...createPage(), elements })
const picture = () => createImage({ x: 400, y: 200, width: 800, height: 500 })
/** one element with one effect, sampled at `t` */
function one(el: CanvasElement, a: Partial<ElementAnimation>, ctx = CTX) {
  const p = page([{ ...el, id: 'el', animation: anim(a) }])
  return (t: number) => samplePage(p, t, ctx).get('el')!
}
const r2 = (n: number | undefined) => Math.round((n ?? 0) * 100) / 100

describe('effects the catalogue named', () => {
  it('blur-in comes into focus from slightly larger', () => {
    const at = one(picture(), { effect: 'blur-in', duration: 800 })
    expect(at(0)).toMatchObject({ visible: true })
    expect(at(0).blur).toBe(12)
    expect(at(0).scale).toBe(1.04)
    expect(at(0).opacity).toBe(0)
    const mid = at(400)
    expect(mid.blur!).toBeGreaterThan(0)
    expect(mid.blur!).toBeLessThan(12)
    expect(at(800).blur ?? 0).toBe(0)
    expect(at(800).scale ?? 1).toBe(1)
    // the blur budget: at most 16 px
    expect(one(picture(), { effect: 'blur-in', params: { blur: 40 } })(0).blur).toBe(16)
  })

  it('wiggle turns twice to a seeded side and rests; as a loop it rests after 600 ms', () => {
    const kf = (a: Partial<ElementAnimation>) => {
      const t = buildTimeline(page([{ ...picture(), id: 'el', animation: anim(a) }]), CTX)
      return withEnds((t.auto[0] ?? t.loops![0]!).kf!)
    }
    const once = kf({ effect: 'wiggle', duration: 600 })
    const turns = once.map((f) => f.rotate ?? 0)
    expect(Math.max(...turns.map(Math.abs))).toBe(3)
    expect(Math.min(...turns)).toBe(-3)
    expect(Math.max(...turns)).toBe(3)
    expect(once.at(-1)!.rotate ?? 0).toBe(0)
    // another element turns its own way first (seeded)
    const sides = new Set(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => {
        const t = buildTimeline(
          page([{ ...picture(), id, animation: anim({ effect: 'wiggle', duration: 600 }) }]),
          CTX,
        )
        return Math.sign(t.auto[0]!.kf!.find((f) => f.rotate)!.rotate!)
      }),
    )
    expect(sides.size).toBe(2)
    // a 2 s loop: 600 ms of wiggle, then still
    const loop = kf({ effect: 'wiggle', duration: 2000, trigger: 'loop' })
    expect(frameAt(loop, 0.3).rotate ?? 0).toBe(0)
    expect(frameAt(loop, 0.9).rotate ?? 0).toBe(0)
    expect(Math.abs(frameAt(loop, 0.075).rotate ?? 0)).toBeGreaterThan(1)
    expect(EFFECTS.wiggle!.params).toEqual({ angle: 3 })
  })

  it('shake jolts four times on twos and rests; page shakes the page', () => {
    const at = one(picture(), { effect: 'shake', duration: 330 })
    // held frames of 1/12 s: four jolts, each the other way and smaller
    const xs = [0, 90, 170, 255].map((t) => at(t).x ?? 0)
    expect(Math.abs(xs[0]!)).toBe(8)
    for (let i = 1; i < 4; i++) {
      expect(Math.sign(xs[i]!)).toBe(-Math.sign(xs[i - 1]!))
      expect(Math.abs(xs[i]!)).toBeLessThan(Math.abs(xs[i - 1]!))
    }
    expect(at(40).x).toBe(xs[0])
    expect(at(330).x ?? 0).toBe(0)
    const page = one(picture(), { effect: 'shake', duration: 330, params: { page: true } })
    expect(page(0).x ?? 0).toBe(0)
    expect(Math.abs(page(0).shake![0])).toBe(8)
  })

  it('glow-up steps up by its level and settles', () => {
    const level = (n: number) =>
      one(picture(), { effect: 'glow-up', duration: 500, params: { level: n } })
    expect(r2(level(1)(250).bright)).toBe(1.15)
    expect(level(1)(250).glow).toBe(4)
    expect(r2(level(3)(250).bright)).toBe(1.45)
    expect(level(3)(250).glow).toBe(12)
    expect(level(3)(500).bright ?? 1).toBe(1)
    expect(level(3)(500).glow ?? 0).toBe(0)
  })

  it('every catalogue id claimed as built is registered', () => {
    for (const id of ['blur-in', 'wiggle', 'shake', 'glow-up']) {
      expect(EFFECTS[id], id).toBeDefined()
      expect(effectRow(id), id).toBeDefined()
      const data = (effectsData.effects as Record<string, { kind: string; ms: number }>)[id]!
      expect(data.kind).toBe(EFFECTS[id]!.kind)
      expect(data.ms).toBe(EFFECTS[id]!.duration)
    }
  })

  it('the new effects are listed in the PowerPoint notice and fade or stop under reduced motion', () => {
    expect(EFFECTS['blur-in']!.pptx).toEqual({ effect: 'fade', lossy: true })
    expect(EFFECTS['wiggle']!.pptx).toEqual({ effect: 'teeter', lossy: true })
    expect(EFFECTS['shake']!.pptx).toEqual({ effect: 'teeter', lossy: true })
    expect(EFFECTS['glow-up']!.pptx).toEqual({ effect: 'pulse', lossy: true })
    expect(EFFECTS['blur-in']!.reduced).toBe('fade')
    for (const id of ['wiggle', 'shake', 'glow-up']) expect(EFFECTS[id]!.reduced).toBe('none')
    const t = buildTimeline(
      page([{ ...picture(), id: 'el', animation: anim({ effect: 'blur-in' }) }]),
      CTX,
    )
    expect(reduceTimeline(t, 'reduced').auto[0]!.duration).toBe(200)
  })
})

describe('sheen on text', () => {
  it('sheen on text sweeps the glyphs line by line and is empty at rest', () => {
    const text = createText({ x: 0, y: 0, width: 1600, height: 200, text: 'Gold', fontSize: 80 })
    const t = buildTimeline(page([{ ...text, id: 'el', animation: anim({ effect: 'sheen' }) }]))
    const parts = t.auto[0]!.parts!
    const glyphs = parts.find((p) => p.part === 'sheen-text')!
    // the band grows into the runs from nothing and leaves them at the end
    expect(glyphs.kf[0]).toMatchObject({ o: 0, mark: 0 })
    expect(glyphs.kf.at(-1)!.mark).toBeGreaterThan(1)
    // the box band stays for warped text, shapes and pictures
    expect(parts.some((p) => p.part === 'sheen')).toBe(true)
  })
})

describe('the press of a whole button', () => {
  const pill = () =>
    createShape({ id: 'pill', x: 100, y: 700, width: 300, height: 60, shapeId: 'pill' })
  const label = (a?: ElementAnimation) =>
    createText({
      id: 'label',
      x: 140,
      y: 712,
      width: 120,
      height: 36,
      text: 'Send',
      ...(a ? { animation: a } : {}),
    })
  const press = anim({ effect: 'tap-press', trigger: 'hover', duration: 120 })
  const APP = { width: 390, height: 844, seed: 'press' }

  it("pressing a label presses the button under it about the button's centre", () => {
    const p = page([
      { ...createShape({ id: 'ground', x: 0, y: 0, width: 390, height: 844 }), deco: 'ground' },
      pill(),
      label(press),
    ])
    const t = buildTimeline(p, APP)
    const steps = t.hover!
    expect(steps.map((s) => s.id).sort()).toEqual(['label', 'pill'])
    for (const s of steps) expect([...s.on!].sort()).toEqual(['label', 'pill'])
    // the label turns about the pill's centre (250, 730), in its own box
    expect(steps.find((s) => s.id === 'label')!.origin).toBe('110px 18px')
    const pressed = samplePage(p, 0, { ...APP, hover: ['label'] })
    expect(pressed.get('pill')!.scale).toBe(0.97)
    expect(pressed.get('label')!.scale).toBe(0.97)
    expect(samplePage(p, 0, APP).get('pill')!.scale ?? 1).toBe(1)
    // the ground is never a button
    expect(pressed.get('ground')?.scale ?? 1).toBe(1)
  })

  it('a pressed button presses the labels on it', () => {
    const p = page([{ ...pill(), animation: press }, label()])
    const t = buildTimeline(p, APP)
    expect(t.hover!.map((s) => s.id).sort()).toEqual(['label', 'pill'])
    expect(samplePage(p, 0, { ...APP, hover: ['label'] }).get('pill')!.scale).toBe(0.97)
  })

  it('a pill on a card presses without the card', () => {
    const card = createShape({ id: 'card', x: 20, y: 600, width: 350, height: 200 })
    const p = page([card, { ...pill(), animation: press }, label()])
    const pressed = samplePage(p, 0, { ...APP, hover: ['pill'] })
    expect(pressed.get('pill')!.scale).toBe(0.97)
    expect(pressed.get('label')!.scale).toBe(0.97)
    expect(pressed.get('card')?.scale ?? 1).toBe(1)
    // a lone pressed element presses alone, without `on`
    const lone = buildTimeline(page([{ ...pill(), animation: press }]), APP)
    expect(lone.hover![0]!.on).toBeUndefined()
  })
})

describe('the link carries the arrival', () => {
  function app(): ArtboardDocument {
    const d = createDocument({ width: 400, height: 800 })
    d.kind = 'app'
    d.pages.push(createPage(), createPage())
    const [a, b] = d.pages as [Page, Page, Page]
    b.transition = { effect: 'fade-through', duration: 300 }
    a.elements = [
      createShape({ id: 'tab', x: 0, y: 740, width: 100, height: 60, link: { page: b.id } }),
      createShape({
        id: 'send',
        x: 40,
        y: 200,
        width: 320,
        height: 160,
        link: { page: b.id, transition: { effect: 'shared-axis', params: { axis: 'z' } } },
      }),
    ]
    b.elements = [
      createShape({
        id: 'back',
        x: 0,
        y: 0,
        width: 60,
        height: 60,
        link: { page: a.id, transition: { effect: 'shared-axis', duration: 250 } },
      }),
      createShape({
        id: 'home',
        x: 100,
        y: 0,
        width: 60,
        height: 60,
        link: { page: a.id, transition: { effect: 'wipe', params: { from: 'top' } } },
      }),
    ]
    return d
  }

  it("a link's transition plays going there and its back form going back", () => {
    const d = app()
    expect(arrivalQuery(d, 0, 1, 'send')).toBe('?tr=shared-axis-z&ms=300')
    expect(arrivalQuery(d, 1, 0, 'back')).toBe('?tr=shared-axis-back&ms=250')
    // without a back form, going back plays the link's own form
    expect(arrivalQuery(d, 1, 0, 'home')).toBe('?tr=wipe-from-top&ms=600')
  })

  it("without a link transition the screen's own plays", () => {
    const d = app()
    expect(arrivalQuery(d, 0, 1, 'tab')).toBe('?tr=fade-through&ms=300')
    expect(arrivalQuery(d, 0, 1)).toBe('?tr=fade-through&ms=300')
  })
})

describe('transition options in the Animate panel', () => {
  it('the panel offers the transition options and changing the duration keeps them', () => {
    const keys = (id: string) => transitionRow(id)!.params?.map((p) => p.key)
    expect(keys('fade')).toEqual(['through'])
    for (const id of ['wipe', 'push', 'cover', 'uncover']) expect(keys(id)).toEqual(['from'])
    expect(keys('shared-axis')).toEqual(['axis'])
    // the defaults are the transitions' own
    expect(TRANSITIONS.wipe!.params).toEqual({ from: 'left' })
    expect(TRANSITIONS.push!.params).toEqual({ from: 'right' })
    expect(TRANSITIONS.fade!.params).toEqual({ through: 'none' })
    expect(TRANSITIONS['shared-axis']!.params).toEqual({ axis: 'x' })
    for (const r of TRANSITION_ROWS)
      for (const p of r.params ?? []) {
        const v = TRANSITIONS[r.id]!.params![p.key]
        expect(p.control === 'choice' && p.options.some((o) => o.value === v), r.id).toBe(true)
      }
    const p = createPage()
    p.transition = { effect: 'wipe', duration: 600, params: { from: 'top' } }
    setTransition(p, 'wipe', 900)
    expect(p.transition).toEqual({ effect: 'wipe', duration: 900, params: { from: 'top' } })
    setTransition(p, 'push')
    expect(p.transition).toEqual({ effect: 'push', duration: 900 })
    const d = createDocument({ width: 400, height: 300 })
    d.pages.push(createPage())
    d.pages[0]!.transition = { effect: 'wipe', duration: 600, params: { from: 'top' } }
    transitionToAll(d, d.pages[0]!)
    expect(d.pages[1]!.transition).toEqual(d.pages[0]!.transition)
    expect(d.pages[1]!.transition!.params).not.toBe(d.pages[0]!.transition!.params)
  })
})

describe('runtime', () => {
  it('the runtime fits the 14 KB budget', () => {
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
  })
})
