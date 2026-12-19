// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, GroupElement } from '../types'
import { createPage, createShape, createText } from '../utils/factory'
import { buildTimeline, moveStep } from './timeline'

const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]) => ({ ...createPage(), elements })

describe('buildTimeline', () => {
  it("the timeline gives an effect's first step its sound and loops none", () => {
    const wav = { name: 'old.wav', src: 'data:audio/wav;base64,UklGRg==' }
    const text = createText({
      text: 'one\ntwo',
      animation: anim({ sound: 'pop', byParagraph: true }),
    })
    const click = createShape({ animation: anim({ trigger: 'click', order: 1, sound: wav }) })
    const loop = createShape({
      animation: anim({ effect: 'pulse', trigger: 'loop', sound: 'boing' }),
    })
    const quiet = createShape({ animation: anim() })
    const t = buildTimeline(page([text, click, loop, quiet]))
    const first = t.auto.find((s) => s.id === text.id && !s.more)!
    expect(first.sound).toBe('pop')
    // its later paragraph does not sound again
    expect(t.auto.find((s) => s.id === text.id && s.more)!.sound).toBeUndefined()
    expect(t.clicks[0]![0]!.sound).toMatch(/^file:[0-9a-z]+$/)
    expect(t.auto.find((s) => s.id === quiet.id)!.sound).toBeUndefined()
    expect(t.loops?.every((s) => s.sound === undefined)).toBe(true)
  })

  it('returns empty groups for a page without animations', () => {
    expect(buildTimeline(page([createText(), createShape()]))).toEqual({ auto: [], clicks: [] })
  })

  it('sorts by order, keeping array order for equal orders', () => {
    const a = createText({ animation: anim({ order: 2 }) })
    const b = createText({ animation: anim({ order: 1 }) })
    const c = createText({ animation: anim({ order: 1 }) })
    const t = buildTimeline(page([a, b, c]))
    expect(t.auto.map((s) => s.id)).toEqual([b.id, c.id, a.id])
  })

  it('click elements sharing an order are revealed by the same click', () => {
    const a = createText({ animation: anim({ trigger: 'click', order: 1 }) })
    const b = createText({ animation: anim({ trigger: 'click', order: 2 }) })
    const c = createText({ animation: anim({ trigger: 'click', order: 1, delay: 150 }) })
    const t = buildTimeline(page([a, b, c]))
    expect(t.clicks.map((g) => g.map((s) => s.id))).toEqual([[a.id, c.id], [b.id]])
  })

  it('splits auto steps from click steps, one click per order', () => {
    const a = createText({ animation: anim({ trigger: 'click', order: 3 }) })
    const b = createText({
      animation: anim({ order: 1, effect: 'zoom', duration: 700, delay: 100 }),
    })
    const c = createText({ animation: anim({ trigger: 'click', order: 2 }) })
    const t = buildTimeline(page([a, b, c]))
    expect(t.auto).toMatchObject([{ id: b.id, effect: 'zoom', duration: 700, delay: 100 }])
    expect(t.clicks.map((g) => g.map((s) => s.id))).toEqual([[c.id], [a.id]])
  })

  it('includes animated children of groups, and the group itself', () => {
    const child = createText({ animation: anim({ order: 2 }) })
    const group: GroupElement = {
      ...createShape(),
      type: 'group',
      children: [child],
      animation: anim({ order: 1 }),
    } as unknown as GroupElement
    const t = buildTimeline(page([group]))
    expect(t.auto.map((s) => s.id)).toEqual([group.id, child.id])
  })

  it('skips hidden elements', () => {
    const t = buildTimeline(page([createText({ hidden: true, animation: anim() })]))
    expect(t.auto).toEqual([])
  })
})

describe('several effects on one element', () => {
  it("an element's effects play in order: entrance, emphasis, exit", () => {
    const a = createText({
      animation: anim({ effect: 'fade', order: 0 }),
      animations: [
        anim({ effect: 'pulse', trigger: 'click', order: 1 }),
        anim({ effect: 'fade-out', trigger: 'click', order: 2 }),
      ],
    })
    const t = buildTimeline(page([a]))
    expect(t.auto.map((s) => s.effect)).toEqual(['fade'])
    expect(t.clicks.map((c) => c.map((s) => [s.id, s.effect]))).toEqual([
      [[a.id, 'pulse']],
      [[a.id, 'fade-out']],
    ])
  })
})

describe('By Paragraph builds', () => {
  it('a by-paragraph build plays paragraph by paragraph', () => {
    const text = createText({
      text: 'One\n\nTwo\nThree',
      animation: anim({ trigger: 'click', order: 1, byParagraph: true }),
    })
    const other = createShape({ animation: anim({ trigger: 'click', order: 1 }) })
    const last = createShape({ animation: anim({ trigger: 'click', order: 2 }) })
    const t = buildTimeline(page([text, other, last]))
    // the first paragraph with its click's group; every other non-empty one on its own click
    expect(t.clicks.map((g) => g.map((s) => [s.id, s.paragraph]))).toEqual([
      [
        [text.id, 0],
        [other.id, undefined],
      ],
      [[text.id, 2]],
      [[text.id, 3]],
      [[last.id, undefined]],
    ])
    expect(t.clicks[1]![0]!.more).toBe(true)
  })

  it('with the page, paragraphs play one after the other', () => {
    const text = createText({
      text: 'One\nTwo',
      animation: anim({ duration: 400, byParagraph: true }),
    })
    const other = createShape({ animation: anim({ duration: 900, delay: 100 }) })
    const t = buildTimeline(page([text, other]))
    expect(t.auto.map((s) => [s.id, s.paragraph, s.delay])).toEqual([
      [text.id, 0, 0],
      [other.id, undefined, 100],
      // after the group's last end (100 + 900), counted from the last start (100)
      [text.id, 1, 900],
    ])
  })

  it('a box with one paragraph plays as one object', () => {
    const text = createText({ text: 'Only', animation: anim({ byParagraph: true }) })
    const [only, ...rest] = buildTimeline(page([text])).auto
    expect(only).toMatchObject({ id: text.id, effect: 'fade', duration: 500, delay: 0 })
    expect(only!.paragraph).toBeUndefined()
    expect(rest).toEqual([])
  })
})

describe('reordering in the Animations pane', () => {
  it('moving a step keeps the steps one click reveals together', () => {
    const a = createText({ animation: anim({ trigger: 'click', order: 1 }) })
    // b plays with a (the same click)
    const b = createText({ animation: anim({ trigger: 'click', order: 1 }) })
    const c = createText({ animation: anim({ trigger: 'click', order: 2 }) })
    const p = page([a, b, c])
    // c moves up, past the whole click of a and b
    moveStep(p, 2, -1)
    expect(buildTimeline(p).clicks.map((g) => g.map((s) => s.id))).toEqual([[c.id], [a.id, b.id]])
    // and back down: a and b still share their click
    moveStep(p, 0, 1)
    expect(buildTimeline(p).clicks.map((g) => g.map((s) => s.id))).toEqual([[a.id, b.id], [c.id]])
  })

  it("moving a step with at swaps its start with its neighbour's", () => {
    const VIDEO = { width: 1920, height: 1080, seed: 'm', video: true }
    const a = createShape({ id: 'a', animation: anim({ order: 0, at: 1000 }) })
    const b = createShape({ id: 'b', animation: anim({ order: 1, at: 3000 }) })
    // a timed element's chained step, and one more after it
    const c = createShape({
      id: 'c',
      time: { start: 500 },
      animation: anim({ order: 2, delay: 200 }),
    })
    const d = createShape({ id: 'd', animation: anim({ order: 3, delay: 100 }) })
    const p = page([a, b, c, d])
    const starts = () => {
      let at = 0
      return buildTimeline(p, VIDEO).auto.map((s) => [s.id, (at += s.delay)])
    }
    expect(starts()).toEqual(
      [
        ['a', 1000],
        ['b', 3000],
        ['c', 3700],
        ['d', 3300],
      ].sort((x, y) => (x[1] as number) - (y[1] as number)),
    )
    // b moves earlier: it takes a's start, a takes b's; c and d keep theirs
    moveStep(p, 1, -1)
    expect(starts()).toEqual([
      ['b', 1000],
      ['a', 3000],
      ['d', 3300],
      ['c', 3700],
    ])
    expect([a, b, c, d].map((e) => e.animation!.order)).toEqual([1, 0, 2, 3])
  })
})

describe('absolute starts (docs/spec/video.md, 1, Absolute starts)', () => {
  const VIDEO = { width: 1920, height: 1080, seed: 'at', video: true }
  /** each automatic step's start on the page's clock, by element id */
  const starts = (t: ReturnType<typeof buildTimeline>) => {
    let at = 0
    return Object.fromEntries(t.auto.map((s) => [s.id, (at += s.delay)]))
  }

  it('a step with at starts at that time on the scene clock', () => {
    const a = createShape({ id: 'a', animation: anim({ order: 0, delay: 300 }) })
    const b = createShape({ id: 'b', animation: anim({ order: 1, delay: 400, at: 2500 }) })
    const c = createShape({ id: 'c', animation: anim({ order: 2, delay: 100, at: 1000 }) })
    // every kind of document plays it, not only videos
    expect(starts(buildTimeline(page([a, b, c])))).toEqual({ a: 300, c: 1000, b: 2500 })
    expect(starts(buildTimeline(page([a, b, c]), VIDEO))).toEqual({ a: 300, c: 1000, b: 2500 })
  })

  it("at ignores the element's time start and the chain", () => {
    const a = createShape({ id: 'a', animation: anim({ delay: 800 }) })
    const b = createShape({
      id: 'b',
      time: { start: 2000 },
      animation: anim({ order: 1, delay: 500, at: 2100 }),
    })
    // without at: 800 + 500 on the chain, plus the element's start
    const chained = createShape({
      id: 'c',
      time: { start: 2000 },
      animation: anim({ order: 2, delay: 0 }),
    })
    expect(starts(buildTimeline(page([a, b]), VIDEO))).toEqual({ a: 800, b: 2100 })
    const t = buildTimeline(page([a, { ...b, animation: anim({ order: 1, delay: 500 }) }]), VIDEO)
    expect(starts(t)).toEqual({ a: 800, b: 3300 })
    expect(starts(buildTimeline(page([chained]), VIDEO))).toEqual({ c: 2000 })
  })

  it('a chained step after an at step counts from it', () => {
    const a = createShape({ id: 'a', animation: anim({ order: 0, at: 3000 }) })
    const b = createShape({ id: 'b', animation: anim({ order: 1, delay: 250 }) })
    const c = createShape({
      id: 'c',
      time: { start: 500 },
      animation: anim({ order: 2, delay: 100 }),
    })
    expect(starts(buildTimeline(page([a, b, c]), VIDEO))).toEqual({ a: 3000, b: 3250, c: 3850 })
  })

  it('at wins over sync', () => {
    const a = createShape({ id: 'a', animation: anim({ order: 0, delay: 1000 }) })
    const b = createShape({ id: 'b', animation: anim({ order: 1, sync: 'a', at: 400 }) })
    expect(starts(buildTimeline(page([a, b]), VIDEO))).toEqual({ b: 400, a: 1000 })
  })

  it('at on a click or loop step is ignored', () => {
    const a = createShape({ id: 'a', animation: anim({ order: 0, delay: 200 }) })
    const b = createShape({ id: 'b', animation: anim({ order: 1, trigger: 'click', at: 50 }) })
    const t = buildTimeline(page([a, b]))
    expect(starts(t)).toEqual({ a: 200 })
    expect(t.clicks[0]![0]!.delay).toBe(0)
  })
})
