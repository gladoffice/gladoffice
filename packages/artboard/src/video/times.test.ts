// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Element times in the show's player, the sampler and the preview (docs/spec/video.md, 1).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../types'
import { createDocument, createPage, createShape } from '../utils/factory'
import { buildTimeline, pageContext } from '../animation/timeline'
import { sampleTimeline } from '../animation/sample'
import { artboardPlayer } from '../animation/player'
import { planVideo } from '../export/video/plan'
import { sampleAt } from '../export/video/scene'
import { splitLayers } from '../export/video/split'

const fx = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 300,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

const docOf = (kind: ArtboardDocument['kind'], elements: CanvasElement[]) => {
  const page: Page = { ...createPage(), elements, advanceAfter: 5000 }
  const doc: ArtboardDocument = {
    ...createDocument({ width: 1920, height: 1080 }),
    kind,
    pages: [page],
  }
  return { doc, page, timeline: buildTimeline(page, pageContext(doc, page)) }
}

/** Web Animations as jsdom lacks them: what each animation was made with */
type Made = { el: Element; keyframes: Keyframe[]; options: KeyframeAnimationOptions }
let made: Made[] = []
beforeEach(() => {
  made = []
  Object.assign(HTMLElement.prototype, {
    animate(this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      made.push({ el: this, keyframes, options })
      return { cancel: vi.fn(), pause: vi.fn(), play: vi.fn(), currentTime: 0 }
    },
  })
})
afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate
  vi.useRealTimers()
})

describe('element times in the player', () => {
  it('a timed element is hidden outside its time by steps of the page camera group', () => {
    const shown = createShape({ id: 'a', time: { start: 1000, end: 3000 }, opacity: 0.5 })
    const late = createShape({ id: 'b', time: { start: 2000 } })
    const { timeline } = docOf('video', [shown, late])
    const steps = timeline.camera ?? []
    // before each start a step that takes the opacity away and ends there; from an end one
    // that takes it away and holds; placed on the page's clock by their chained delays
    expect(
      steps.map((s) => [s.id, s.delay, s.duration, !!s.hold, s.kf?.map((f) => f.opacity)]),
    ).toEqual([
      ['a', 0, 1000, false, [-1, -1]],
      ['b', 0, 2000, false, [-1, -1]],
      ['a', 2999, 1, true, [0, -1]],
    ])
    // they add to the opacity, never hold up the page's sequence and cover every effect
    expect(timeline.auto).toEqual([])
    expect(steps.every((s) => s.add && s.win && s.kind === 'emphasis')).toBe(true)
    expect(steps[0]!.base).toBe(0.5)
  })

  it('the sampler and the player agree on what a timed element shows', () => {
    const el = createShape({ id: 'a', time: { start: 1000, end: 3000 }, animation: fx() })
    const { timeline } = docOf('video', [el])
    const at = (t: number) => sampleTimeline(timeline, t).get('a')!
    expect(at(500).visible).toBe(false)
    expect(at(1100).visible).toBe(true)
    expect([at(2000).visible, at(2000).opacity ?? 1]).toEqual([true, 1])
    expect(at(3000).visible).toBe(false)

    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="a"></div>'
    const player = artboardPlayer(root, timeline)
    player.reset()
    void player.playAuto()
    expect([shownAt(timeline, 'a', 500), shownAt(timeline, 'a', 3000)]).toEqual([0, 0])
    expect(shownAt(timeline, 'a', 2000)).toBe(1)
  })

  /**
   * What the player shows of `id` at clock `t` (Web Animations as the browser composites
   * them): the animations made by a seek to `t`, in the order they were made, each at its
   * own place (delay −local) with its fill; the last that replaces opacity wins and an added
   * one adds to it, clamped to 0–1. Hidden while it waits for an entrance (the HIDDEN class).
   */
  function shownAt(timeline: ReturnType<typeof docOf>['timeline'], id: string, t: number) {
    const root = document.createElement('div')
    root.innerHTML = `<div data-el-id="${id}"></div>`
    const el = root.firstElementChild as HTMLElement
    const player = artboardPlayer(root, timeline)
    player.reset()
    void player.playAuto()
    made = []
    player.seek(t)
    if (el.classList.contains('artboard-anim-hidden')) return 0
    let opacity = 1
    for (const m of made.filter((m) => m.el === el)) {
      const {
        duration = 0,
        delay = 0,
        fill = 'none',
        composite,
      } = m.options as {
        duration?: number
        delay?: number
        fill?: string
        composite?: string
      }
      const at = -Number(delay)
      const d = Number(duration)
      const frames = m.keyframes.map((k, i, all) => ({
        o: k.offset ?? (all.length > 1 ? i / (all.length - 1) : 0),
        v: k.opacity,
        e: k.easing,
      }))
      let value: unknown
      if (at < 0) value = fill === 'both' || fill === 'backwards' ? frames[0]!.v : undefined
      else if (at >= d)
        value = fill === 'both' || fill === 'forwards' ? frames.at(-1)!.v : undefined
      else {
        const p = d > 0 ? at / d : 1
        let i = 0
        frames.forEach((f, k) => {
          if (f.o <= p) i = k
        })
        const a = frames[i]!
        const b = frames[i + 1]
        if (!b || a.e === 'steps(1,end)' || a.v === undefined || b.v === undefined) value = a.v
        else
          value =
            Number(a.v) + ((Number(b.v) - Number(a.v)) * (p - a.o)) / Math.max(1e-9, b.o - a.o)
      }
      if (value !== undefined)
        opacity = composite === 'add' ? opacity + Number(value) : Number(value)
    }
    return Math.min(1, Math.max(0, opacity))
  }

  it('an element with a time start and no entrance is hidden before its start', () => {
    const path = fx({ effect: 'path', path: 'M0 0 L200 0', duration: 800 })
    const cases: [string, ElementAnimation[]][] = [
      ['path and fade out', [path, fx({ effect: 'fade-out', order: 1, duration: 400 })]],
      ['emphasis only', [fx({ effect: 'pulse', duration: 600 })]],
      ['no effects', []],
    ]
    for (const [name, animations] of cases) {
      const el = createShape({ id: 'a', time: { start: 2000 }, animations })
      const { timeline } = docOf('video', [el])
      expect(shownAt(timeline, 'a', 0), `${name} at 0`).toBe(0)
      expect(shownAt(timeline, 'a', 1000), `${name} at 1000`).toBe(0)
      expect(shownAt(timeline, 'a', 1999), `${name} at 1999`).toBe(0)
      expect(shownAt(timeline, 'a', 2000), `${name} at its start`).toBeGreaterThan(0)
      // the sampler agrees
      expect(sampleTimeline(timeline, 1000).get('a')?.visible, name).toBe(false)
    }
  })

  it('the video export draws an element with a time start and no entrance only from its start', () => {
    const el = createShape({
      id: 'a',
      time: { start: 2000 },
      animations: [
        fx({ effect: 'path', path: 'M0 0 L200 0', duration: 800 }),
        fx({ effect: 'fade-out', order: 1, duration: 400 }),
      ],
    })
    const { doc, page } = docOf('video', [el])
    const plan = planVideo(doc, { pages: [0], perPage: 5000 })
    const p = plan.pages[0]!
    const { meta } = splitLayers(page, 1920, 1080, p.timeline, p.clicks, true)
    const layer = meta.layers.findIndex((l) => l.chain.at(-1) === 'a')
    const drawn = (t: number) =>
      sampleAt(plan, 0, { meta, texts: new Map() }, t).ops.some((o) => o.layer === layer)
    expect([drawn(0), drawn(1000), drawn(1999)]).toEqual([false, false, false])
    expect(drawn(2000)).toBe(true)
  })

  it('an element with a time start and a loop is hidden before its start', () => {
    const loop = fx({ effect: 'lamp-flicker', trigger: 'loop', duration: 1200 })
    const cases: [string, ElementAnimation[]][] = [
      ['loop alone', [loop]],
      ['loop and entrance', [fx({ effect: 'fade', duration: 400 }), { ...loop, order: 1 }]],
    ]
    for (const [name, animations] of cases) {
      const el = createShape({ id: 'a', time: { start: 2000 }, animations })
      const { timeline } = docOf('video', [el])
      expect(timeline.loops?.length, name).toBeGreaterThan(0)
      for (const t of [0, 500, 1000, 1500, 1999])
        expect(shownAt(timeline, 'a', t), `${name} at ${t}`).toBe(0)
      // inside its time the loop plays: it shows at some moment
      const inside = [2500, 2700, 2900, 3100, 3300].map((t) => shownAt(timeline, 'a', t))
      expect(Math.max(...inside), name).toBeGreaterThan(0)
      expect(sampleTimeline(timeline, 1000).get('a')?.visible, name).toBe(false)
    }
  })

  it('an element is hidden from its time end whatever its effects', () => {
    const el = createShape({
      id: 'a',
      time: { start: 1000, end: 3000 },
      animations: [fx({ effect: 'pulse', duration: 600, trigger: 'loop' })],
    })
    const { timeline } = docOf('video', [el])
    expect(shownAt(timeline, 'a', 500)).toBe(0)
    expect(shownAt(timeline, 'a', 2000)).toBeGreaterThan(0)
    expect(shownAt(timeline, 'a', 3500)).toBe(0)
  })

  it('the other kinds ignore element times', () => {
    const el = createShape({ id: 'a', time: { start: 1000, end: 3000 } })
    const { timeline } = docOf('design', [el])
    expect(timeline.camera).toBeUndefined()
  })
})
