// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { Block } from '@gladoffice/docx-engine'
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

it('the Paragraph dialog sets spacing in lines and shows it in lines again', () => {
  // docs-format-dialogs-ui.md, Indents in characters, spacing in lines
  const editor = make([{}])
  const draft = paragraphDraft(editor)
  expect(draft.spaceUnits).toEqual({ spaceBefore: 'pt', spaceAfter: 'pt' })
  const lines = {
    ...draft,
    spaceBefore: 0.5,
    spaceUnits: { spaceBefore: 'line', spaceAfter: 'pt' },
  } as const
  expect(applyParagraphDraft(editor, lines, new Set(['spaceBefore']))).toBe(true)
  expect(attrsAt(editor, 0)).toMatchObject({ spaceBefore: 120, paraUnits: { before: [50, 120] } })
  const again = paragraphDraft(editor)
  expect(again.spaceBefore).toBe(0.5)
  expect(again.spaceUnits.spaceBefore).toBe('line')
  // back to points: the twips change, so the line value no longer holds
  applyParagraphDraft(
    editor,
    { ...again, spaceBefore: 12, spaceUnits: { spaceBefore: 'pt', spaceAfter: 'pt' } },
    new Set(['spaceBefore']),
  )
  expect(paragraphDraft(editor).spaceUnits.spaceBefore).toBe('pt')
  expect(attrsAt(editor, 0).spaceBefore).toBe(240)
})

it('the Paragraph dialog shows the characters and lines of the file', () => {
  const format = {
    indentLeft: 210,
    indentFirstLine: 420,
    spaceBefore: 156,
    spaceAfter: 100,
    charIndents: { left: 100, firstLine: 200 },
    linesInForce: { before: 50 },
  }
  const blocks = [{ docxIndex: 4, type: 'paragraph', format }] as unknown as Block[]
  const { indentLeft, indentFirstLine, spaceBefore, spaceAfter } = format
  const attrs = { docxIndex: 4, indentLeft, indentFirstLine, spaceBefore, spaceAfter }
  const draft = paragraphDraft(make([attrs]), undefined, blocks)
  expect(draft.chars).toEqual({ indentLeft: 1, special: 2 })
  expect(draft).toMatchObject({ spaceBefore: 0.5, spaceAfter: 5 })
  expect(draft.spaceUnits).toEqual({ spaceBefore: 'line', spaceAfter: 'pt' })
  // set in points since
  const changed = make([{ ...attrs, indentFirstLine: 300, spaceBefore: 200 }])
  const later = paragraphDraft(changed, undefined, blocks)
  expect(later.chars).toEqual({ indentLeft: 1 })
  expect(later.spaceUnits.spaceBefore).toBe('pt')
})

it('a left edge in characters beside a hanging indent shows with the hanging in it', () => {
  // the first line starts 2 characters in, the others 4
  const format = {
    indentLeft: 840,
    indentFirstLine: -420,
    charIndents: { left: 200, hanging: 200 },
  }
  const shown = (over: object) => {
    const blocks = [{ docxIndex: 4, type: 'paragraph', format: { ...format, ...over } }]
    const { indentLeft, indentFirstLine } = blocks[0]!.format
    const editor = make([{ docxIndex: 4, indentLeft, indentFirstLine }])
    return paragraphDraft(editor, undefined, blocks as unknown as Block[]).chars
  }
  expect(shown({})).toEqual({ indentLeft: 4, special: 2 })
  // the first line at the margin: no characters to count from
  expect(shown({ indentLeft: 420, charIndents: { hanging: 200 } })).toEqual({ special: 2 })
})

it('the Paragraph dialog sets indents in characters and shows them in characters again', () => {
  const editor = make([{}])
  const draft = paragraphDraft(editor)
  expect(draft.chars).toEqual({})
  const chars = {
    ...draft,
    special: { special: 'hanging', by: 0 },
    chars: { indentLeft: 1, special: 2 },
  } as const
  expect(applyParagraphDraft(editor, chars, new Set(['indentLeft', 'special']))).toBe(true)
  // no host size: 11 pt characters
  expect(attrsAt(editor, 0)).toMatchObject({ indentLeft: 220, indentFirstLine: -440 })
  expect(paragraphDraft(editor).chars).toEqual({ indentLeft: 1, special: 2 })
})
