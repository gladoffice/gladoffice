// SPDX-License-Identifier: Apache-2.0
// A text's exit line by line, word by word or letter by letter (docs/spec/motion.md, 9.39).
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AnimationEffect, ElementAnimation } from '../../types'
import { createPage, createShape, createText } from '../../utils/factory'
import { livePieces } from '../pieces'
import { artboardPlayer } from '../player'
import { reduceTimeline } from '../reduce'
import { samplePage } from '../sample'
import { buildTimeline } from '../timeline'
import { glyphStep } from '../../export/video/split'

const CTX = { width: 1920, height: 1080, seed: 'exit' }
const EXITS = ['fade-out', 'zoom-out', 'fly-out-down', 'fly-out-left'] as AnimationEffect[]
const exit = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade-out',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 1,
  params: { split: 'word' },
  ...over,
})
const rise: ElementAnimation = {
  effect: 'text-pop',
  duration: 600,
  delay: 0,
  trigger: 'auto',
  order: 0,
  split: 'grapheme',
}
const page = (animations: ElementAnimation[], shape = false) => ({
  ...createPage(),
  elements: [
    {
      ...(shape ? createShape({ id: 't' }) : createText({ id: 't', text: 'One two three' })),
      animations,
    },
  ],
})

describe('exits by segment (docs/spec/motion.md, 9.39)', () => {
  it('an exit split by word moves each word as the whole text leaves, in turn', () => {
    for (const effect of EXITS) {
      const whole = buildTimeline(page([exit({ effect, params: {} })]), CTX).auto[0]!
      const split = buildTimeline(page([exit({ effect })]), CTX).auto[0]!
      expect(split.kf, effect).toBeUndefined()
      expect(split.seg, effect).toMatchObject({ by: 'word', n: 3, st: 40 })
      const { o: _, ...to } = whole.kf!.at(-1)!
      expect(split.seg!.kf!.at(-1), effect).toMatchObject(to)
      // the video export draws the words from their pictures
      expect(glyphStep(split), effect).toBe(true)
    }
    const at = (t: number) => samplePage(page([exit()]), t, CTX).get('t')!
    const [one, two, three] = at(500).segments!.map((f) => f.opacity!)
    expect(one).toBeLessThan(two!)
    expect(two).toBeLessThan(three!)
    expect(at(1000)).toMatchObject({ visible: false })
  })

  it('an exit without a split, or on a shape, leaves as one', () => {
    for (const p of [page([exit({ params: {} })]), page([exit({ params: { split: 'x' } })])])
      expect(buildTimeline(p, CTX).auto[0]!.seg).toBeUndefined()
    const shape = buildTimeline(page([exit()], true), CTX).auto[0]!
    expect(shape.seg).toBeUndefined()
    expect(shape.kf!.at(-1)).toMatchObject({ opacity: 0 })
  })

  it("a split exit on warped text leaves as one: its letters are the picture's", () => {
    const p = page([exit()])
    Object.assign(p.elements[0]!, { warp: { preset: 'textArchUp' } })
    const s = buildTimeline(p, CTX).auto[0]!
    expect(s.seg).toBeUndefined()
    expect(s.kf!.at(-1)).toMatchObject({ opacity: 0 })
  })

  it('reduced: a split exit fades as one', () => {
    const s = reduceTimeline(buildTimeline(page([exit()]), CTX), 'reduced').auto[0]!
    expect(s.seg).toBeUndefined()
    expect(s.kf!.map((f) => f.opacity)).toEqual([1, 0])
  })

  it("a split exit leaves the entrance's segments alone until it starts (sampler)", () => {
    const p = page([rise, exit({ delay: 600 })])
    expect(samplePage(p, 100, CTX).get('t')!.segments).toHaveLength(11)
    expect(samplePage(p, 1300, CTX).get('t')!.segments).toHaveLength(3)
  })
})

describe('a split exit in the player', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.assign(HTMLElement.prototype, {
      animate: () => ({ cancel: vi.fn(), pause: vi.fn(), play: vi.fn() }),
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    delete (HTMLElement.prototype as { animate?: unknown }).animate
  })

  it("an entrance that ends during a split exit leaves the exit's words", () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="t"><p>One two three</p></div>'
    const timeline = buildTimeline(page([rise, exit({ delay: 300 })]), CTX)
    timeline.auto[1]!.delay = 300
    void artboardPlayer(root, timeline, livePieces).playAuto()
    const words = () => root.querySelectorAll('span[style*="inline-block"]').length
    vi.advanceTimersByTime(320)
    expect(words()).toBe(3)
    vi.advanceTimersByTime(400)
    expect(words()).toBe(3)
    vi.advanceTimersByTime(700)
    expect(words()).toBe(0)
  })

  it("mounts when it starts, not over the entrance's segments, and hides the text at its end", () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="t"><p>One two three</p></div>'
    const el = root.firstElementChild as HTMLElement
    const spans = () =>
      [...el.querySelectorAll('span[style*="inline-block"]')].map((s) => s.textContent)
    const timeline = buildTimeline(page([rise, exit({ delay: 700 })]), CTX)
    const start = timeline.auto[1]!.delay
    const player = artboardPlayer(root, timeline, livePieces)
    void player.playAuto()
    expect(spans()).toHaveLength(11)
    vi.advanceTimersByTime(start + 20)
    expect(spans()).toEqual(['One', 'two', 'three'])
    expect(el.classList.contains('artboard-anim-hidden')).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(spans()).toEqual([])
    expect(el.classList.contains('artboard-anim-hidden')).toBe(true)
    // shown at a moment of the exit, as a seek or a captured frame shows it
    player.seek(start - 50)
    expect(spans()).toEqual([])
    player.seek(start + 500)
    expect(spans()).toEqual(['One', 'two', 'three'])
  })
})
