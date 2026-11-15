// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The element rows of the timeline (docs/spec/video.md, 3).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { effectsOf } from '../../animation/effects'
import { keyframesAt, parseKeyframes, type Keyframe } from '../../animation/effects/keyframes'
import { editor } from '../../store/editorStore.svelte'
import type { ElementAnimation } from '../../types'
import { createDocument, createShape } from '../../utils/factory'
import { laneKeyframes } from '../../video/keyframe-lane'
import { sceneRows } from '../../video/rows'
import ElementRows from './ElementRows.svelte'
import { timeline } from './state.svelte'

afterEach(() => document.body.replaceChildren())

it("a loop's segment sits in the bar and drags the bar", async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.elements = [
    createShape({
      id: 'box',
      time: { start: 1000, end: 3000 },
      animations: [{ effect: 'pulse', duration: 800, delay: 0, trigger: 'loop', order: 0 }],
    }),
  ]
  editor.loadDoc(doc)
  timeline.snap = false
  timeline.setZoom(100)
  const rows = () => sceneRows(editor.page, 5000)
  const view = render(ElementRows, {
    rows: rows(),
    offset: 0,
    scene: 5000,
    px: (ms: number) => ms / 10,
    label: 168,
  })
  flushSync()
  const seg = view.container.querySelector<HTMLElement>('[data-segment="box:0"]')!
  // drawn from the bar's start (left 0) for the bar's 2 s (200 px), not from the scene's start
  expect([seg.style.left, seg.style.width]).toEqual(['0px', '200px'])
  // a drag on it moves the element's time, as on the bar
  await fireEvent.pointerDown(seg, { button: 0, pointerId: 1, clientX: 300 })
  await fireEvent.pointerMove(seg, { pointerId: 1, clientX: 400 })
  await fireEvent.pointerUp(seg, { pointerId: 1, clientX: 400 })
  expect(editor.page.elements[0]!.time).toEqual({ start: 2000, end: 4000 })
  view.unmount()
})

// ── the keyframe lane (docs/spec/video.md, 3, Keyframe lane)

const kfStep = (list: Keyframe[], at = 1000): ElementAnimation => ({
  effect: 'keyframes',
  trigger: 'auto',
  order: 0,
  delay: 0,
  at,
  duration: 1000,
  params: { kf: JSON.stringify(list) },
})

/** a video whose scene holds `box` (with `animations`), the rows rendered at 10 ms a px */
function lane(animations: ElementAnimation[] = []) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 5000
  doc.pages[0]!.elements = [createShape({ id: 'box', animations })]
  editor.loadDoc(doc)
  editor.select(['box'])
  timeline.snap = false
  timeline.setZoom(100)
  timeline.playhead = 0
  const view = render(ElementRows, {
    rows: sceneRows(editor.page, 5000),
    offset: 0,
    scene: 5000,
    px: (ms: number) => ms / 10,
    label: 168,
  })
  flushSync()
  const diamonds = () => [...view.container.querySelectorAll<HTMLElement>('[data-keyframe]')]
  return { view, diamonds }
}

const times = () => laneKeyframes(editor.page, 'box').map((k) => k.t)
const box = () => editor.page.elements[0]!

describe('keyframe lane', () => {
  it('a Custom motion step shows a diamond per keyframe at its time', () => {
    const { view, diamonds } = lane([
      kfStep([
        { offset: 0, x: 0 },
        { offset: 1, x: 100 },
      ]),
    ])
    expect(diamonds().map((d) => d.style.left)).toEqual(['100px', '200px'])
    expect(diamonds().map((d) => d.getAttribute('aria-label'))).toEqual([
      'Keyframe at 0:01.0',
      'Keyframe at 0:02.0',
    ])
    // one tab stop for the row; none selected yet
    expect(diamonds().map((d) => d.tabIndex)).toEqual([0, -1])
    expect(diamonds().map((d) => d.getAttribute('aria-pressed'))).toEqual(['false', 'false'])
    view.unmount()
  })

  it('adding a keyframe at the playhead keeps the motion unchanged', async () => {
    const list = [
      { offset: 0, x: 0 },
      { offset: 1, x: 100 },
    ]
    const { view, diamonds } = lane([kfStep(list)])
    timeline.playhead = 1500
    const steps = editor.past.length
    await fireEvent.click(view.getByRole('button', { name: 'Add keyframe' }))
    flushSync()
    expect(times()).toEqual([1000, 1500, 2000])
    const kf = parseKeyframes(effectsOf(box())[0]!.params?.kf)
    for (const p of [0.1, 0.25, 0.5, 0.75, 0.9]) expect(keyframesAt(kf, p).x).toBeCloseTo(p * 100)
    // the new keyframe is selected and is the row's tab stop
    const added = diamonds()[1]!
    expect(added.getAttribute('aria-pressed')).toBe('true')
    expect(added.tabIndex).toBe(0)
    expect(editor.past.length - steps).toBe(1)
    view.unmount()
  })

  it('adding a keyframe with no Custom motion step makes one at the playhead', async () => {
    const { view, diamonds } = lane()
    timeline.playhead = 500
    await fireEvent.click(view.getByRole('button', { name: 'Add keyframe' }))
    flushSync()
    const step = effectsOf(box())[0]!
    expect([step.effect, step.at, step.duration]).toEqual(['keyframes', 500, 1000])
    expect(diamonds().map((d) => d.style.left)).toEqual(['50px'])
    view.unmount()
  })

  it("a keyframe dragged past its step's end grows the step and keeps the other keyframes' times", async () => {
    const { view, diamonds } = lane([
      kfStep([
        { offset: 0, x: 0 },
        { offset: 1, x: 100 },
      ]),
    ])
    const steps = editor.past.length
    const last = diamonds()[1]!
    await fireEvent.pointerDown(last, { button: 0, pointerId: 1, clientX: 200 })
    await fireEvent.pointerMove(last, { pointerId: 1, clientX: 250 })
    await fireEvent.pointerMove(last, { pointerId: 1, clientX: 300 })
    await fireEvent.pointerUp(last, { pointerId: 1, clientX: 300 })
    flushSync()
    expect(times()).toEqual([1000, 3000])
    expect(effectsOf(box())[0]!.duration).toBe(2000)
    // the whole drag is one undo step, and no popover opened
    expect(editor.past.length - steps).toBe(1)
    expect(document.querySelector('[data-keyframe-popover]')).toBeNull()
    editor.undo()
    expect(times()).toEqual([1000, 2000])
    view.unmount()
  })

  it('the diamonds are reachable and movable with the keyboard', async () => {
    const { view, diamonds } = lane([
      kfStep([
        { offset: 0, x: 0 },
        { offset: 0.5, x: 50 },
        { offset: 1, x: 100 },
      ]),
    ])
    const first = diamonds()[0]!
    first.focus()
    // Alt+Right goes to the next keyframe, which becomes the tab stop
    await fireEvent.keyDown(first, { key: 'ArrowRight', altKey: true })
    await tick()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Keyframe at 0:01.5')
    expect(diamonds().map((d) => d.tabIndex)).toEqual([-1, 0, -1])
    // Right moves it 100 ms, Shift+Left 1 s (it passes the first: the order follows)
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    await tick()
    expect(times()).toEqual([1000, 1600, 2000])
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft', shiftKey: true })
    await tick()
    expect(times()).toEqual([600, 1000, 2000])
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Keyframe at 0:00.6')
    // Enter opens its popover; Esc closes it and gives the diamond its focus back
    await fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    flushSync()
    expect(document.querySelector('[data-keyframe-popover]')).not.toBeNull()
    await fireEvent.keyDown(window, { key: 'Escape' })
    await tick()
    expect(document.querySelector('[data-keyframe-popover]')).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Keyframe at 0:00.6')
    view.unmount()
  })

  it('deleting the last keyframe removes the step', async () => {
    const { view, diamonds } = lane([kfStep([{ offset: 0, x: 20 }])])
    const only = diamonds()[0]!
    only.focus()
    await fireEvent.keyDown(only, { key: 'Delete' })
    flushSync()
    expect(effectsOf(box())).toEqual([])
    expect(diamonds()).toEqual([])
    // the element is still there: Delete removed the keyframe, not the element
    expect(box().id).toBe('box')
    view.unmount()
  })

  it('a click on a diamond selects its element and opens its popover, not the Animate panel', async () => {
    const { view, diamonds } = lane([kfStep([{ offset: 0, x: 20 }])])
    editor.select([])
    const panel = editor.activePanel
    const only = diamonds()[0]!
    await fireEvent.pointerDown(only, { button: 0, pointerId: 1, clientX: 100 })
    await fireEvent.pointerUp(only, { pointerId: 1, clientX: 100 })
    flushSync()
    expect(editor.selection).toEqual(['box'])
    expect(editor.activePanel).toBe(panel)
    expect(document.querySelector('[data-keyframe-popover]')).not.toBeNull()
    // a press outside closes it
    await fireEvent.pointerDown(document.body)
    flushSync()
    expect(document.querySelector('[data-keyframe-popover]')).toBeNull()
    view.unmount()
  })
})
