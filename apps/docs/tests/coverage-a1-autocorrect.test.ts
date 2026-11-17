// SPDX-License-Identifier: Apache-2.0
// Each AutoCorrect switch (File › AutoCorrect, AutoCorrect.svelte) turned off leaves the typed
// text as typed; the switches turned on are covered in autocorrect.test.ts.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  AUTOCORRECT_DEFAULTS,
  AUTOCORRECT_KEY,
  setAutocorrectPref,
  type AutocorrectRule,
} from '@gladoffice/docs-core/autocorrect-pref'

const open: Editor[] = []
beforeEach(() => localStorage.removeItem(AUTOCORRECT_KEY))
afterEach(() => {
  for (const editor of open.splice(0)) editor.destroy()
  localStorage.removeItem(AUTOCORRECT_KEY)
})

/** An empty document typed into character by character, as the browser feeds text input. */
function typed(input: string): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }] },
  })
  open.push(editor)
  editor.storage.autocorrect.hooks = {
    bulletNumId: () => 'B1',
    numberedNumId: () => 'N1',
  }
  editor.commands.focus('end')
  const view = editor.view
  for (const character of input) {
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(character, from, to)
    if (!view.someProp('handleTextInput', (handle) => handle(view, from, to, character, insert)))
      view.dispatch(insert())
  }
  return editor
}

const superscripts = (editor: Editor) => {
  let count = 0
  editor.state.doc.descendants((node) => {
    if (node.marks.some((mark) => mark.attrs.vertAlign === 'superscript')) count++
  })
  return count
}

it.each([
  ['dashes', 'a--b and c - d ', (editor: Editor) => editor.state.doc.textContent],
  ['symbols', '(c) wait... 1/2 ', (editor: Editor) => editor.state.doc.textContent],
  [
    'ordinals',
    '1st ',
    (editor: Editor) => `${editor.state.doc.textContent}:${superscripts(editor)}`,
  ],
  [
    'autoLists',
    '- item',
    (editor: Editor) => `${editor.state.doc.firstChild!.type.name}:${editor.state.doc.textContent}`,
  ],
] as const)('AutoCorrect %s switch changes typing only while it is on', (rule, input, read) => {
  expect(AUTOCORRECT_DEFAULTS[rule as AutocorrectRule]).toBe(true)
  const on = read(typed(input))
  setAutocorrectPref(rule as AutocorrectRule, false)
  const off = read(typed(input))
  const plain: Record<string, string> = {
    dashes: 'a--b and c - d ',
    symbols: '(c) wait... 1/2 ',
    ordinals: '1st :0',
    autoLists: 'docParagraph:- item',
  }
  expect(off).toBe(plain[rule])
  expect(on).not.toBe(plain[rule])
})
