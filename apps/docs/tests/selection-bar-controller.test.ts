// SPDX-License-Identifier: Apache-2.0
import { Editor, type JSONContent } from '@tiptap/core'
import { AllSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { afterEach, expect, it, vi } from 'vitest'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import {
  installSelectionBar,
  SELECTION_BAR_HOVER_CLASS,
} from '@gladoffice/docs-core/editor/selection-bar'

const disposers: (() => void)[] = []
const editors: Editor[] = []
const paragraph = (text: string): JSONContent => ({
  type: 'docParagraph',
  content: [{ type: 'text', text }],
})

afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose())
  setActiveSubEditor(null)
  editors.splice(0).forEach((editor) => editor.destroy())
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function setup(content = [paragraph('First line wraps'), paragraph('Second paragraph')]) {
  const wrap = document.body.appendChild(document.createElement('div'))
  wrap.className = 'page-wrap'
  const editor = new Editor({
    element: wrap.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: { type: 'doc', content },
  })
  editors.push(editor)
  const dom = editor.view.dom
  dom.style.padding = '20px 40px'
  Object.defineProperty(dom, 'offsetWidth', { configurable: true, value: 600 })
  vi.spyOn(dom, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 600, 400))
  editor.view.setProps({
    handleScrollToSelection: () => true,
    // The controller runs in capture; suppress unrelated native editor geometry.
    handleDOMEvents: { mousedown: () => true },
  })
  // Three visual lines: the first paragraph wraps after "First line".
  const ranges = [
    { from: 1, to: 11 },
    { from: 11, to: 17 },
    { from: 19, to: 35 },
  ]
  vi.spyOn(editor.view, 'posAtCoords').mockImplementation(({ left, top }) => {
    const line = ranges[Math.min(2, Math.max(0, Math.floor((top - 120) / 20)))]!
    return { pos: left < 300 ? line.from : line.to, inside: -1 }
  })
  for (const child of dom.children) {
    vi.spyOn(child, 'getBoundingClientRect').mockReturnValue(new DOMRect(140, 120, 520, 80))
  }
  const dispose = installSelectionBar(editor)
  disposers.push(dispose)
  return { editor, dom, wrap, dispose }
}

function mouse(target: EventTarget, type = 'mousedown', options: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: 120,
    clientY: 125,
    detail: 1,
    ...options,
  })
  target.dispatchEvent(event)
  return event
}

it('selection bar selects a visual line without changing content or undo history', () => {
  const { editor, dom } = setup()
  const original = editor.state.doc
  expect(mouse(dom).defaultPrevented).toBe(true)
  expect(editor.state.selection.from).toBe(1)
  expect(editor.state.selection.to).toBe(11)
  expect(editor.state.doc.textBetween(1, 11)).toBe('First line')
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.can().undo()).toBe(false)
  expect(editor.view.hasFocus()).toBe(true)
})

it('selection bar selects a paragraph on double click and the document on triple click', () => {
  const { editor, dom } = setup()
  mouse(dom, 'mousedown', { detail: 2, clientY: 145 })
  expect([editor.state.selection.from, editor.state.selection.to]).toEqual([1, 17])
  mouse(window, 'mousemove', { clientY: 165 })
  expect([editor.state.selection.from, editor.state.selection.to]).toEqual([1, 35])
  mouse(window, 'mouseup')
  mouse(dom, 'mousedown', { detail: 3 })
  expect(editor.state.selection).toBeInstanceOf(AllSelection)
})

it('selection bar extends forward and backward from the current anchor with Shift', () => {
  const { editor, dom } = setup()
  editor.commands.setTextSelection(8)
  mouse(dom, 'mousedown', { shiftKey: true, clientY: 165 })
  expect([editor.state.selection.anchor, editor.state.selection.head]).toEqual([8, 35])
  editor.commands.setTextSelection(25)
  mouse(dom, 'mousedown', { shiftKey: true })
  expect([editor.state.selection.anchor, editor.state.selection.head]).toEqual([25, 1])
})

it('selection bar drags by lines in both directions and stops at mouseup', () => {
  const { editor, dom } = setup()
  mouse(dom, 'mousedown', { clientY: 145 })
  mouse(window, 'mousemove', { clientY: 165 })
  expect([editor.state.selection.anchor, editor.state.selection.head]).toEqual([11, 35])
  mouse(window, 'mousemove', { clientY: 125 })
  expect([editor.state.selection.anchor, editor.state.selection.head]).toEqual([17, 1])
  mouse(window, 'mouseup')
  mouse(window, 'mousemove', { clientY: 165 })
  expect([editor.state.selection.anchor, editor.state.selection.head]).toEqual([17, 1])
})

it('selection bar selects every cell in the adjacent table row', () => {
  const { editor, dom } = setup([
    {
      type: 'docTable',
      content: [
        {
          type: 'docTableRow',
          content: ['Left', 'Right'].map((text) => ({
            type: 'docTableCell',
            content: [paragraph(text)],
          })),
        },
      ],
    },
    paragraph('After'),
  ])
  let inside = 0
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === 'Left') inside = pos
  })
  vi.mocked(editor.view.posAtCoords).mockReturnValue({ pos: inside, inside: -1 })
  mouse(dom)
  const selection = editor.state.selection as CellSelection
  expect(selection).toBeInstanceOf(CellSelection)
  expect(selection.$anchorCell.nodeAfter?.textContent).toBe('Left')
  expect(selection.$headCell.nodeAfter?.textContent).toBe('Right')
})

it('selection bar ignores child controls and nonprimary buttons', () => {
  const { editor, dom } = setup()
  editor.commands.setTextSelection(8)
  const child = dom.appendChild(document.createElement('button'))
  expect(mouse(child).defaultPrevented).toBe(false)
  expect(mouse(dom, 'mousedown', { button: 2 }).defaultPrevented).toBe(false)
  expect(editor.state.selection.from).toBe(8)
})

it('selection bar follows scaled column offsets and maintains its hover state', () => {
  const { dom } = setup()
  vi.mocked(dom.getBoundingClientRect).mockReturnValue(new DOMRect(100, 100, 1200, 800))
  ;(dom.firstElementChild as HTMLElement).style.setProperty('--col-dx', '100')
  mouse(dom, 'mousemove', { clientX: 300, clientY: 150 })
  expect(dom.classList.contains(SELECTION_BAR_HOVER_CLASS)).toBe(true)
  mouse(dom, 'mousemove', { clientX: 390, clientY: 150 })
  expect(dom.classList.contains(SELECTION_BAR_HOVER_CLASS)).toBe(false)
  mouse(dom, 'mousemove', { clientX: 300, clientY: 150 })
  mouse(dom, 'mouseleave')
  expect(dom.classList.contains(SELECTION_BAR_HOVER_CLASS)).toBe(false)
  ;(dom.firstElementChild as HTMLElement).style.setProperty('--col-dx', '-10')
  mouse(dom, 'mousemove', { clientX: 150, clientY: 150 })
  expect(dom.classList.contains(SELECTION_BAR_HOVER_CLASS)).toBe(true)
  mouse(dom, 'mousemove', { clientX: 170, clientY: 150 })
  expect(dom.classList.contains(SELECTION_BAR_HOVER_CLASS)).toBe(false)
})

it('selection bar yields to active subeditors and header/footer editing', () => {
  const { editor, dom, wrap } = setup()
  const other = setup().editor
  editor.commands.setTextSelection(8)
  setActiveSubEditor(other)
  expect(mouse(dom).defaultPrevented).toBe(false)
  mouse(dom, 'mousemove')
  expect(dom.classList.contains(SELECTION_BAR_HOVER_CLASS)).toBe(false)
  setActiveSubEditor(null)
  wrap.classList.add('hf-editing')
  expect(mouse(dom).defaultPrevented).toBe(false)
  expect(editor.state.selection.from).toBe(8)
  wrap.classList.remove('hf-editing')
  expect(mouse(dom).defaultPrevented).toBe(true)
})

it('selection bar disposal clears hover and stops an unfinished drag', () => {
  const { editor, dom, dispose } = setup()
  mouse(dom, 'mousemove')
  expect(dom.classList.contains(SELECTION_BAR_HOVER_CLASS)).toBe(true)
  mouse(dom)
  dispose()
  expect(dom.classList.contains(SELECTION_BAR_HOVER_CLASS)).toBe(false)
  mouse(window, 'mousemove', { clientY: 165 })
  expect([editor.state.selection.from, editor.state.selection.to]).toEqual([1, 11])
  expect(mouse(dom, 'mousedown', { detail: 3 }).defaultPrevented).toBe(false)
  expect(editor.state.selection).not.toBeInstanceOf(AllSelection)
})
