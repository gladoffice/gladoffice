// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { parseHtmlFragment, serializeRangeToHtml } from '@gladoffice/docs-core/ai/protocol'

const item = (text: string, ilvl: number, kind = 'bullet') => ({
  type: 'docListItem',
  attrs: { docxIndex: null, kind, ilvl },
  content: [{ type: 'text', text }],
})

describe('restricted HTML keeps list levels', () => {
  it('nests deeper list items inside the item above and reads them back at their level', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          item('First', 0),
          item('Second', 0),
          item('Nested', 1),
          item('Deeper', 2, 'ordered'),
          item('Third', 0),
          item('Step', 0, 'ordered'),
        ],
      },
    })
    const html = serializeRangeToHtml(editor, 0, 5)
    expect(html).toBe(
      '<ul><li>First</li><li>Second<ul><li>Nested<ol><li>Deeper</li></ol></li></ul></li>' +
        '<li>Third</li></ul>\n<ol><li>Step</li></ol>',
    )
    const parsed = parseHtmlFragment(html, { bullet: '1', ordered: '2' })
    expect(parsed.map((n) => [n.attrs?.ilvl, n.attrs?.kind])).toEqual([
      [0, 'bullet'],
      [0, 'bullet'],
      [1, 'bullet'],
      [2, 'ordered'],
      [0, 'bullet'],
      [0, 'ordered'],
    ])
    editor.destroy()
  })
})
