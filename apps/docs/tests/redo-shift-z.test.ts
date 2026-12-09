// SPDX-License-Identifier: Apache-2.0
import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'

const editors: Editor[] = []
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy()
})

/** Ctrl+Shift+Z as Chromium sends it with Caps Lock on, and as Playwright sends it: the key
 *  stays lowercase with Shift held, so ProseMirror also tries the unshifted Ctrl+Z binding */
const press = (editor: Editor, key: string, shift = false) => {
  const event = new KeyboardEvent('keydown', {
    key,
    code: `Key${key.toUpperCase()}`,
    keyCode: key.toUpperCase().charCodeAt(0),
    ctrlKey: true,
    shiftKey: shift,
    bubbles: true,
    cancelable: true,
  })
  editor.view.dom.dispatchEvent(event)
}

const typeText = (editor: Editor, text: string) => {
  editor.commands.insertContent(text)
}

const check = (editor: Editor) => {
  typeText(editor, 'Kept text')
  press(editor, 'z')
  expect(editor.state.doc.textContent).not.toContain('Kept text')
  press(editor, 'y')
  expect(editor.state.doc.textContent).toContain('Kept text')
  // nothing left to redo: the key must not undo instead
  press(editor, 'z', true)
  expect(editor.state.doc.textContent).toContain('Kept text')
  press(editor, 'z')
  press(editor, 'z', true)
  expect(editor.state.doc.textContent).toContain('Kept text')
}

it('Ctrl+Shift+Z in the body redoes, and does nothing with nothing to redo', () => {
  const host = document.createElement('div')
  document.body.append(host)
  const editor = new Editor({ element: host, extensions: editorExtensions })
  editors.push(editor)
  check(editor)
})

it('Ctrl+Shift+Z in the header strip redoes, and does nothing with nothing to redo', () => {
  const host = document.createElement('div')
  document.body.append(host)
  const handle = mountHfEditor(host, {
    value: { text: '', paras: [{ runs: [] }] },
    pageNo: '1',
    pageTotal: '1',
    spellcheck: false,
    onCommit: () => {},
    onExit: () => host.remove(),
  })
  try {
    check(handle.editor as Editor)
  } finally {
    handle.exit()
  }
})
