// SPDX-License-Identifier: Apache-2.0
// The empty-canvas card (docs/spec/svg-editor.md, Empty canvas).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { NO_BACKGROUND } from '../../model/background'
import { createBlankProject, createText } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import { editorCss } from '../../styles/testing'
import CanvasStage from './CanvasStage.svelte'

afterEach(() => {
  document.body.replaceChildren()
  delete (document as { elementFromPoint?: unknown }).elementFromPoint
})

function withText() {
  const label = createText({ id: 'label', text: 'Hello', transform: { x: 100, y: 200 } })
  const editor = new Editor({
    project: { ...createBlankProject(), nodes: { label }, rootIds: ['label'] },
  })
  const view = render(CanvasStage, { context: editorContext(editor) })
  const viewport = view.container.querySelector('.canvas-viewport') as HTMLDivElement
  const text = view.container.querySelector('[data-node-id="label"]') as Element
  // the double click lands where the text is (jsdom has no layout)
  document.elementFromPoint = () => text
  const editInPlace = () => {
    fireEvent.dblClick(viewport, { clientX: 10, clientY: 10 })
    flushSync()
    return view.container.querySelector('input.canvas-text-editor') as HTMLInputElement | null
  }
  return { editor, view, viewport, editInPlace }
}

describe('text in place', () => {
  it('a double-click on text edits it in place as one undo step', () => {
    const { editor, editInPlace } = withText()
    const input = editInPlace()!
    expect(input).not.toBeNull()
    expect(input.value).toBe('Hello')
    expect(editor.tool.active).toBe('select')
    input.value = 'Hello world'
    fireEvent.input(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input)
    flushSync()
    const node = editor.document.project.nodes.label
    expect(node.type === 'text' && node.text).toBe('Hello world')
    expect(Object.keys(editor.document.project.nodes)).toEqual(['label'])
    expect(editor.selection.selectedIds).toEqual(['label'])
    editor.document.undo()
    const before = editor.document.project.nodes.label
    expect(before.type === 'text' && before.text).toBe('Hello')
  })

  it('Escape or an empty input keeps the old text', () => {
    const { editor, view, editInPlace } = withText()
    let input = editInPlace()!
    input.value = 'Gone'
    fireEvent.input(input)
    fireEvent.keyDown(input, { key: 'Escape' })
    fireEvent.blur(input)
    flushSync()
    expect(view.container.querySelector('input.canvas-text-editor')).toBeNull()
    input = editInPlace()!
    input.value = '  '
    fireEvent.input(input)
    fireEvent.blur(input)
    flushSync()
    const node = editor.document.project.nodes.label
    expect(node.type === 'text' && node.text).toBe('Hello')
    expect(editor.document.canUndo()).toBe(false)
  })
})

describe('canvas focus', () => {
  it('the canvas shows no focus ring after a press', () => {
    const editor = new Editor({ project: createBlankProject() })
    const view = render(CanvasStage, { context: editorContext(editor) })
    const viewport = view.container.querySelector('.canvas-viewport') as HTMLDivElement
    viewport.setPointerCapture = () => {}
    fireEvent.pointerDown(viewport, { button: 0 })
    flushSync()
    expect(viewport.classList.contains('is-pointer-focused')).toBe(true)
    // a key shows the ring again, as on the timeline
    fireEvent.keyDown(viewport, { key: 'Tab' })
    flushSync()
    expect(viewport.classList.contains('is-pointer-focused')).toBe(false)
    expect(editorCss()).toMatch(
      /\.canvas-viewport\.is-pointer-focused:focus-visible\s*\{\s*outline:\s*none;?\s*\}/,
    )
  })
})

describe('the empty canvas card', () => {
  it('the empty canvas card hides while a drawing tool is active', () => {
    const editor = new Editor({ project: createBlankProject() })
    const view = render(CanvasStage, { context: editorContext(editor) })
    const card = () => view.container.querySelector('.canvas-empty-state')
    expect(card()?.textContent).toContain('Empty canvas')
    for (const tool of ['pen', 'rect', 'polygon', 'hand'] as const) {
      editor.tool.setTool(tool)
      flushSync()
      expect(card(), tool).toBeNull()
    }
    editor.tool.setTool('select')
    flushSync()
    expect(card()).not.toBeNull()
  })

  it('shows a checkerboard for a background of None', () => {
    const editor = new Editor({ project: { ...createBlankProject(), background: NO_BACKGROUND } })
    const view = render(CanvasStage, { context: editorContext(editor) })
    expect(view.container.querySelector('svg.artboard.is-transparent')).not.toBeNull()
  })
})
