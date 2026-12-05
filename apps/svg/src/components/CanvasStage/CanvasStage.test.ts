// SPDX-License-Identifier: Apache-2.0
// The canvas stage: text in place, focus and the artboard background (docs/spec/svg-editor.md).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { NO_BACKGROUND } from '../../model/background'
import { createBlankProject, createRect, createText } from '../../model/factories'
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

  it('a double-click on a small selected text edits it through its handles', () => {
    const { view, editInPlace } = withText()
    const text = view.container.querySelector('[data-node-id="label"]') as Element
    // the selection's handle covers the text where the second click lands
    const handle = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    document.elementFromPoint = () => handle
    document.elementsFromPoint = () => [handle, text]
    try {
      expect(editInPlace()?.value).toBe('Hello')
    } finally {
      delete (document as { elementsFromPoint?: unknown }).elementsFromPoint
    }
  })

  it('the drawing shows what is typed while the box is open, and the old text after Escape', () => {
    const { view, editInPlace } = withText()
    const drawn = () => view.container.querySelector('[data-node-id="label"] > text')?.textContent
    const input = editInPlace()!
    // the box over a drawn text lets the drawing show the letters
    expect(input.closest('.canvas-text-box')?.classList.contains('is-over-drawing')).toBe(true)
    input.value = 'Hello there'
    fireEvent.input(input)
    flushSync()
    expect(drawn()).toBe('Hello there')
    fireEvent.keyDown(input, { key: 'Escape' })
    fireEvent.blur(input)
    flushSync()
    expect(drawn()).toBe('Hello')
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
    expect(editorCss()).toMatch(
      /\.canvas-viewport\.is-pointer-focused:focus-visible\s*\{\s*outline:\s*none;?\s*\}/,
    )
  })

  it('keys after a press keep the focus ring off and Tab focus shows it', () => {
    const outside = document.body.appendChild(document.createElement('button'))
    const editor = new Editor({ project: createBlankProject() })
    const view = render(CanvasStage, { context: editorContext(editor) })
    const viewport = view.container.querySelector('.canvas-viewport') as HTMLDivElement
    viewport.setPointerCapture = () => {}
    fireEvent.pointerDown(viewport, { button: 0 })
    flushSync()
    for (const key of ['Escape', 'v', 'ArrowLeft', 'Delete']) {
      fireEvent.keyDown(viewport, { key })
      flushSync()
      expect(viewport.classList.contains('is-pointer-focused'), key).toBe(true)
    }
    // focus leaves, then comes back by keyboard: the ring shows
    outside.focus()
    flushSync()
    expect(viewport.classList.contains('is-pointer-focused')).toBe(false)
    viewport.focus()
    flushSync()
    expect(document.activeElement).toBe(viewport)
    expect(viewport.classList.contains('is-pointer-focused')).toBe(false)
  })

  it('Tab to a control inside the canvas and Shift+Tab back shows the focus ring', () => {
    const editor = new Editor({ project: createBlankProject() })
    const view = render(CanvasStage, { context: editorContext(editor) })
    const viewport = view.container.querySelector('.canvas-viewport') as HTMLDivElement
    const inner = viewport.querySelector('.zoom-controls button') as HTMLButtonElement
    viewport.setPointerCapture = () => {}
    fireEvent.pointerDown(viewport, { button: 0 })
    flushSync()
    expect(viewport.classList.contains('is-pointer-focused')).toBe(true)
    // the browser moves focus after the key: both moves stay inside the canvas
    fireEvent.keyDown(viewport, { key: 'Tab' })
    inner.focus()
    fireEvent.keyDown(inner, { key: 'Tab', shiftKey: true })
    viewport.focus()
    flushSync()
    expect(document.activeElement).toBe(viewport)
    expect(viewport.classList.contains('is-pointer-focused')).toBe(false)
  })
})

describe('the rotate handle', () => {
  it('the rotate handle shows the rotate cursor', () => {
    const shape = createRect({ id: 'box', width: 40, height: 20, transform: { x: 100, y: 200 } })
    const editor = new Editor({
      project: { ...createBlankProject(), nodes: { box: shape }, rootIds: ['box'] },
    })
    editor.selection.select(['box'])
    const view = render(CanvasStage, { context: editorContext(editor) })
    flushSync()
    const viewport = view.container.querySelector('.canvas-viewport') as HTMLDivElement
    const handle = view.container.querySelector('.canvas-hit.selection-rotate-handle')!
    expect(handle.getAttribute('data-transform-handle')).toBe('rotate')
    // one rule gives the handle and a rotating viewport the arc cursor (a theme.css token),
    // grab as fallback
    expect(editorCss()).toMatch(
      /\.selection-rotate-handle,\s*\.gladoffice-svg \.canvas-viewport\.is-rotating\s*\{\s*cursor:\s*var\(--svg-rotate-cursor\);?\s*\}/,
    )
    const match = editorCss('./theme.css').match(
      /--svg-rotate-cursor:\s*url\("data:image\/svg\+xml,([^"]+)"\)\s*12 12,\s*grab;/,
    )
    expect(match).not.toBeNull()
    const svg = decodeURIComponent(match![1]!)
    // a white outline under a black stroke: readable in both themes
    expect(svg).toContain("stroke='white'")
    expect(svg).toContain("stroke='black'")
    expect(svg).toMatch(/a7 7 0 1 1/)
    // while a rotate drags, the captured viewport wears it
    viewport.setPointerCapture = () => {}
    viewport.hasPointerCapture = () => false
    viewport.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600)
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
    flushSync()
    expect(viewport.classList.contains('is-rotating')).toBe(true)
    fireEvent.pointerUp(viewport, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
    flushSync()
    expect(viewport.classList.contains('is-rotating')).toBe(false)
    // a second pointer that takes over the gesture does not leave the cursor behind
    const again = view.container.querySelector('.canvas-hit.selection-rotate-handle')!
    fireEvent.pointerDown(again, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
    fireEvent.pointerDown(viewport, { button: 0, pointerId: 2, clientX: 5, clientY: 5 })
    fireEvent.pointerUp(viewport, { button: 0, pointerId: 2, clientX: 5, clientY: 5 })
    fireEvent.pointerUp(viewport, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
    flushSync()
    expect(viewport.classList.contains('is-rotating')).toBe(false)
  })
})

describe('the artboard background', () => {
  it('shows a checkerboard for a background of None', () => {
    const editor = new Editor({ project: { ...createBlankProject(), background: NO_BACKGROUND } })
    const view = render(CanvasStage, { context: editorContext(editor) })
    expect(view.container.querySelector('svg.artboard.is-transparent')).not.toBeNull()
  })
})
