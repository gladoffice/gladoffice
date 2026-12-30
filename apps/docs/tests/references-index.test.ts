// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import {
  insertReferencesBibliography,
  insertReferencesIndex,
} from '@gladoffice/docs-core/editor/references'
import { setRegionMark } from '@gladoffice/platform/region'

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

it.each([
  ['SE', ['Zetterlund', 'Ångström', 'Öberg']],
  ['US', ['Ångström', 'Öberg', 'Zetterlund']],
  ['CN', ['安琪', '陈静', '王芳']],
])('a bibliography lists its authors in the order of the Region %s', (region, authors) => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  const sources = [...authors]
    .reverse()
    .map((author) => ({ tag: author, type: 'Book' as const, author, title: 'T', year: '2026' }))
  setRegionMark('region', region)
  insertReferencesBibliography(editor, sources, (key, values) => translate('en', key, values))
  setRegionMark('region', undefined)
  const lines = editor.state.doc.content.content.map((node) => node.textContent)
  editor.destroy()
  expect(lines.filter((line) => line.includes('2026')).map((line) => line.split('.')[0])).toEqual(
    authors,
  )
})
