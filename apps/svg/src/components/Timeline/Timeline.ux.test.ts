// SPDX-License-Identifier: Apache-2.0
// Timeline labels, ruler, auto-key and easing (docs/spec/svg-editor.md, Editing and animation: Timeline).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../App.svelte'
import { makeProject, rect } from '../../bones/testing'
import type { AnimTrack, Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { loadLazyParts } from '../../lazy-parts'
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

afterEach(() => document.body.replaceChildren())

function opacityTrack(nodeId: string, times: number[]): AnimTrack {
  return {
    id: `fade-${nodeId}`,
    nodeId,
    property: 'opacity',
    keyframes: times.map((time, index) => ({
      id: `${nodeId}-${index}`,
      time,
      value: index % 2,
      easing: { kind: 'linear' },
    })),
  }
}

/** Three layers; only `a` is animated. */
function project(times = [0, 1087.6606925953179]): Project {
  const base = makeProject({
    bones: [],
    nodes: [rect('a', { x: 10 }), rect('b', { x: 20 }), rect('c', { x: 30 })],
  })
  return { ...base, duration: 3000, tracks: [opacityTrack('a', times)] }
}

function setup(document = project()) {
  const editor = new Editor()
  editor.document.replaceProject(document, true)
  enterMode(editor, 'animate')
  const view = render(Timeline, { context: editorContext(editor) })
  return { editor, view }
}

describe('Timeline labels and controls', () => {
  it('the ruler seeks to the nearest frame', async () => {
    const { editor, view } = setup()
    const ruler = view.container.querySelector<HTMLElement>('.timeline-ruler')!
    // jsdom lays nothing out: the ruler starts at 0, time 0 sits at the 12 px origin
    const clientX = 12 + (1087.66 / 1000) * 313.333
    await fireEvent.pointerDown(ruler, { button: 0, pointerId: 1, clientX })
    expect(editor.playback.currentTime).toBeCloseTo(1100, 6)
  })

  it('keyframe labels give whole milliseconds', () => {
    const { editor, view } = setup()
    editor.timeline.revealNode('a')
    flushSync()
    const labels = [...view.container.querySelectorAll('.timeline-keyframe')].map((key) =>
      key.getAttribute('aria-label'),
    )
    expect(labels).toEqual([
      'Opacity keyframe at 0 milliseconds',
      'Opacity keyframe at 1088 milliseconds',
    ])
  })

  it("Loop beside duration and fps toggles the document's loop as one undo step", async () => {
    const { editor, view } = setup()
    const settings = view.container.querySelector('.timeline-settings')!
    const box = settings.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(box.closest('label')?.textContent?.trim()).toBe('Loop')
    expect(box.checked).toBe(true)
    await fireEvent.click(box)
    expect(editor.document.project.loop).toBe(false)
    expect(box.checked).toBe(false)
    editor.document.undo()
    flushSync()
    expect(editor.document.project.loop).not.toBe(false)
    expect(box.checked).toBe(true)
  })

  it('the auto-key button shows its label', () => {
    const { view } = setup()
    const button = view.container.querySelector('.auto-key-button')!
    expect(button.textContent?.trim()).toBe('Auto-key')
    expect(button.getAttribute('aria-pressed')).toBe('true')
  })

  it('the easing label on a segment opens the easing menu', async () => {
    const { editor, view } = setup()
    editor.timeline.revealNode('a')
    flushSync()
    const label = view.container.querySelector<HTMLButtonElement>('button.timeline-easing-label')!
    expect(label.textContent).toBe('Linear')
    await fireEvent.pointerDown(label, { button: 0, pointerId: 1 })
    await fireEvent.click(label)
    // the segment's first key is the target, as a right-click on it would make it
    expect(editor.timeline.selectedKeyframeIds).toEqual(['a-0'])
    const submenu = view.container.querySelector('.timeline-easing-submenu')!
    expect(submenu).not.toBeNull()
    const hold = [...submenu.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === 'Hold',
    )!
    await fireEvent.click(hold)
    expect(editor.document.project.tracks[0]!.keyframes[0]!.easing).toEqual({ kind: 'hold' })
  })

  it('No keyframes yet shows once', () => {
    const { view } = setup()
    expect(view.container.querySelectorAll('.timeline-empty-track')).toHaveLength(1)
  })
})

describe('Animate shortcut hint', () => {
  it('the playback shortcuts hint sits in the transport bar', async () => {
    await loadLazyParts()
    const editor = new Editor()
    editor.document.replaceProject(project(), true)
    enterMode(editor, 'animate')
    const view = render(App, { props: { editor, onImportLottie: () => undefined } })
    flushSync()
    expect(view.container.querySelector('.canvas-hints')).toBeNull()
    const transport = view.container.querySelector('.timeline-transport')!
    expect(transport.textContent).toContain('Play')
    expect(transport.textContent).toContain('Step frame')
  })
})
