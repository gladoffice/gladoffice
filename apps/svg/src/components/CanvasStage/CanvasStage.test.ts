// SPDX-License-Identifier: Apache-2.0
// The canvas stage: text in place, focus and the artboard background (docs/spec/svg-editor.md).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { loadLazyParts } from '../../lazy-parts'
import { NO_BACKGROUND } from '../../model/background'
import { createBlankProject, createRect, createText } from '../../model/factories'
import { forAll, SetNodePropsCommand } from '../../store/commands'
import { Editor, editorContext } from '../../store/editor.svelte'
import { AddNodeCommand, RemoveNodesCommand } from '../../store/structure-commands'
import { editorCss } from '../../styles/testing'
import CanvasStage from './CanvasStage.svelte'

beforeAll(() => loadLazyParts())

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
    const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    overlay.classList.add('selection-overlay')
    const handle = overlay.appendChild(
      document.createElementNS('http://www.w3.org/2000/svg', 'rect'),
    )
    document.elementFromPoint = () => handle
    document.elementsFromPoint = () => [handle, overlay, text]
    try {
      expect(editInPlace()?.value).toBe('Hello')
    } finally {
      delete (document as { elementsFromPoint?: unknown }).elementsFromPoint
    }
  })

  it('a double-click on a canvas control over a text does not edit the text', () => {
    const { view, editInPlace } = withText()
    const text = view.container.querySelector('[data-node-id="label"]') as Element
    const control = view.container.querySelector('.zoom-controls button') as Element
    document.elementFromPoint = () => control
    document.elementsFromPoint = () => [control, text]
    try {
      expect(editInPlace()).toBeNull()
    } finally {
      delete (document as { elementsFromPoint?: unknown }).elementsFromPoint
    }
  })

  it('the box follows its layer as drawn while the playhead moves', () => {
    const label = createText({ id: 'label', text: 'Hello', transform: { x: 100, y: 200 } })
    const editor = new Editor({
      project: {
        ...createBlankProject(),
        duration: 1000,
        nodes: { label },
        rootIds: ['label'],
        tracks: [
          {
            id: 'track',
            nodeId: 'label',
            property: 'x',
            keyframes: [
              { id: 'a', time: 0, value: 100, easing: { kind: 'linear' } },
              { id: 'b', time: 1000, value: 300, easing: { kind: 'linear' } },
            ],
          },
        ],
      },
    })
    const view = render(CanvasStage, { context: editorContext(editor) })
    const viewport = view.container.querySelector('.canvas-viewport') as HTMLDivElement
    document.elementFromPoint = () => view.container.querySelector('[data-node-id="label"]')
    fireEvent.dblClick(viewport, { clientX: 10, clientY: 10 })
    flushSync()
    const box = () => view.container.querySelector<HTMLElement>('.canvas-text-box')
    const before = box()!.style.left
    editor.playback.seek(500)
    flushSync()
    expect(box()).not.toBeNull()
    expect(box()!.style.left).not.toBe(before)
  })

  describe('with letters the browser can place', () => {
    let letter = 10
    const reads: string[] = []
    const fonts = new EventTarget()
    const text = SVGElement.prototype as unknown as Record<string, unknown>
    const length = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim().length
    beforeAll(() => {
      Object.assign(text, {
        getBBox(this: Element) {
          return { x: 0, y: -10, width: length(this) * letter, height: 12 }
        },
        getNumberOfChars(this: Element) {
          return length(this)
        },
        getStartPositionOfChar: (index: number) => ({ x: index * letter }),
        getEndPositionOfChar: (index: number) => ({ x: (index + 1) * letter }),
      })
      Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
      const query = SVGElement.prototype.querySelectorAll
      SVGElement.prototype.querySelectorAll = function (this: SVGElement, selector: string) {
        reads.push(selector)
        return query.call(this, selector)
      } as typeof query
    })
    afterAll(() => {
      for (const name of [
        'getBBox',
        'getNumberOfChars',
        'getStartPositionOfChar',
        'getEndPositionOfChar',
        'querySelectorAll',
      ])
        delete text[name]
      delete (document as { fonts?: unknown }).fonts
    })

    const open = () => {
      const { view, editInPlace } = withText()
      const input = editInPlace()!
      const type = (value: string) => {
        input.value = value
        input.setSelectionRange(value.length, value.length)
        fireEvent.input(input)
        flushSync()
      }
      const mark = () => view.container.querySelector<HTMLElement>('.canvas-text-mark')!
      return { input, type, mark }
    }

    it('the caret and the selection are drawn at the letters of the drawing', () => {
      const { input, type, mark } = open()
      // opened with everything selected
      expect([mark().style.left, mark().style.width]).toEqual(['0px', '50px'])
      type('a   b')
      expect(mark().classList).toContain('is-caret')
      expect(mark().style.left).toBe('30px')
      input.setSelectionRange(1, 1)
      document.dispatchEvent(new Event('selectionchange'))
      flushSync()
      expect(mark().style.left).toBe('10px')
    })

    it("the box is measured again when the text's font finishes loading", () => {
      const { type, mark } = open()
      type('ab')
      letter = 20
      fonts.dispatchEvent(new Event('loadingdone'))
      flushSync()
      letter = 10
      expect(mark().style.left).toBe('40px')
    })

    it('a keystroke looks up only the edited layer', () => {
      const { type } = open()
      reads.length = 0
      type('abc')
      expect(reads.filter((selector) => selector.includes('data-node-id'))).toEqual([])
    })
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

  it('an untouched box commits nothing, so an undo while it is open stays undone', () => {
    const { editor, editInPlace } = withText()
    const rename = (input: HTMLInputElement, value: string) => {
      input.value = value
      fireEvent.input(input)
      fireEvent.blur(input)
      flushSync()
    }
    rename(editInPlace()!, 'B')
    // reopened and left untouched: Ctrl+Z (here the history's undo) brings back Hello
    const input = editInPlace()!
    editor.document.undo()
    flushSync()
    fireEvent.blur(input)
    flushSync()
    const node = editor.document.project.nodes.label
    expect(node.type === 'text' && node.text).toBe('Hello')
    expect(editor.document.canRedo()).toBe(true)
  })

  it("a change to the layer's text from outside ends the edit without committing", () => {
    const { editor, view, viewport, editInPlace } = withText()
    const input = editInPlace()!
    input.value = 'Typed'
    fireEvent.input(input)
    // an agent (or redo) sets the text meanwhile: its text wins, the box closes
    editor.document.execute(SetNodePropsCommand(['label'], forAll({ text: 'From the agent' })))
    flushSync()
    expect(view.container.querySelector('.canvas-text-box')).toBeNull()
    fireEvent.blur(input)
    flushSync()
    const node = editor.document.project.nodes.label
    expect(node.type === 'text' && node.text).toBe('From the agent')
    expect(document.activeElement).toBe(viewport)
  })

  it('a layer replaced, moved, hidden or locked from outside ends the edit without committing', () => {
    const changes: Array<(editor: Editor) => void> = [
      // removed and added again with the same id and text, in one step
      (editor) => {
        editor.document.execute(RemoveNodesCommand(['label']))
        editor.document.execute(
          AddNodeCommand(createText({ id: 'label', text: 'Hello', transform: { x: 5, y: 5 } })),
        )
      },
      (editor) =>
        editor.document.execute(
          SetNodePropsCommand(
            ['label'],
            forAll({ transform: { ...editor.document.project.nodes.label!.transform, x: 150 } }),
          ),
        ),
      (editor) =>
        editor.document.execute(SetNodePropsCommand(['label'], forAll({ visible: false }))),
      (editor) => editor.document.execute(SetNodePropsCommand(['label'], forAll({ locked: true }))),
    ]
    for (const change of changes) {
      const { editor, view, viewport, editInPlace } = withText()
      const input = editInPlace()!
      input.value = 'Draft'
      fireEvent.input(input)
      change(editor)
      // Enter before the canvas has redrawn: the draft still goes nowhere
      fireEvent.keyDown(input, { key: 'Enter' })
      fireEvent.blur(input)
      flushSync()
      const node = editor.document.project.nodes.label
      expect(node?.type === 'text' && node.text).toBe('Hello')
      expect(view.container.querySelector('.canvas-text-box')).toBeNull()
      expect(document.activeElement).toBe(viewport)
      view.unmount()
      document.body.replaceChildren()
    }
  })

  it('deleting the layer being edited closes the box and gives the focus to the canvas', () => {
    const { editor, view, viewport, editInPlace } = withText()
    editInPlace()
    editor.document.execute(RemoveNodesCommand(['label']))
    flushSync()
    expect(view.container.querySelector('.canvas-text-box')).toBeNull()
    expect(document.activeElement).toBe(viewport)
  })

  it('a press inside the box keeps it open', () => {
    const { view, editInPlace } = withText()
    const input = editInPlace()!
    input.value = 'Hello world'
    fireEvent.input(input)
    input.focus()
    fireEvent.pointerDown(input, { button: 0 })
    flushSync()
    expect(document.activeElement).toBe(input)
    expect(view.container.querySelector('.canvas-text-box')).not.toBeNull()
  })

  it('Enter and Escape while an input method composes leave the box open', () => {
    const { editor, view, editInPlace } = withText()
    const input = editInPlace()!
    input.value = 'Hello 世界'
    fireEvent.input(input)
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(input, { key: 'Escape', keyCode: 229 })
    flushSync()
    expect(view.container.querySelector('.canvas-text-box')).not.toBeNull()
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input)
    flushSync()
    const node = editor.document.project.nodes.label
    expect(node.type === 'text' && node.text).toBe('Hello 世界')
  })

  it("the edited layer's selection handles are hidden while its box is open", () => {
    const { view, editInPlace } = withText()
    const input = editInPlace()!
    expect(view.container.querySelector('.selection-overlay')).toBeNull()
    fireEvent.keyDown(input, { key: 'Escape' })
    flushSync()
    expect(view.container.querySelector('.selection-overlay')).not.toBeNull()
  })

  it('a font family is set as one property, never as style text', () => {
    const label = createText({
      id: 'label',
      text: 'Hi',
      fontFamily: 'X; display: none',
      transform: { x: 10, y: 20 },
    })
    const editor = new Editor({
      project: { ...createBlankProject(), nodes: { label }, rootIds: ['label'] },
    })
    const view = render(CanvasStage, { context: editorContext(editor) })
    const viewport = view.container.querySelector('.canvas-viewport') as HTMLDivElement
    document.elementFromPoint = () => view.container.querySelector('[data-node-id="label"]')
    fireEvent.dblClick(viewport, { clientX: 10, clientY: 10 })
    flushSync()
    const box = view.container.querySelector<HTMLElement>('.canvas-text-box')!
    expect(box.style.display).toBe('')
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
    // a second finger does not leave the cursor behind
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
