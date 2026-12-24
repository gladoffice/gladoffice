// SPDX-License-Identifier: Apache-2.0
// A phone keyboard keeps each word composed until a space or a suggestion
// (docs/spec/mobile.md, Touch in the editors): what it wrote is in the document before that.
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

it('the word a phone keyboard still composes is in the document', async () => {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Summer ' }] }],
    },
  })
  editor.commands.setTextSelection(8)
  const dom = editor.view.dom
  dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  const walk = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) if ((walk.currentNode as Text).data === 'Summer ') break
  ;(walk.currentNode as Text).data = 'Summer party'
  await expect.poll(() => editor.state.doc.textContent).toBe('Summer party')
  expect(editor.view.composing).toBe(true)
  editor.destroy()
})
