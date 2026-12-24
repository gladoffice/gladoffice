// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Effects started by a click on an object (docs/spec/editors/design-slide-tools.md).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ElementAnimation, Page } from '../types'
import { createPage, createShape } from '../utils/factory'
import { artboardPlayer } from './player'
import { buildTimeline, listedSteps, moveStep } from './timeline'
import { DEFAULT_CONTEXT } from './timeline-types'

const fx = (order: number, over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 0,
  delay: 0,
  trigger: 'click',
  order,
  ...over,
})
/** a question whose click shows the answer, then hides it; a note on the slide's own click */
const quiz = (): Page => ({
  ...createPage(),
  elements: [
    createShape({ id: 'question' }),
    createShape({
      id: 'answer',
      animation: fx(1, { clickOn: 'question' }),
      animations: [fx(3, { effect: 'disappear', clickOn: 'question' })],
    }),
    createShape({ id: 'note', animation: fx(2) }),
  ],
})
const shown = { ...DEFAULT_CONTEXT, triggers: true }
const ids = (groups: { id: string; effect: string }[][] = []) =>
  groups.map((g) => g.map((s) => `${s.id} ${s.effect}`))

afterEach(() => vi.useRealTimers())

describe('effects started by a click on an object', () => {
  it("a click on its element plays the effect, and the slide's clicks do not wait for it", () => {
    vi.useFakeTimers()
    const timeline = buildTimeline(quiz(), shown)
    expect(ids(timeline.clicks)).toEqual([['note fade']])
    expect(timeline.triggers).toHaveLength(1)
    const [question] = timeline.triggers!
    expect([question!.on, ids(question!.clicks)]).toEqual([
      'question',
      [['answer fade'], ['answer disappear']],
    ])
    const root = document.createElement('div')
    root.innerHTML =
      '<i data-el-id="question"></i><i data-el-id="answer"></i><i data-el-id="note"></i>'
    const hidden = (id: string) =>
      root.querySelector(`[data-el-id="${id}"]`)!.classList.contains('artboard-anim-hidden')
    const player = artboardPlayer(root, timeline)
    player.reset()
    expect(['question', 'answer', 'note'].map(hidden)).toEqual([false, true, true])
    player.run(question!.clicks[0]!)
    vi.runAllTimers()
    expect(['answer', 'note'].map(hidden)).toEqual([false, true])
    expect(player.next()).toBe(true)
    vi.runAllTimers()
    expect(player.next()).toBe(false)
    player.run(question!.clicks[1]!)
    vi.runAllTimers()
    expect(['answer', 'note'].map(hidden)).toEqual([true, false])
    // coming back shows the slide's own clicks played, not these
    player.finish()
    expect(['answer', 'note'].map(hidden)).toEqual([true, false])
  })

  it('a click while the answer still fades out shows it again for good', () => {
    vi.useFakeTimers()
    const page = quiz()
    const answer = page.elements[1]!
    answer.animation!.duration = 200
    answer.animations = [fx(3, { effect: 'fade-out', duration: 500, clickOn: 'question' })]
    const timeline = buildTimeline(page, shown)
    const root = document.createElement('div')
    root.innerHTML = '<i data-el-id="answer"></i>'
    const el = root.firstElementChild!
    const cancelled: string[] = []
    // the frames of an exit end invisible
    Object.assign(el, {
      animate: (frames: Keyframe[]) => ({
        cancel: () => cancelled.push(String(frames.at(-1)!.opacity)),
        pause: () => undefined,
      }),
    })
    const [show, hide] = timeline.triggers![0]!.clicks
    const player = artboardPlayer(root, timeline)
    player.reset()
    player.run(show!)
    vi.advanceTimersByTime(1000)
    player.run(hide!)
    vi.advanceTimersByTime(100)
    cancelled.length = 0
    player.run(show!)
    // the exit stops at once: it would outlast the entrance and fade the answer again
    expect(cancelled).toEqual(['0'])
    vi.runAllTimers()
    expect(el.classList.contains('artboard-anim-hidden')).toBe(false)
  })

  it("each object's motion path starts where the shape stands", () => {
    vi.useFakeTimers()
    const path = (order: number, x: number, over: Partial<ElementAnimation> = {}) =>
      fx(order, { effect: 'path', path: `M0 0 L${x} 0`, ...over })
    const page = {
      ...createPage(),
      elements: [
        createShape({ id: 'left' }),
        createShape({ id: 'right' }),
        createShape({
          id: 'shape',
          animation: path(1, -200, { clickOn: 'left' }),
          animations: [path(2, 50), path(3, 200, { clickOn: 'right' }), path(4, 30)],
        }),
      ],
    }
    const timeline = buildTimeline(page, shown)
    const root = document.createElement('div')
    root.innerHTML = '<i data-el-id="shape"></i>'
    const moves: (string | undefined)[][] = []
    Object.assign(root.firstElementChild!, {
      animate: (frames: Keyframe[]) => {
        moves.push([frames[0], frames.at(-1)].map((f) => f!.translate as string))
        return { cancel: () => undefined, pause: () => undefined }
      },
    })
    const player = artboardPlayer(root, timeline)
    const click = (on: string) =>
      player.run(timeline.triggers!.find((t) => t.on === on)!.clicks[0]!)
    player.reset()
    click('right')
    click('left')
    click('left')
    // the slide's own click goes on from there too
    player.next()
    player.next()
    expect(moves).toEqual([
      ['0px 0px', '200px 0px'],
      ['200px 0px', '0px 0px'],
      ['0px 0px', '-200px 0px'],
      ['-200px 0px', '-150px 0px'],
      ['-150px 0px', '-120px 0px'],
    ])
    // back on the slide: its own clicks played, and the paths start from there
    moves.length = 0
    player.finish()
    click('right')
    expect(moves).toEqual([['80px 0px', '280px 0px']])
    moves.length = 0
    player.reset()
    click('right')
    expect(moves).toEqual([['0px 0px', '200px 0px']])
  })

  it('effects started by a click on an element stay out of every other timeline', () => {
    const timeline = buildTimeline(quiz())
    expect(timeline.triggers).toBeUndefined()
    expect(ids([timeline.auto, ...timeline.clicks])).toEqual([[], ['note fade']])
    // one whose element is gone or hidden is a click step again
    const page = quiz()
    page.elements[0]!.hidden = true
    expect(ids(buildTimeline(page, shown).clicks)).toEqual([
      ['answer fade'],
      ['note fade'],
      ['answer disappear'],
    ])
    expect(ids(buildTimeline(page).clicks)).toHaveLength(3)
  })

  it('they are listed after the clicks of the slide and move among their own', () => {
    const page = quiz()
    const list = () => listedSteps(page).map((s) => `${s.id} ${s.effect} ${s.on ?? ''}`)
    const was = ['note fade ', 'answer fade question', 'answer disappear question']
    expect(list()).toEqual(was)
    moveStep(page, 1, -1)
    moveStep(page, 0, 1)
    expect(list()).toEqual(was)
    moveStep(page, 2, -1)
    expect(list()).toEqual([was[0], was[2], was[1]])
  })
})
