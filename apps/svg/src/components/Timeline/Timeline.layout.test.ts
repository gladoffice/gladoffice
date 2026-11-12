// SPDX-License-Identifier: Apache-2.0
// The timeline and the tool rail fit a laptop (docs/spec/svg-editor.md, Editing and animation).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import { editorCss, split } from '../../styles/testing'
import { TIMELINE_MIN_HEIGHT, timelineHeight } from './helpers'
import Timeline from './Timeline.svelte'

/** The declarations a selector ends up with in the editor stylesheet outside media
 *  queries (later blocks win). */
function declarations(selector: string): Record<string, string> {
  const css = split(editorCss()).plain
  const result: Record<string, string> = {}
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors!.split(',').some((item) => item.trim() === selector)) continue
    for (const declaration of body!.split(';')) {
      const colon = declaration.indexOf(':')
      if (colon > 0)
        result[declaration.slice(0, colon).trim()] = declaration.slice(colon + 1).trim()
    }
  }
  return result
}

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

function setup(editorHeight: number) {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(editorHeight)
  const editor = new Editor()
  editor.document.replaceProject(createDefaultProject(), true)
  enterMode(editor, 'animate')
  const view = render(Timeline, { context: editorContext(editor) })
  flushSync()
  const dock = view.container.querySelector<HTMLElement>('.timeline-dock')!
  const edge = view.getByRole('separator', { name: 'Resize timeline' })
  return { editor, dock, edge }
}

describe('timeline layout', () => {
  it('the timeline is as tall as its rows, between 120 px and a third of the editor', () => {
    expect(TIMELINE_MIN_HEIGHT).toBe(120)
    // a few rows: their own height
    expect(timelineHeight(180, 900, null)).toBe(180)
    // no rows: never below 120 px
    expect(timelineHeight(64, 900, null)).toBe(120)
    // many rows: at most a third of the editor
    expect(timelineHeight(800, 900, null)).toBe(300)
    // a dragged height wins, between 120 px and the editor less 240 px
    expect(timelineHeight(180, 900, 500)).toBe(500)
    expect(timelineHeight(180, 900, 800)).toBe(660)
    expect(timelineHeight(180, 900, 40)).toBe(120)
    // a tiny editor still keeps the minimum
    expect(timelineHeight(800, 300, null)).toBe(120)
  })

  it('sizes the dock to its rows', () => {
    const { dock } = setup(900)
    const height = Number.parseFloat(dock.style.height)
    expect(height).toBeGreaterThanOrEqual(120)
    expect(height).toBeLessThanOrEqual(300)
  })

  it('dragging the timeline edge resizes it', async () => {
    const { editor, dock, edge } = setup(900)
    const start = Number.parseFloat(dock.style.height)

    await fireEvent.pointerDown(edge, { pointerId: 1, button: 0, clientY: 600 })
    await fireEvent.pointerMove(edge, { pointerId: 1, clientY: 500 })
    await fireEvent.pointerUp(edge, { pointerId: 1, clientY: 500 })

    expect(editor.timeline.height).toBe(start + 100)
    expect(dock.style.height).toBe(`${start + 100}px`)
    expect(edge.getAttribute('aria-valuenow')).toBe(String(start + 100))

    // the arrow keys resize it too, and never past the limits
    await fireEvent.keyDown(edge, { key: 'ArrowDown' })
    expect(editor.timeline.height).toBe(start + 100 - 16)
    await fireEvent.pointerDown(edge, { pointerId: 2, button: 0, clientY: 600 })
    await fireEvent.pointerMove(edge, { pointerId: 2, clientY: -2000 })
    expect(editor.timeline.height).toBe(900 - 240)
  })

  it('the timeline reads its label column width from CSS', () => {
    const editor = new Editor()
    editor.document.replaceProject(createDefaultProject(), true)
    enterMode(editor, 'animate')
    // the phone layout's width (styles/phone.test.ts); jsdom inherits no custom property
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = '.timeline-scroll { --svg-timeline-label-width: 160px; }'
    try {
      const view = render(Timeline, { context: editorContext(editor) })
      flushSync()
      // time 0 sits at the 12 px origin after the label column
      const playhead = view.container.querySelector<HTMLElement>('.timeline-playhead')!
      expect(playhead.style.left).toBe('172px')
    } finally {
      style.remove()
    }
  })

  it('the tool rail scrolls when the window is short', () => {
    const rail = declarations('.gladoffice-svg .toolbar')
    expect(rail['overflow-y']).toBe('auto')
    expect(rail['min-height']).toBe('0')
    // the timeline row takes the dock's own height
    expect(declarations('.gladoffice-svg')['grid-template-rows']).toBe(
      'var(--toolbar-height) minmax(0, 1fr) auto',
    )
  })
})
