// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-format-dialogs-ui.md, Indents in characters, spacing in lines
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { executeOps } from '../src/ai/ops'
import { normalSizeOf, parseCharLine } from '../src/editor/para-units'

it('characters and lines parse in English and the CJK words', () => {
  expect(parseCharLine('2ch')).toEqual({ chars: 200 })
  expect(parseCharLine('1.5 字符')).toEqual({ chars: 150 })
  expect(parseCharLine('2 字')).toEqual({ chars: 200 })
  expect(parseCharLine('2 글자')).toEqual({ chars: 200 })
  expect(parseCharLine('0,5 line')).toEqual({ lines: 50 })
  expect(parseCharLine('1 行')).toEqual({ lines: 100 })
  expect(parseCharLine('1 줄')).toEqual({ lines: 100 })
  expect(parseCharLine('12pt')).toBeUndefined()
  // a value from an agent is untrusted: no more than the dialog takes
  expect(parseCharLine('101ch')).toBeUndefined()
})

it('an op in characters and lines sizes the paragraph with Normal and the section grid', () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>One</p>',
  })
  const out = executeOps(
    editor,
    [
      {
        op: 'setParagraphFormat',
        target: { blockIndexes: [0] },
        indentLeft: '2ch',
        indentFirstLine: '2ch',
        spaceBefore: '1line',
      },
    ],
    { normalSizeHalfPoints: 21, lineUnitTwips: () => 312 },
  )
  expect(out.ok, JSON.stringify(out)).toBe(true)
  // a run without a size counts Normal's 10.5 pt; one line is the 15.6 pt grid pitch
  expect(editor.state.doc.child(0).attrs).toMatchObject({
    indentLeft: 420,
    indentFirstLine: 420,
    spaceBefore: 312,
  })
  editor.destroy()
})

it('Normal size comes from the default paragraph style, then the document defaults', () => {
  const styles = new Map([
    ['Normal', { styleId: 'Normal', type: 'paragraph', isDefault: true, display: {} }],
  ]) as never
  expect(normalSizeOf({ styles, docDefaults: { sizeHalfPoints: 21 } })).toBe(21)
  expect(normalSizeOf({ styles: new Map(), docDefaults: undefined })).toBe(20)
})
