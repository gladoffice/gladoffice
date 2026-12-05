// SPDX-License-Identifier: Apache-2.0
// The timeline's controls, each checked by the document or playback state it leaves
// (docs/spec/svg-editor.md, Timeline; docs/testing/coverage/svg.json).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeProject, rect } from '../../bones/testing'
import type { AnimTrack, Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import Timeline from './Timeline.svelte'

beforeEach(() => {
  for (const name of ['setPointerCapture', 'releasePointerCapture'] as const)
    Object.defineProperty(Element.prototype, name, { configurable: true, value: () => undefined })
  Object.defineProperty(Element.prototype, 'hasPointerCapture', {
    configurable: true,
    value: () => true,
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

/** Layer `a` fades over three keys at 0, 500 and 1000 ms; 30 fps, 2 s long. */
function project(): Project {
  const track: AnimTrack = {
    id: 'fade',
    nodeId: 'a',
    property: 'opacity',
    keyframes: [0, 500, 1000].map((time, index) => ({
      id: `k${index}`,
      time,
      value: index % 2,
      easing: { kind: 'linear' },
    })),
  }
  return {
    ...makeProject({ bones: [], nodes: [rect('a', {}), rect('b', {})] }),
    duration: 2000,
    tracks: [track],
  }
}

function setup() {
  const editor = new Editor()
  editor.document.replaceProject(project(), true)
  enterMode(editor, 'animate')
  editor.timeline.revealNode('a')
  const view = render(Timeline, { context: editorContext(editor) })
  flushSync()
  const keyframe = (id: string) =>
    view.container.querySelector<HTMLButtonElement>(`[data-keyframe-id="${id}"]`)!
  const keys = () => editor.document.project.tracks[0]!.keyframes
  const dock = view.container.querySelector<HTMLElement>('.timeline-dock')!
  const menuItem = (name: string) =>
    [...view.container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (item) => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === name,
    )!
  return { editor, view, keyframe, keys, dock, menuItem }
}

describe('Timeline edits', () => {
  it('the transport buttons rewind, play and pause, loop and switch auto-key', () => {
    const { editor, view } = setup()
    const playback = editor.playback
    playback.seek(700)
    view.getByRole('button', { name: 'Go to start' }).click()
    expect(playback.currentTime).toBe(0)
    view.getByRole('button', { name: 'Play animation' }).click()
    flushSync()
    expect(playback.playing).toBe(true)
    view.getByRole('button', { name: 'Pause animation' }).click()
    flushSync()
    expect(playback.playing).toBe(false)
    // at the end, Play starts again from the start
    playback.seek(2000)
    view.getByRole('button', { name: 'Play animation' }).click()
    expect(playback.currentTime).toBe(0)
    playback.pause()
    const loop = playback.loop
    view.getByRole('button', { name: 'Loop playback' }).click()
    expect(playback.loop).toBe(!loop)
    const autoKey = editor.timeline.autoKey
    view.getByRole('button', { name: 'Auto-key' }).click()
    expect(editor.timeline.autoKey).toBe(!autoKey)
  })

  it('Duration and Frame rate take a typed value on Enter, as undoable steps', () => {
    const { editor, view } = setup()
    const field = (label: string) =>
      [...view.container.querySelectorAll('label.timeline-setting')]
        .find((element) => element.querySelector('span')?.textContent === label)!
        .querySelector('input')!
    const commit = (input: HTMLInputElement, value: string) => {
      input.value = value
      fireEvent.input(input)
      fireEvent.keyDown(input, { key: 'Enter' })
      fireEvent.blur(input)
      flushSync()
    }
    commit(field('Duration'), '3.5')
    expect(editor.document.project.duration).toBe(3500)
    commit(field('Frame rate'), '24')
    expect(editor.document.project.fps).toBe(24)
    // a value under the minimum is refused
    commit(field('Frame rate'), '0')
    expect(editor.document.project.fps).toBe(24)
    editor.document.undo()
    expect(editor.document.project.fps).toBe(30)
    // the unit inside the field, never translated; a typed time unit converts
    const unit = (input: HTMLInputElement) =>
      document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent
    expect(unit(field('Duration'))).toBe('s')
    expect(unit(field('Frame rate'))).toBe('fps')
    commit(field('Duration'), '500ms')
    expect(editor.document.project.duration).toBe(500)
  })

  it('dragging a keyframe retimes it to a frame; Alt leaves the frame grid', () => {
    const { keyframe, keys } = setup()
    // 313.333 px a second: 100 px is 319.15 ms
    const dragKey = (id: string, dx: number, altKey = false) => {
      const element = keyframe(id)
      fireEvent.pointerDown(element, { button: 0, pointerId: 1, clientX: 100 })
      fireEvent.pointerMove(element, { pointerId: 1, clientX: 100 + dx, altKey })
      fireEvent.pointerUp(element, { pointerId: 1, clientX: 100 + dx, altKey })
      flushSync()
    }
    dragKey('k1', 100)
    const snapped = keys()[1]!.time
    expect(snapped).not.toBe(500)
    expect(Math.abs((snapped * 30) / 1000 - Math.round((snapped * 30) / 1000))).toBeLessThan(1e-6)
    dragKey('k1', 31.3333, true)
    expect(keys()[1]!.time).toBeCloseTo(snapped + 100, 1)
  })

  it('the keyframe menu deletes keys and sets Linear and preset easings', () => {
    const { editor, keyframe, keys, menuItem } = setup()
    const openMenu = (id: string) => {
      fireEvent.contextMenu(keyframe(id), { clientX: 100, clientY: 100 })
      flushSync()
    }
    openMenu('k0')
    menuItem('Choose keyframe easing').click()
    flushSync()
    menuItem('Ease in cubic').click()
    flushSync()
    expect(keys()[0]!.easing).toEqual({ kind: 'preset', name: 'easeInCubic' })
    openMenu('k0')
    menuItem('Choose keyframe easing').click()
    flushSync()
    menuItem('Linear').click()
    flushSync()
    expect(keys()[0]!.easing).toEqual({ kind: 'linear' })
    openMenu('k1')
    menuItem('Delete').click()
    flushSync()
    expect(keys().map((key) => key.id)).toEqual(['k0', 'k2'])
    editor.document.undo()
    expect(keys()).toHaveLength(3)
  })

  it('Custom… opens the easing editor, whose numbers and presets set the easing', async () => {
    const { view, keyframe, keys, menuItem } = setup()
    fireEvent.contextMenu(keyframe('k0'), { clientX: 100, clientY: 300 })
    flushSync()
    menuItem('Choose keyframe easing').click()
    flushSync()
    menuItem('Custom…').click()
    const editor = await vi.waitFor(() => view.getByRole('dialog', { name: 'Easing editor' }))
    const numbers = [...editor.querySelectorAll<HTMLInputElement>('input[type="number"]')]
    expect(numbers).toHaveLength(4)
    for (const [index, value] of ['0.25', '0.1', '0.25', '1'].entries()) {
      fireEvent.focus(numbers[index]!)
      numbers[index]!.value = value
      fireEvent.input(numbers[index]!)
    }
    flushSync()
    expect(keys()[0]!.easing).toEqual({
      kind: 'bezier',
      p1: { x: 0.25, y: 0.1 },
      p2: { x: 0.25, y: 1 },
    })
    ;[...editor.querySelectorAll('button')].find((b) => b.textContent === 'Hold')!.click()
    flushSync()
    expect(keys()[0]!.easing).toEqual({ kind: 'hold' })
    view.getByRole('button', { name: 'Close easing editor' }).click()
    await tick()
    expect(view.queryByRole('dialog', { name: 'Easing editor' })).toBeNull()
  })

  it('Escape clears the keyframe selection', () => {
    const { editor, dock } = setup()
    editor.timeline.selectKeyframes(['k0', 'k1'])
    fireEvent.keyDown(dock, { key: 'Escape' })
    expect(editor.timeline.selectedKeyframeIds).toEqual([])
  })

  it("a layer row's disclosure shows and hides its tracks", () => {
    const { view, keyframe, keys } = setup()
    const collapse = view.getByRole('button', { name: 'Collapse a animation tracks' })
    collapse.click()
    flushSync()
    expect(keyframe('k0')).toBeNull()
    const expand = view.getByRole('button', { name: 'Expand a animation tracks' })
    expect(keys().map(({ time }) => time)).toEqual([0, 500, 1000])
    expand.click()
    flushSync()
    expect(
      [keyframe('k0'), keyframe('k1'), keyframe('k2')].map((key) => key.dataset.keyframeId),
    ).toEqual(['k0', 'k1', 'k2'])
  })

  it('Ctrl+wheel zooms the timeline; Shift+wheel scrolls it sideways', () => {
    const { view, keyframe } = setup()
    const scroll = view.container.querySelector<HTMLElement>('.timeline-scroll')!
    const left = () => parseFloat(keyframe('k2').style.left)
    const before = left()
    fireEvent.wheel(scroll, { deltaY: -200, ctrlKey: true })
    flushSync()
    expect(left()).toBeGreaterThan(before)
    scroll.scrollLeft = 0
    fireEvent.wheel(scroll, { deltaY: 120, shiftKey: true })
    expect(scroll.scrollLeft).toBe(120)
  })
})
