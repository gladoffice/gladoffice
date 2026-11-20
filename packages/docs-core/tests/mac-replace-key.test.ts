// SPDX-License-Identifier: Apache-2.0
// ⌃H on a Mac is Word for Mac's Replace, never also Backspace (docs/spec/quality.md, Shortcut display).
import { afterEach, expect, it, vi } from 'vitest'

// a Mac before any module reads the platform (TipTap's keymap and IS_MAC)
vi.hoisted(() =>
  Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true }),
)

// the setup file loaded @gladoffice/i18n before: load it again on the Mac
vi.resetModules()
const { Editor } = await import('@tiptap/core')
const { editorExtensions } = await import('../src/editor/extensions')

const editors: InstanceType<typeof Editor>[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
})

it('Control-H on a Mac opens Replace and leaves the selected text', () => {
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({ element, extensions: editorExtensions, content: '<p>abc</p>' })
  editors.push(editor)
  // a selected word, as Replace finds it: TipTap's Backspace on Control-H would delete it
  editor.commands.setTextSelection({ from: 1, to: 4 })
  const event = new KeyboardEvent('keydown', {
    key: 'h',
    code: 'KeyH',
    ctrlKey: true,
    cancelable: true,
  })
  editor.view.dom.dispatchEvent(event)
  expect(editor.state.doc.textContent).toBe('abc')
  // the window's handler still sees the key and opens Find and Replace
  expect(event.defaultPrevented).toBe(true)
})
