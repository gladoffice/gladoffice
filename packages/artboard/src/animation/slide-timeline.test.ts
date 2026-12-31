// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/design-animation.md, Animated presentations
import { describe, expect, it } from 'vitest'
import { createChart } from '../chart/data'
import { createMedia } from '../media/media'
import { createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { effectsOf } from './effects'
import { clicksOnly, toClicks, toTimeline } from './slide-clicks'
import {
  fitTimeline,
  movedPause,
  pausesOf,
  withLength,
  withPause,
  withoutPause,
} from './slide-timeline'
import { buildTimeline } from './timeline'

const fx = (over: Partial<ElementAnimation>): ElementAnimation => ({
  effect: 'fade',
  duration: 400,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const slide = (...els: CanvasElement[]): Page => ({ ...createPage(), elements: els })
/** each group's steps with their starts in it */
const played = (page: Page) => {
  const t = buildTimeline(page)
  return [t.auto, ...t.clicks].map((group) => {
    let at = 0
    return group
      .map((s) => ({ id: s.id, at: (at += s.delay) }))
      .sort((x, y) => x.at - y.at)
      .map((s) => `${s.id} ${s.at}`)
  })
}

describe('a slide timeline', () => {
  it("a slide's clicks become pause points and come back as clicks", () => {
    const page = slide(
      createShape({ id: 'late', animation: fx({ order: 1, trigger: 'click', delay: 300 }) }),
      createShape({ id: 'a', animation: fx({ order: 0, delay: 200 }) }),
      createShape({ id: 'b', animation: fx({ order: 1, trigger: 'click', effect: 'spin' }) }),
      createShape({ id: 'c', animation: fx({ order: 2, trigger: 'click' }) }),
    )
    const before = played(page)
    expect(before).toEqual([['a 200'], ['late 300', 'b 300'], ['c 0']])
    toTimeline(page)
    expect(pausesOf(page.timeline!)).toEqual([600, 1300])
    expect(page.timeline!.length).toBe(1800)
    expect(played(page)).toEqual([['a 200', 'late 900', 'b 900', 'c 1300']])
    toClicks(page)
    expect(page.timeline).toBeUndefined()
    expect(played(page)).toEqual(before)
  })

  it('the steps of one click keep their starts whatever their order on the page', () => {
    const page = slide(
      createShape({ id: 'second', animation: fx({ at: 1500 }) }),
      createShape({ id: 'first', animation: fx({ at: 1100 }) }),
    )
    page.timeline = { length: 3000, segments: [{ start: 0 }, { start: 1000 }] }
    toClicks(page)
    expect(played(page)).toEqual([[], ['first 100', 'second 500']])
  })

  it('a clip with another effect on it still stops at a pause point, and a path keeps where it turns back', () => {
    const clip = createMedia({ kind: 'audio', src: '', mimeType: 'audio/mpeg' })
    const page = slide(
      {
        ...clip,
        duration: 60000,
        animations: [fx({ effect: 'play', duration: 0, at: 0 }), fx({ effect: 'spin', at: 300 })],
      },
      createShape({
        animation: fx({ effect: 'path', path: 'M 0 0 L 200 0 L 0 0', at: 500, duration: 1000 }),
      }),
    )
    // three quarters of the way: past the turn
    effectsOf(page.elements[1]!)[0]!.easing = 'linear'
    page.timeline = { length: 3000, segments: [{ start: 0 }, { start: 1250 }] }
    toClicks(page, true)
    const [sound, shape] = page.elements.map((el) => effectsOf(el))
    expect(sound!.map((a) => a.effect).sort()).toEqual(['pause', 'play', 'play', 'spin'])
    expect(shape![0]!.path).toMatch(/^M 0 0 L (19\d|200)(\.\d+)? 0 L \d+(\.\d+)? 0$/)
  })

  it('a by-paragraph build becomes a step for each paragraph', () => {
    const el = createText({
      id: 't',
      text: 'one\ntwo\nthree',
      animation: fx({ trigger: 'click', byParagraph: true }),
    })
    const page = slide(el)
    toTimeline(page)
    expect(effectsOf(page.elements[0]!).map((a) => [a.params?.paragraph, a.at])).toEqual([
      [0, 500],
      [1, 1000],
      [2, 1500],
    ])
    expect(pausesOf(page.timeline!)).toEqual([500, 1000, 1500])
  })

  it('an effect a click on another element starts is left alone, and a paragraph build sounds once', () => {
    const page = slide(
      createText({
        id: 't',
        text: 'one\ntwo',
        animation: fx({ trigger: 'click', byParagraph: true, clickOn: 'b' }),
      }),
      createShape({ id: 'b' }),
      createText({
        id: 'u',
        text: 'one\ntwo',
        animation: fx({ trigger: 'click', byParagraph: true, sound: 'pop', order: 1 }),
      }),
    )
    const before = structuredClone(effectsOf(page.elements[0]!))
    toTimeline(page)
    expect(effectsOf(page.elements[2]!).map((a) => a.sound)).toEqual(['pop', undefined])
    toClicks(page)
    expect(effectsOf(page.elements[0]!)).toEqual(before)
  })

  it("steps keep their starts beside a chart's parts and an element's effects stored out of turn", () => {
    const chart = {
      ...createChart(),
      id: 'c',
      animation: fx({ effect: 'chart-grow', at: 1100 }),
    } as CanvasElement
    const page = slide(
      chart,
      createShape({
        id: 'a',
        animations: [fx({ effect: 'spin', at: 1800 }), fx({ at: 1400 })],
      }),
    )
    page.timeline = { length: 3000, segments: [{ start: 0 }, { start: 1000 }] }
    toClicks(page)
    const at: Record<string, number> = {}
    let now = 0
    for (const s of buildTimeline(page).clicks[0]!) {
      now += s.delay
      if (!s.chartPart) at[s.effect] = now
    }
    expect(at).toEqual({ 'chart-grow': 100, spin: 800, fade: 400 })
  })

  it('an element with a time of its own comes and goes when there are only clicks', () => {
    const page = slide(createShape({ id: 'a', time: { start: 1200, end: 2500 } }))
    page.timeline = {
      length: 3000,
      segments: [{ start: 0 }, { start: 1000, notes: 'Second' }, { start: 2000 }],
    }
    page.notes = 'Whole'
    const out = clicksOnly(page)
    expect(played(out)).toEqual([[], ['a 200'], ['a 500']])
    expect(out.elements[0]).not.toHaveProperty('time')
    expect(out.notes).toBe('Whole\nSecond')
    expect(page.timeline).toBeDefined()
    expect(clicksOnly(out)).toBe(out)
  })

  it('a timeline from a file is fitted or dropped', () => {
    expect(fitTimeline(null)).toBeUndefined()
    expect(fitTimeline({ segments: [] })).toBeUndefined()
    expect(fitTimeline({ length: 10 })).toEqual({ length: 500, segments: [{ start: 0 }] })
    expect(pausesOf(fitTimeline({ length: 3000, segments: [{ start: 1000 }] })!)).toEqual([1000])
    expect(
      fitTimeline({
        length: 3000,
        segments: [
          { start: 2000, notes: 'c' },
          { start: 40 },
          { start: 'x' },
          { start: 2050, notes: 'd' },
          { start: 9000, notes: 'e' },
        ],
      }),
    ).toEqual({ length: 3000, segments: [{ start: 0 }, { start: 2000, notes: 'c\nd\ne' }] })
  })

  it('pause points are added, moved between their neighbours and removed with their notes kept', () => {
    let t = { length: 3000, segments: [{ start: 0, notes: 'a' }] } as NonNullable<Page['timeline']>
    t = withPause(withPause(t, 2000), 1000)
    expect(pausesOf(t)).toEqual([1000, 2000])
    expect(withPause(t, 1040)).toEqual(t)
    expect(pausesOf(movedPause(t, 1, 5000))).toEqual([1900, 2000])
    expect(pausesOf(movedPause(t, 2, 0))).toEqual([1000, 1100])
    t.segments[1]!.notes = 'b'
    expect(withoutPause(t, 1).segments).toEqual([{ start: 0, notes: 'a\nb' }, { start: 2000 }])
    expect(pausesOf(withLength(t, 1500))).toEqual([1000])
  })
})
