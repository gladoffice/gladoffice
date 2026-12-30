// SPDX-License-Identifier: Apache-2.0
// What a video plays and when (docs/spec/editors.md, Video and animated GIF export).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, ElementAnimation, Page } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { buildTimeline } from '../../animation/timeline'
import {
  CLICK_GAP,
  HOLD,
  frameCount,
  frameTime,
  outputSize,
  placementIn,
  pageFrames,
  pageTiming,
  planVideo,
  videoAt,
} from './plan'

const fx = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

/** a page whose elements play these effects */
const pageWith = (effects: ElementAnimation[], extra: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements: effects.map((animation) => createShape({ animation })),
  ...extra,
})

const deck = (pages: Page[]): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'deck',
  pages,
})

describe('pageTiming', () => {
  it('the seconds per page apply only to pages without their own time', () => {
    const still = buildTimeline(pageWith([]))
    expect(pageTiming(still, undefined, 5000)).toEqual({ duration: 5000, clicks: [] })
    expect(pageTiming(still, 2000, 5000)).toEqual({ duration: 2000, clicks: [] })
    // a long automatic sequence holds the page until it has played
    const long = buildTimeline(pageWith([fx({ duration: 4000 })]))
    expect(pageTiming(long, 2000, 5000).duration).toBe(4000)
    expect(pageTiming(long, undefined, 3000).duration).toBe(4000 + HOLD)
  })

  it('timed click builds play as the show plays them', () => {
    const t = buildTimeline(
      pageWith([
        fx({ duration: 500 }),
        fx({ trigger: 'click', order: 1, duration: 800 }),
        fx({ trigger: 'click', order: 2, duration: 3000 }),
      ]),
    )
    // first build once the time has passed, the next after the time again, never before
    // the build before has ended
    expect(pageTiming(t, 2000, 5000)).toEqual({ clicks: [2000, 4000], duration: 7000 })
  })

  it('untimed click builds play at a fixed interval after the one before', () => {
    const t = buildTimeline(
      pageWith([
        fx({ duration: 500 }),
        fx({ trigger: 'click', order: 1, duration: 800 }),
        fx({ trigger: 'click', order: 2, duration: 600 }),
      ]),
    )
    const first = 500 + CLICK_GAP
    const second = first + 800 + CLICK_GAP
    expect(pageTiming(t, undefined, 5000)).toEqual({
      clicks: [first, second],
      duration: Math.max(5000, second + 600 + HOLD),
    })
  })
})

describe('planVideo', () => {
  const pages = [
    pageWith([fx()]),
    pageWith([fx()], { transition: { effect: 'push', duration: 600 }, advanceAfter: 3000 }),
    pageWith([], { hidden: true }),
    pageWith([], { transition: { effect: 'morph', duration: 800 } }),
  ]
  const doc = deck(pages)

  it("a deck's timeline becomes frame times: auto, timed clicks, fixed-interval clicks, transitions", () => {
    const plan = planVideo(doc, { perPage: 4000 })
    // the hidden slide is skipped, unless its number was given
    expect(plan.pages.map((p) => p.index)).toEqual([0, 1, 3])
    const named = planVideo(doc, { pages: [2], perPage: 4000 })
    expect(named.pages.map((p) => p.index)).toEqual([2])
    expect(plan.pages.map((p) => p.start)).toEqual([0, 4000, 7000])
    expect(plan.duration).toBe(11000)
    // the first page exported plays no transition; Morph plays as a fade
    expect(plan.pages[0]!.transition).toBeUndefined()
    expect(plan.pages[1]!.transition).toEqual({ effect: 'push', duration: 600 })
    expect(plan.pages[2]!.transition).toEqual({ effect: 'fade', duration: 800 })
    expect(plan.notes).toContain('morph')

    expect(frameCount(plan, 30)).toBe(330)
    expect(frameTime(45, 30)).toBe(1500)
    // inside the push: the page before runs on under the new one
    expect(videoAt(plan, 4300)).toEqual({
      current: 1,
      local: 300,
      previous: { index: 0, local: 4300 },
      transition: { effect: 'push', duration: 600, local: 300 },
    })
    expect(videoAt(plan, 5000)).toEqual({ current: 1, local: 1000 })
    expect(videoAt(plan, 0)).toEqual({ current: 0, local: 0 })
    // the very end shows the last page
    expect(videoAt(plan, 11000).current).toBe(2)
  })

  it('the last frame before a cut shows the scene at its end', () => {
    // 2880 ms then 1000 ms, a hard cut: at 30 fps the last frame of the first page is at
    // 2866.7 ms, which shows its end; the page after a transition runs on under it
    const plan = planVideo(
      deck([pageWith([], { advanceAfter: 2880 }), pageWith([], { advanceAfter: 1000 })]),
      { pages: [0, 1], perPage: 1000 },
    )
    const frame = 1000 / 30
    const last = videoAt(plan, frameTime(86, 30), frame)
    expect(last.current).toBe(0)
    expect(last.local).toBeGreaterThan(2880 - 0.01)
    expect(last.local).toBeLessThan(2880)
    // the frames before it and after the cut keep their own times
    expect(videoAt(plan, frameTime(85, 30), frame).local).toBeCloseTo(2833.33, 1)
    expect(videoAt(plan, frameTime(87, 30), frame)).toEqual({ current: 1, local: 20 })
    // the video's own last frame shows its end too
    expect(videoAt(plan, frameTime(frameCount(plan, 30) - 1, 30), frame).local).toBeGreaterThan(
      1000 - 0.01,
    )
    // pageFrames draws the same moments
    expect(pageFrames(plan, 0, 30).at(-1)).toBe(last.local)
    // under a transition the page before runs on: no change
    const faded = planVideo(
      deck([
        pageWith([], { advanceAfter: 2880 }),
        pageWith([], { advanceAfter: 1000, transition: { effect: 'fade', duration: 500 } }),
      ]),
      { pages: [0, 1], perPage: 1000 },
    )
    expect(videoAt(faded, frameTime(86, 30), frame).local).toBeCloseTo(2866.67, 1)
  })

  it('exports the current page alone, without its transition', () => {
    const plan = planVideo(doc, { pages: [1], perPage: 4000 })
    expect(plan.pages).toHaveLength(1)
    expect(plan.pages[0]!.transition).toBeUndefined()
    expect(plan.duration).toBe(3000)
  })

  it('picks a random transition from the page seed, the same every time', () => {
    const r = deck([
      pageWith([]),
      pageWith([], { transition: { effect: 'random', duration: 500 } }),
    ])
    const a = planVideo(r, { pages: [0, 1], perPage: 1000 })
    const b = planVideo(r, { pages: [0, 1], perPage: 1000 })
    expect(a.pages[1]!.transition!.effect).not.toBe('random')
    expect(a.pages[1]!.transition).toEqual(b.pages[1]!.transition)
  })

  it('a transition never outlasts its page', () => {
    const short = deck([
      pageWith([]),
      pageWith([], { transition: { effect: 'fade', duration: 3000 }, advanceAfter: 1000 }),
    ])
    expect(planVideo(short, { pages: [0, 1], perPage: 1000 }).pages[1]!.transition).toEqual({
      effect: 'fade',
      duration: 1000,
    })
  })
})

describe('outputSize', () => {
  it('720p and 1080p are the short side; the page size is capped at 4K', () => {
    expect(outputSize(1920, 1080, 720)).toEqual({ width: 1280, height: 720 })
    expect(outputSize(1080, 1920, 1080)).toEqual({ width: 1080, height: 1920 })
    expect(outputSize(1024, 768, 1080)).toEqual({ width: 1440, height: 1080 })
    expect(outputSize(1080, 1920, 'page')).toEqual({ width: 1080, height: 1920 })
    expect(outputSize(4961, 7016, 'page')).toEqual({ width: 2160, height: 3054 })
    // sides are even
    expect(outputSize(1001, 1001, 'page')).toEqual({ width: 1002, height: 1002 })
  })

  it('a page of another shape sits in the middle of the frame', () => {
    expect(placementIn({ width: 1920, height: 1080 }, 1080, 1080)).toEqual({
      scale: 1,
      x: 420,
      y: 0,
    })
  })

  it('a frame of even sides is filled to its edges', () => {
    const size = outputSize(1920, 1080, 480)
    expect(size).toEqual({ width: 854, height: 480 })
    const at = placementIn(size, 1920, 1080)
    expect(at.x).toBeCloseTo(0)
    expect(at.x + 1920 * at.scale).toBeCloseTo(854)
    expect(at.y).toBeLessThanOrEqual(0)
    expect(at.y + 1080 * at.scale).toBeGreaterThanOrEqual(480)
  })
})
