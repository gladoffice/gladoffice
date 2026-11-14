// SPDX-License-Identifier: Apache-2.0
// The keyframe lane's model (docs/spec/video.md, 3, Keyframe lane).
import { describe, expect, it } from 'vitest'
import { effectsOf } from '../animation/effects'
import { keyframesAt, parseKeyframes, type Keyframe } from '../animation/effects/keyframes'
import type { CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { createPage, createShape } from '../utils/factory'
import {
  addKeyframeAt,
  laneKeyframes,
  moveKeyframe,
  removeKeyframe,
  setKeyframe,
  stepValuesAt,
} from './keyframe-lane'
import { autoSteps, type StepRef } from './retime'

const fx = (over: Partial<ElementAnimation>): ElementAnimation => ({
  effect: 'fade',
  duration: 400,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

const custom = (list: Keyframe[], over: Partial<ElementAnimation> = {}): ElementAnimation =>
  fx({ effect: 'keyframes', duration: 1000, params: { kf: JSON.stringify(list) }, ...over })

const createGroup = (children: CanvasElement[], extra: Partial<GroupElement>): GroupElement => ({
  id: 'g',
  type: 'group',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
  opacity: 1,
  children,
  ...extra,
})

function scene(...els: CanvasElement[]): Page {
  const page = createPage()
  page.elements = els
  page.advanceAfter = 10_000
  return page
}

const find = (page: Page, id: string): CanvasElement => {
  const walk = (els: CanvasElement[]): CanvasElement | undefined => {
    for (const el of els) {
      if (el.id === id) return el
      const hit = el.type === 'group' ? walk(el.children) : undefined
      if (hit) return hit
    }
  }
  return walk(page.elements)!
}

/** the frame step `ref` shows at `t` (ms on the scene's clock), as the player samples it */
function frameAt(page: Page, ref: StepRef, t: number) {
  const s = autoSteps(page).find((x) => x.id === ref.id && x.index === ref.index)!
  const p = (t - s.start) / s.a.duration
  return keyframesAt(parseKeyframes(s.a.params!.kf), p)
}

/** every automatic step's start but the ones on `except` */
const otherStarts = (page: Page, except: string) =>
  autoSteps(page)
    .filter((s) => s.id !== except)
    .map((s) => [s.id, s.index, s.start])

const TIMES = Array.from({ length: 41 }, (_, i) => i * 250)

describe('keyframe lane', () => {
  it('a Custom motion step shows a diamond per keyframe at its time', () => {
    const box = createShape({
      id: 'box',
      animation: fx({ delay: 500 }),
      animations: [
        custom(
          [
            { offset: 0, x: 0 },
            { offset: 0.5, x: 100 },
            { offset: 1, x: 0 },
          ],
          {
            order: 1,
            delay: 1000,
          },
        ),
        custom([{ offset: 0, y: 10 }], { order: 2, at: 4000, duration: 2000 }),
      ],
    })
    const lane = laneKeyframes(scene(box), 'box')
    expect(lane.map((k) => [k.index, k.key, k.t])).toEqual([
      [1, 0, 1500],
      [1, 1, 2000],
      [1, 2, 2500],
      [2, 0, 4000],
    ])
    expect(lane[1]!.keyframe).toEqual({ offset: 0.5, x: 100 })
  })

  it("a group's row shows its children's keyframes and a timed element's steps count from its start", () => {
    const child = createShape({
      id: 'kid',
      time: { start: 2000 },
      animation: custom([{ offset: 0.25, x: 5 }], { delay: 100 }),
    })
    const group = createGroup([child], { id: 'g' })
    const lane = laneKeyframes(scene(group), 'g')
    expect(lane.map((k) => [k.id, k.t])).toEqual([['kid', 2350]])
    expect(laneKeyframes(scene(group), 'kid')).toHaveLength(1)
  })

  it('adding a keyframe at the playhead keeps the motion unchanged', () => {
    const list: Keyframe[] = [
      { offset: 0, x: 0, opacity: 0 },
      { offset: 0.4, x: 200, scale: 2 },
      { offset: 1, x: -100, opacity: 1 },
    ]
    const box = createShape({ id: 'box', animation: custom(list, { at: 1000, duration: 2000 }) })
    const page = scene(box)
    const ref = { id: 'box', index: 0 }
    const before = TIMES.map((t) => frameAt(page, ref, t))
    const added = addKeyframeAt(page, 'box', 2000)
    expect(added.ref).toEqual({ id: 'box', index: 0, key: 2 })
    expect(laneKeyframes(added.page, 'box').map((k) => k.t)).toEqual([1000, 1800, 2000, 3000])
    TIMES.forEach((t, i) => {
      const now = frameAt(added.page, ref, t)
      for (const [k, v] of Object.entries(before[i]!))
        expect(now[k as 'x'], `${k} at ${t}`).toBeCloseTo(v as number, 2)
    })
    // the page passed in is not changed
    expect(effectsOf(find(page, 'box'))[0]!.params!.kf).toBe(JSON.stringify(list))
  })

  it('adding a keyframe past a step grows the nearest one and keeps its motion', () => {
    const box = createShape({
      id: 'box',
      animation: custom(
        [
          { offset: 0, x: 0 },
          { offset: 0.5, x: 100 },
        ],
        { at: 1000 },
      ),
    })
    const other = createShape({ id: 'o', animation: fx({ order: 1, delay: 300 }) })
    const page = scene(box, other)
    const ref = { id: 'box', index: 0 }
    const before = TIMES.map((t) => frameAt(page, ref, t))
    // after its end (2000): it grows to 3000
    const later = addKeyframeAt(page, 'box', 3000)
    expect(laneKeyframes(later.page, 'box').map((k) => k.t)).toEqual([1000, 1500, 2000, 3000])
    expect(later.ref.key).toBe(3)
    // before its start: it grows back to 500, through its at
    const earlier = addKeyframeAt(page, 'box', 500)
    expect(laneKeyframes(earlier.page, 'box').map((k) => k.t)).toEqual([500, 1000, 1500])
    expect(earlier.ref.key).toBe(0)
    for (const next of [later.page, earlier.page]) {
      TIMES.forEach((t, i) =>
        expect(frameAt(next, ref, t).x, `x at ${t}`).toBeCloseTo(before[i]!.x!, 2),
      )
      expect(otherStarts(next, 'box')).toEqual(otherStarts(page, 'box'))
    }
  })

  it('adding a keyframe with no Custom motion step makes one at the playhead', () => {
    const box = createShape({
      id: 'box',
      time: { start: 0, end: 2500 },
      animation: fx({ delay: 200 }),
    })
    const chained = createShape({ id: 'c', animation: fx({ order: 1, delay: 700 }) })
    const page = scene(box, chained)
    const added = addKeyframeAt(page, 'box', 2000)
    const steps = effectsOf(find(added.page, 'box'))
    expect(steps).toHaveLength(2)
    expect(steps[1]).toMatchObject({
      effect: 'keyframes',
      trigger: 'auto',
      at: 2000,
      // to the element's end, shorter than 1000 ms
      duration: 500,
      params: { kf: JSON.stringify([{ offset: 0 }]) },
    })
    expect(added.ref).toEqual({ id: 'box', index: 1, key: 0 })
    expect(otherStarts(added.page, 'box')).toEqual(otherStarts(page, 'box'))
    // without an end: 1000 ms
    const free = addKeyframeAt(scene(createShape({ id: 'f' })), 'f', 300)
    expect(effectsOf(find(free.page, 'f'))[0]).toMatchObject({ at: 300, duration: 1000 })
  })

  it('a keyframe goes into the Custom motion step that covers the playhead among several', () => {
    const box = createShape({
      id: 'box',
      animation: custom(
        [
          { offset: 0, x: 0 },
          { offset: 1, x: 100 },
        ],
        { at: 0 },
      ),
      animations: [
        custom(
          [
            { offset: 0, y: 0 },
            { offset: 1, y: 50 },
          ],
          { at: 3000, order: 1 },
        ),
      ],
    })
    const added = addKeyframeAt(scene(box), 'box', 3500)
    expect(added.ref).toEqual({ id: 'box', index: 1, key: 1 })
    expect(laneKeyframes(added.page, 'box').filter((k) => k.index === 1)[1]!.keyframe).toEqual({
      offset: 0.5,
      y: 25,
    })
    // nearer the second step's start than the first's end: the second grows back
    const between = addKeyframeAt(scene(box), 'box', 2200)
    expect(between.ref).toEqual({ id: 'box', index: 1, key: 0 })
  })

  it("a keyframe dragged past its step's end grows the step and keeps the other keyframes' times", () => {
    const box = createShape({
      id: 'box',
      animation: fx({}),
      animations: [
        custom(
          [
            { offset: 0, x: 0 },
            { offset: 0.5, x: 50 },
            { offset: 1, x: 100 },
          ],
          {
            order: 1,
            delay: 1000,
          },
        ),
      ],
    })
    const after = createShape({ id: 'after', animation: fx({ order: 2, delay: 300 }) })
    const page = scene(box, after)
    const moved = moveKeyframe(page, { id: 'box', index: 1, key: 1 }, 2600)
    expect(
      laneKeyframes(moved.page, 'box')
        .filter((k) => k.index === 1)
        .map((k) => k.t),
    ).toEqual([1000, 2000, 2600])
    expect(moved.ref).toEqual({ id: 'box', index: 1, key: 2 })
    expect(otherStarts(moved.page, 'box')).toEqual(otherStarts(page, 'box'))
    // past its start: the step starts earlier, the chain after it stays
    const back = moveKeyframe(page, { id: 'box', index: 1, key: 2 }, 400)
    expect(
      laneKeyframes(back.page, 'box')
        .filter((k) => k.index === 1)
        .map((k) => k.t),
    ).toEqual([400, 1000, 1500])
    expect(back.ref.key).toBe(0)
    expect(otherStarts(back.page, 'box')).toEqual(otherStarts(page, 'box'))
    expect(autoSteps(back.page).find((s) => s.id === 'box' && s.index === 0)!.start).toBe(0)
    // inside the step: only its offset changes; never past the scene's ends
    const inside = moveKeyframe(page, { id: 'box', index: 1, key: 1 }, 1200)
    expect(
      laneKeyframes(inside.page, 'box')
        .filter((k) => k.index === 1)
        .map((k) => k.t),
    ).toEqual([1000, 1200, 2000])
    const far = moveKeyframe(page, { id: 'box', index: 1, key: 2 }, 99_000)
    expect(laneKeyframes(far.page, 'box').at(-1)!.t).toBe(10_000)
  })

  it("a timed element's step grows back no further than the element's start", () => {
    const box = createShape({
      id: 'box',
      time: { start: 2000, end: 6000 },
      animation: custom(
        [
          { offset: 0, x: 0 },
          { offset: 1, x: 100 },
        ],
        { delay: 100 },
      ),
    })
    const other = createShape({ id: 'o', animation: fx({ order: 1, delay: 400 }) })
    const page = scene(box, other)
    const added = addKeyframeAt(page, 'box', 1000)
    expect(laneKeyframes(added.page, 'box').map((k) => k.t)).toEqual([2000, 2100, 3100])
    expect(otherStarts(added.page, 'box')).toEqual(otherStarts(page, 'box'))
    const moved = moveKeyframe(page, { id: 'box', index: 0, key: 1 }, 500)
    expect(laneKeyframes(moved.page, 'box').map((k) => k.t)).toEqual([2000, 2100])
    expect(otherStarts(moved.page, 'box')).toEqual(otherStarts(page, 'box'))
  })

  it('two keyframes may share a time', () => {
    const box = createShape({
      id: 'box',
      animation: custom([
        { offset: 0, x: 0 },
        { offset: 0.5, x: 50 },
        { offset: 1, x: 100 },
      ]),
    })
    const moved = moveKeyframe(scene(box), { id: 'box', index: 0, key: 2 }, 500)
    expect(laneKeyframes(moved.page, 'box').map((k) => [k.t, k.keyframe.x])).toEqual([
      [0, 0],
      [500, 50],
      [500, 100],
    ])
    expect(moved.ref.key).toBe(2)
  })

  it("editing a keyframe's values and easing changes the frame at that time", () => {
    const box = createShape({
      id: 'box',
      animation: custom(
        [
          { offset: 0, x: 0, y: 5 },
          { offset: 1, x: 100 },
        ],
        { at: 1000 },
      ),
    })
    const page = scene(box)
    const ref = { id: 'box', index: 0 }
    const edited = setKeyframe(page, { ...ref, key: 1 }, { x: 300, rotate: 45 })
    expect(frameAt(edited, ref, 2000)).toMatchObject({ x: 300, rotate: 45 })
    // an empty field leaves the property out
    const cleared = setKeyframe(page, { ...ref, key: 0 }, { y: null, ease: 'reveal' })
    expect(laneKeyframes(cleared, 'box')[0]!.keyframe).toEqual({ offset: 0, x: 0, ease: 'reveal' })
    expect(frameAt(cleared, ref, 1500).x).not.toBeCloseTo(50, 0)
    expect(setKeyframe(cleared, { ...ref, key: 0 }, { ease: null })).toBeDefined()
    expect(
      laneKeyframes(setKeyframe(cleared, { ...ref, key: 0 }, { ease: null }), 'box')[0]!.keyframe,
    ).toEqual({
      offset: 0,
      x: 0,
    })
    // the placeholders: every property at that time
    expect(stepValuesAt(page, ref, 1500)).toEqual({
      x: 50,
      y: 2.5,
      scale: 1,
      rotate: 0,
      opacity: 1,
      blur: 0,
      skewX: 0,
      skewY: 0,
      inset: [0, 0, 0, 0],
    })
  })

  it('deleting the last keyframe removes the step', () => {
    const box = createShape({
      id: 'box',
      animation: custom(
        [
          { offset: 0, x: 0 },
          { offset: 1, x: 10 },
        ],
        { delay: 1000 },
      ),
      animations: [fx({ order: 1, delay: 0, effect: 'pulse' })],
    })
    const after = createShape({ id: 'after', animation: fx({ order: 2, delay: 300 }) })
    const page = scene(box, after)
    const one = removeKeyframe(page, { id: 'box', index: 0, key: 0 })
    expect(laneKeyframes(one, 'box').map((k) => k.keyframe)).toEqual([{ offset: 1, x: 10 }])
    const none = removeKeyframe(one, { id: 'box', index: 0, key: 0 })
    expect(effectsOf(find(none, 'box')).map((a) => a.effect)).toEqual(['pulse'])
    // the steps chained after it keep their starts
    expect(autoSteps(none).map((s) => [s.id, s.start])).toEqual([
      ['box', 1000],
      ['after', 1300],
    ])
  })
})
