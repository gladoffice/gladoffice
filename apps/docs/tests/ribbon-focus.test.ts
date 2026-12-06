// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { installFocusGuard } from '@gladoffice/web/src/focus-guard'
import { keepDocumentFocus } from '../src/renderer/ribbon-focus'

vi.mock('react', () => {
  throw new Error('Ribbon focus handling must not load React')
})
const disposers: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
function setup() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Selected text' }] }],
    },
  })
  disposers.push(() => editor.destroy())
  editor.commands.setTextSelection({ from: 1, to: 9 })
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const button = document.body.appendChild(document.createElement('button'))
  button.addEventListener('mousedown', (event) => keepDocumentFocus(editor, event))
  // The opener represents a control in the parent shell, outside this frame.
  vi.spyOn(document, 'hasFocus').mockImplementation(() => document.activeElement !== opener)
  const guard = installFocusGuard(window)
  disposers.push(() => guard.uninstall())
  return { editor, opener, button }
}

it('Docs ribbon re-entry preserves selection under the shell focus guard', () => {
  const { editor, opener, button } = setup()
  expect(document.activeElement).toBe(opener)
  const selection = editor.state.selection.toJSON()
  button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  button.dispatchEvent(down)
  expect(down.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(editor.view.dom)
  expect(document.getSelection()?.toString()).toBe('Selected')
  expect(editor.state.selection.toJSON()).toEqual(selection)
})

it('Docs ribbon buttons keep an already-focused editor without refocusing it', () => {
  const { editor, button } = setup()
  button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  editor.view.focus()
  const focus = vi.spyOn(editor.view, 'focus')
  button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  expect(focus).not.toHaveBeenCalled()
})

it("Docs ribbon presses leave the shared Select's trigger and list rows alone", () => {
  const { editor } = setup()
  const trigger = document.body.appendChild(document.createElement('button'))
  trigger.setAttribute('role', 'combobox')
  const list = document.body.appendChild(document.createElement('div'))
  list.setAttribute('role', 'listbox')
  const row = list.appendChild(document.createElement('button'))
  for (const target of [trigger, row]) {
    target.addEventListener('mousedown', (event) => keepDocumentFocus(editor, event))
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    target.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(false)
  }
})

it('Docs ribbon text inputs retain their own focus and selection', () => {
  const { editor } = setup()
  const input = document.body.appendChild(document.createElement('input'))
  input.addEventListener('mousedown', (event) => keepDocumentFocus(editor, event))
  input.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  input.value = '20'
  input.focus()
  input.select()
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  input.dispatchEvent(down)
  expect(down.defaultPrevented).toBe(false)
  expect(document.activeElement).toBe(input)
  expect(input.selectionStart).toBe(0)
  expect(input.selectionEnd).toBe(2)
})
