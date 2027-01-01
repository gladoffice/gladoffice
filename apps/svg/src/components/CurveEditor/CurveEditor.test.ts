// SPDX-License-Identifier: Apache-2.0
// The timeline's curve editor (docs/spec/svg-editor.md, Curve editor).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeProject, rect } from '../../bones/testing'
import type { AnimTrack, Easing, Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import CurveEditor from './CurveEditor.svelte'
import {
  curvePath,
  curveScale,
  easingWithHandle,
  framedWindow,
  fromX,
  keyTime,
  niceTicks,
  nudgedEasing,
} from './curve-graph'

beforeEach(() => {
  for (const name of ['setPointerCapture', 'releasePointerCapture'] as const)
    Object.defineProperty(Element.prototype, name, { configurable: true, value: () => undefined })
  Object.defineProperty(Element.prototype, 'hasPointerCapture', {
    configurable: true,
    value: () => true,
  })
  // jsdom measures nothing: the graph keeps its unmeasured size
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

afterEach(() => {
  document.body.replaceChildren()
})

const linear: Easing = { kind: 'linear' }

function track(id: string, property: AnimTrack['property'], values: number[], easing = linear) {
  return {
    id,
    nodeId: 'a',
    property,
    keyframes: values.map((value, index) => ({
      id: `${id}${index}`,
      time: index * 1000,
      value,
      easing,
    })),
  } satisfies AnimTrack
}

/** Layer `a` fades in and moves right over the first second of two; 10 fps. */
function project(): Project {
  return {
    ...makeProject({ bones: [], nodes: [rect('a', {}), rect('b', {})] }),
    duration: 2000,
    fps: 10,
    tracks: [track('fade', 'opacity', [0, 1]), track('move', 'x', [10, 110])],
  }
}

// the graph draws at 640 × 160 before it is measured (jsdom measures nothing), 12 px in
const X = (time: number) => 12 + (time / 2000) * 616
const Y = (value: number, min: number, max: number) => 12 + ((max - value) / (max - min)) * 136

function setup(select: string[] = ['a']) {
  const editor = new Editor()
  editor.document.replaceProject(project(), true)
  enterMode(editor, 'animate')
  editor.selection.select(select)
  const view = render(CurveEditor, { context: editorContext(editor) })
  flushSync()
  const graph = view.container.querySelector<SVGSVGElement>('.curve-editor-graph')
  const key = (id: string) =>
    view.container.querySelector<SVGElement>(`.curve-editor-key[data-key="${id}"]`)!
  const handle = (id: string, which: 'p1' | 'p2') =>
    view.container.querySelector<SVGElement>(
      `.curve-editor-handle[data-key="${id}"][data-handle="${which}"]`,
    )!
  const keyframe = (trackId: string, index: number) =>
    editor.document.project.tracks.find((candidate) => candidate.id === trackId)!.keyframes[index]!
  const drag = (target: Element, x: number, y: number) => {
    // looked up here: with nothing selected at first the graph comes later
    const surface = target.closest('svg')!
    fireEvent.pointerDown(target, { pointerId: 1, button: 0, clientX: 0, clientY: 0 })
    fireEvent.pointerMove(surface, { pointerId: 1, clientX: x / 2, clientY: y / 2 })
    fireEvent.pointerMove(surface, { pointerId: 1, clientX: x, clientY: y })
    fireEvent.pointerUp(surface, { pointerId: 1, clientX: x, clientY: y })
    flushSync()
  }
  return { editor, view, graph, key, handle, keyframe, drag }
}

describe('curve editor', () => {
  it("shows the selected layer's number tracks overlaid, with keys and easing handles", () => {
    const { view, graph, key, handle } = setup()
    expect(graph?.getAttribute('aria-label')).toBe('Value curves')
    expect(view.container.querySelectorAll('.curve-editor-path')).toHaveLength(2)
    expect(
      [...view.container.querySelectorAll('.curve-editor-legend li')].map((li) => li.textContent),
    ).toEqual(['a Opacity', 'a Position X'])
    expect(key('fade1').getAttribute('aria-label')).toBe('a Opacity key at 1000 ms')
    // without a range a screen reader makes a percentage of the number
    expect(key('move1').getAttribute('aria-valuetext')).toBe('110')
    // one segment per track: its two handles, none after the last key
    expect(view.container.querySelectorAll('.curve-editor-handle')).toHaveLength(4)
    expect(handle('fade0', 'p1')).not.toBeNull()
    expect(handle('fade1', 'p1')).toBeNull()
  })

  it('with nothing selected it says how to show curves', () => {
    const { view } = setup([])
    expect(view.container.textContent).toContain(
      'Select a layer or a bone with number keyframes to see its curves.',
    )
  })

  it('dragging a handle shapes the easing as a Bézier, in one undo step', () => {
    const { editor, handle, keyframe, drag } = setup()
    drag(handle('fade0', 'p1'), X(500), Y(0, 0, 1))
    expect(keyframe('fade', 0).easing).toEqual({
      kind: 'bezier',
      p1: { x: 0.5, y: 0 },
      p2: { x: 0.75, y: 0.75 },
    })
    expect(keyframe('fade', 0).value).toBe(0)
    editor.document.undo()
    expect(keyframe('fade', 0).easing).toEqual(linear)
  })

  it("dragging a key changes its value at its time, in the property's range", () => {
    const { editor, key, keyframe, drag } = setup()
    drag(key('move1'), X(1000), Y(60, 10, 110))
    expect(keyframe('move', 1)).toMatchObject({ time: 1000, value: 60 })
    editor.document.undo()
    expect(keyframe('move', 1).value).toBe(110)
    // opacity stays between 0 and 1
    drag(key('fade1'), X(1000), Y(3, 0, 1))
    expect(keyframe('fade', 1).value).toBe(1)
    drag(key('fade1'), X(1000), Y(-3, 0, 1))
    expect(keyframe('fade', 1).value).toBe(0)
  })

  it('arrows nudge a key by a hundredth of its range or a frame, and a handle by 0.01', () => {
    const { editor, key, handle, keyframe } = setup()
    fireEvent.keyDown(key('move1'), { key: 'ArrowUp' })
    expect(keyframe('move', 1).value).toBe(111)
    fireEvent.keyDown(key('move1'), { key: 'ArrowDown', shiftKey: true })
    // a tenth of the range as it is now, 10 to 111
    expect(keyframe('move', 1).value).toBe(100.9)
    // a frame at 10 fps is 100 ms
    fireEvent.keyDown(key('move1'), { key: 'ArrowRight' })
    expect(keyframe('move', 1).time).toBe(1100)
    // never onto another key, nor before 0
    fireEvent.keyDown(key('move0'), { key: 'ArrowLeft' })
    expect(keyframe('move', 0).time).toBe(0)
    fireEvent.keyDown(handle('move0', 'p2'), { key: 'ArrowUp' })
    expect(keyframe('move', 0).easing).toEqual({
      kind: 'bezier',
      p1: { x: 0.25, y: 0.25 },
      p2: { x: 0.75, y: 0.76 },
    })
    editor.document.undo()
    expect(keyframe('move', 0).easing).toEqual(linear)
  })

  it('dragging a key moves it in time on frames too, never onto another key', () => {
    const { editor, key, keyframe, drag } = setup()
    drag(key('move1'), X(1530), Y(110, 10, 110))
    expect(keyframe('move', 1)).toMatchObject({ time: 1500, value: 110 })
    // onto the first key: it stays at the last free frame it passed
    drag(key('move1'), X(0), Y(110, 10, 110))
    expect(keyframe('move', 0)).toMatchObject({ id: 'move0', time: 0 })
    expect(keyframe('move', 1).time).toBeGreaterThan(0)
    editor.document.undo()
    editor.document.undo()
    expect(keyframe('move', 1)).toMatchObject({ time: 1000, value: 110 })
  })

  it("the axis shows the dragged or chosen track's values with round ticks", () => {
    const { view, key, drag } = setup()
    const ticks = () =>
      [...view.container.querySelectorAll('.curve-editor-tick')].map((tick) => tick.textContent)
    expect(view.container.querySelector('.curve-editor-axis')?.getAttribute('aria-label')).toBe(
      'Value axis of a Opacity',
    )
    expect(ticks()).toEqual(['0', '0.2', '0.4', '0.6', '0.8', '1'])
    drag(key('move1'), X(1000), Y(110, 10, 110))
    expect(ticks()).toEqual(['20', '40', '60', '80', '100'])
    const legend = [
      ...view.container.querySelectorAll<HTMLButtonElement>('.curve-editor-legend button'),
    ]
    fireEvent.click(legend[0]!)
    flushSync()
    expect(legend[0]!.getAttribute('aria-pressed')).toBe('true')
    expect(ticks()).toEqual(['0', '0.2', '0.4', '0.6', '0.8', '1'])
  })

  it('F frames the selected keys, and F again shows the whole animation', () => {
    const { editor, graph, key } = setup()
    const at = () => Number(key('move1').getAttribute('x')) + 5
    expect(at()).toBeCloseTo(X(1000))
    editor.timeline.selectKeyframes(['move0', 'move1'])
    fireEvent.keyDown(graph!, { key: 'f' })
    flushSync()
    // 0 to 1000 padded by 2.5 frames each side: the key sits at 1250 / 1500 of the width
    expect(at()).toBeCloseTo(12 + (1250 / 1500) * 616)
    fireEvent.keyDown(graph!, { key: 'f' })
    flushSync()
    expect(at()).toBeCloseTo(X(1000))
  })

  it('clicking a key keeps the curves shown from the key selection', () => {
    const { editor, view, key, drag } = setup([])
    editor.timeline.selectKeyframes(['fade0', 'move0'])
    flushSync()
    expect(view.container.querySelectorAll('.curve-editor-path')).toHaveLength(2)
    drag(key('move1'), X(1000), Y(110, 10, 110))
    expect(view.container.querySelectorAll('.curve-editor-path')).toHaveLength(2)
  })

  it('a hold, bounce or elastic segment has no handles', () => {
    const editor = new Editor()
    editor.document.replaceProject(
      {
        ...project(),
        tracks: [
          track('hold', 'x', [0, 1], { kind: 'hold' }),
          track('bounce', 'y', [0, 1], { kind: 'preset', name: 'easeOutBounce' }),
        ],
      },
      true,
    )
    editor.selection.select(['a'])
    const view = render(CurveEditor, { context: editorContext(editor) })
    flushSync()
    expect(view.container.querySelectorAll('.curve-editor-key')).toHaveLength(4)
    expect(view.container.querySelectorAll('.curve-editor-handle')).toHaveLength(0)
  })
})

const WHOLE = { start: 0, end: 2000 }

describe('curve geometry', () => {
  it("a scale holds the easing's overshoot, and a flat track is never zero high", () => {
    const back = track('t', 'x', [0, 100], { kind: 'preset', name: 'easeOutBack' })
    const scale = curveScale(back, WHOLE, 640, 160)
    expect(scale.min).toBe(0)
    expect(scale.max).toBeCloseTo(127.5)
    expect(curveScale(track('t', 'x', [5, 5]), WHOLE, 640, 160)).toMatchObject({ min: 4, max: 6 })
    // nor where a number 1 apart is the same number, which would leave the ticks no end
    const huge = curveScale(track('t', 'x', [1e17, 1e17]), WHOLE, 640, 160)
    expect(niceTicks(huge.min, huge.max).length).toBeLessThan(12)
  })

  it('a hold segment draws a step', () => {
    const hold = track('t', 'x', [0, 10], { kind: 'hold' })
    const scale = curveScale(hold, WHOLE, 640, 160)
    expect(curvePath(hold, scale)).toBe(
      'M 12.00 148.00 L 12.00 148.00 L 320.00 148.00 L 320.00 12.00 L 628.00 12.00',
    )
  })

  it('a handle keeps its x inside the segment and its y in the easing range', () => {
    const [from, to] = track('t', 'x', [0, 10]).keyframes
    expect(easingWithHandle(from!, to!, 'p2', { time: 5000, value: 100 })).toEqual({
      kind: 'bezier',
      p1: { x: 0.25, y: 0.25 },
      p2: { x: 1, y: 2 },
    })
    expect(nudgedEasing({ kind: 'linear' }, 'p1', -1, -5)).toEqual({
      kind: 'bezier',
      p1: { x: 0, y: -1 },
      p2: { x: 0.75, y: 0.75 },
    })
  })

  it('axis ticks are round values inside the range', () => {
    expect(niceTicks(10, 110)).toEqual([20, 40, 60, 80, 100])
    expect(niceTicks(0, 1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(niceTicks(-0.6, 1.27)).toEqual([-0.5, 0, 0.5, 1])
  })

  it('a key lands on a frame inside the animation, never on another key', () => {
    const moving = track('t', 'x', [0, 10, 20])
    const [first, second] = moving.keyframes
    expect(keyTime(moving, second!, 1234, 100, 3000)).toBe(1200)
    expect(keyTime(moving, second!, 5000, 100, 3000)).toBe(3000)
    expect(keyTime(moving, second!, 2020, 100, 3000)).toBeNull()
    expect(keyTime(moving, first!, -400, 100, 3000)).toBe(0)
    // a neighbour off the frame grid, less than a frame away, also blocks it
    const off = track('t', 'x', [0, 10])
    off.keyframes[1]!.time = 1040
    expect(keyTime(off, off.keyframes[0]!, 1000, 100, 3000)).toBeNull()
    // a graph squeezed to its padding still maps points
    expect(Number.isFinite(fromX(curveScale(off, WHOLE, 24, 24), 30))).toBe(true)
  })

  it('framing pads the keys, and a window fits the values of the keys it shows', () => {
    expect(framedWindow([1000, 2000], 100, 3000)).toEqual({ start: 750, end: 2250 })
    expect(framedWindow([0, 10_000], 100, 10_000)).toEqual({ start: -1000, end: 11_000 })
    expect(framedWindow([1000], 100, 3000)).toEqual({ start: 750, end: 1250 })
    expect(framedWindow([], 100, 3000)).toEqual({ start: 0, end: 3000 })
    // keys 0, 1000, 2000, 3000 at 0, 100, 5, 6: a window on the last second fits 5 to 6 and
    // the segment into it
    const far = { ...track('t', 'x', [0, 100, 5, 6]) }
    expect(curveScale(far, { start: 2100, end: 2900 }, 640, 160)).toMatchObject({ min: 5, max: 6 })
    expect(curveScale(far, { start: 1900, end: 3000 }, 640, 160)).toMatchObject({
      min: 5,
      max: 100,
    })
  })
})
