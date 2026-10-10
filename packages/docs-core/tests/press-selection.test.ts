// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor, Node } from '@tiptap/core'
import { PressSelectionSync } from '../src/editor/press-selection'

// The Docs plugins that hit-test the page need layout jsdom does not have.
const extensions = [
  Node.create({ name: 'doc', topNode: true, content: 'block+' }),
  Node.create({
    name: 'paragraph',
    group: 'block',
    content: 'inline*',
    parseHTML: () => [{ tag: 'p' }],
    renderHTML: () => ['p', 0],
  }),
  Node.create({ name: 'text', group: 'inline' }),
  PressSelectionSync,
]

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  vi.useRealTimers()
  document.body.replaceChildren()
})

function setup() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions,
    content: {
      type: 'doc',
      content: ['First', 'Second', 'Third'].map((text) => ({
        type: 'paragraph',
        content: [{ type: 'text', text }],
      })),
    },
  })
  editors.push(editor)
  const end = editor.state.doc.content.size - 1
  editor.commands.setTextSelection(end)
  // jsdom has no layout: the press lands inside "First".
  const posAtCoords = vi.fn(() => ({ pos: 3, inside: 0 }))
  editor.view.posAtCoords = posAtCoords
  const press = (init: MouseEventInit = {}) =>
    editor.view.dom.dispatchEvent(
      new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        detail: 1,
        ...init,
      }),
    )
  return { editor, end, press }
}

it('Docs press after a pending focus restore moves the selection to the press', () => {
  vi.useFakeTimers()
  const { editor, end, press } = setup()
  editor.view.dom.dispatchEvent(new FocusEvent('focus'))
  press()
  expect(editor.state.selection.head).toBe(3)
  // Once the restore has run, an ordinary press leaves selection to the browser.
  vi.advanceTimersByTime(50)
  editor.commands.setTextSelection(end)
  press()
  expect(editor.state.selection.head).toBe(end)
})

it('Docs press inside the selected range keeps the range for dragging', () => {
  vi.useFakeTimers()
  const { editor, press } = setup()
  editor.commands.setTextSelection({ from: 1, to: 6 })
  editor.view.dom.dispatchEvent(new FocusEvent('focus'))
  press()
  expect(editor.state.selection.from).toBe(1)
  expect(editor.state.selection.to).toBe(6)
})

it('Docs press keeps modified, repeated and secondary presses with the browser', () => {
  vi.useFakeTimers()
  const { editor, end, press } = setup()
  for (const init of [{ shiftKey: true }, { detail: 2 }, { button: 2 }]) {
    editor.view.dom.dispatchEvent(new FocusEvent('focus'))
    press(init)
    expect(editor.state.selection.head).toBe(end)
    vi.advanceTimersByTime(50)
    editor.view.dom.dispatchEvent(new FocusEvent('blur'))
  }
})

it('Docs press announces the selection the browser placed before a focus restore runs', () => {
  vi.useFakeTimers()
  const { editor, press } = setup()
  const changes = vi.fn()
  document.addEventListener('selectionchange', changes)
  try {
    press()
    expect(changes).not.toHaveBeenCalled()
    vi.advanceTimersByTime(0)
    expect(changes).toHaveBeenCalledTimes(1)
    // A press whose editor closes before the timer leaves the page alone.
    press()
    editor.destroy()
    vi.advanceTimersByTime(0)
    expect(changes).toHaveBeenCalledTimes(1)
  } finally {
    document.removeEventListener('selectionchange', changes)
  }
})
