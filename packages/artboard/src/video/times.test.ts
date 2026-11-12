// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Element times in the show's player, the sampler and the preview (docs/spec/video.md, 1).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../types'
import { createDocument, createPage, createShape } from '../utils/factory'
import { buildTimeline, pageContext } from '../animation/timeline'
import { sampleTimeline } from '../animation/sample'
import { artboardPlayer } from '../animation/player'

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
  it('a timed element is hidden outside its time by a step of the page camera group', () => {
    const shown = createShape({ id: 'a', time: { start: 1000, end: 3000 }, opacity: 0.5 })
    const late = createShape({ id: 'b', time: { start: 2000 } })
    const { timeline } = docOf('video', [shown, late])
    const steps = timeline.camera ?? []
    expect(steps.map((s) => [s.id, s.duration, s.kf?.map((f) => [f.o, f.opacity])])).toEqual([
      [
        'a',
        3000,
        [
          [0, 0],
          [1 / 3, 1],
          [1, 0],
        ],
      ],
      [
        'b',
        2000,
        [
          [0, 0],
          [1, 1],
        ],
      ],
    ])
    // it never holds up the page's sequence and stays at its last state
    expect(timeline.auto).toEqual([])
    expect(steps.every((s) => s.hold && s.under && s.kind === 'emphasis')).toBe(true)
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
    player.seek(2000)
    const time = made.filter((m) => m.keyframes.some((k) => k.easing === 'steps(1,end)'))
    expect(time.length).toBeGreaterThan(0)
    const last = time.at(-1)!
    expect(last.keyframes.map((k) => [k.offset, k.opacity])).toEqual([
      [0, '0'],
      [1 / 3, '1'],
      [1, '0'],
    ])
    // the clock 2000 ms in: the animation is placed there, filling both ways, never cut
    expect(last.options).toMatchObject({ duration: 3000, delay: -2000, fill: 'both' })
  })

  it('the other kinds ignore element times', () => {
    const el = createShape({ id: 'a', time: { start: 1000, end: 3000 } })
    const { timeline } = docOf('design', [el])
    expect(timeline.camera).toBeUndefined()
  })
})
