// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { applyParagraphDraft, paragraphDraft } from '../src/renderer/paragraph-dialog-model'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})
function make(paras: Array<Record<string, unknown>>) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: paras.map((attrs, i) => ({
        type: 'docParagraph',
        attrs,
        content: [{ type: 'text', text: `para ${i}` }],
      })),
    },
  })
  editors.push(editor)
  return editor
}
const attrsAt = (editor: Editor, index: number) => editor.state.doc.child(index).attrs

it('the Paragraph dialog writes only the fields the user changed to every selected paragraph', () => {
  const editor = make([{ indentLeft: 0 }, { indentLeft: 1440, spaceAfter: 240, lineSpacing: 2 }])
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, 2, editor.state.doc.content.size - 1),
    ),
  )
  const initial = paragraphDraft(editor)
  expect(applyParagraphDraft(editor, { ...initial, align: 'center' }, new Set(['align']))).toBe(
    true,
  )
  expect(attrsAt(editor, 0).align).toBe('center')
  expect(attrsAt(editor, 0).indentLeft ?? 0).toBe(0)
  expect(attrsAt(editor, 0).spaceAfter ?? 0).toBe(0)
  expect(attrsAt(editor, 0).lineSpacing ?? 1).toBe(1)
  expect(attrsAt(editor, 1)).toMatchObject({
    align: 'center',
    indentLeft: 1440,
    spaceAfter: 240,
    lineSpacing: 2,
  })
  // an unchanged draft changes nothing
  expect(applyParagraphDraft(editor, paragraphDraft(editor), new Set())).toBe(false)
})

it('the Paragraph dialog keeps explicit zero and fractional point spacing', () => {
  const editor = make([{ spaceAfter: 0, spaceBefore: 150 }])
  editor.commands.setTextSelection(2)
  const initial = paragraphDraft(editor)
  expect(initial.spaceBefore).toBe(7.5)
  applyParagraphDraft(editor, { ...initial, align: 'center' }, new Set(['align']))
  expect(attrsAt(editor, 0)).toMatchObject({ spaceAfter: 0, spaceBefore: 150 })
  // a value the user sets to zero overrides the style instead of inheriting it
  const spaced = make([{ spaceAfter: 240, indentLeft: 720 }])
  spaced.commands.setTextSelection(2)
  const before = paragraphDraft(spaced)
  applyParagraphDraft(
    spaced,
    { ...before, spaceAfter: 0, indentLeft: 0, spaceBefore: 7.5 },
    new Set(['spaceAfter', 'indentLeft', 'spaceBefore']),
  )
  expect(attrsAt(spaced, 0)).toMatchObject({ spaceAfter: 0, indentLeft: 0, spaceBefore: 150 })
})
