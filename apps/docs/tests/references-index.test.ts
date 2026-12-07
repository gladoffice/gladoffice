// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { insertReferencesIndex } from '@gladoffice/docs-core/editor/references'

function entries(lang: 'en' | 'zh') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Body' }] }],
    },
  })
  for (const term of ['中', '啊']) {
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, {
      type: 'docXeMark',
      attrs: { term },
    })
  }
  insertReferencesIndex(editor, (key, values) => translate(lang, key, values), lang)
  const lines: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.attrs.fieldDisplay?.kind === 'tocLine') lines.push(node.attrs.fieldDisplay.left)
  })
  editor.destroy()
  return lines
}

it('the index sorts its entries in the UI language', () => {
  // Chinese sorts by pinyin (a before zhong); other languages keep code point order
  expect(entries('zh')).toEqual(['啊', '中'])
  expect(entries('en')).toEqual(['中', '啊'])
})
