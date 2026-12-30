// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/design-animation.md, Animated presentations
import { describe, expect, it } from 'vitest'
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
