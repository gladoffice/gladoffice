// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import { undoDepth, redoDepth } from '@tiptap/pm/history'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { insertBlankPageAt } from '../src/renderer/insert-actions'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  vi.restoreAllMocks()
})
function create(content: JSONContent[]) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content },
  })
  editors.push(editor)
  return editor
}
function paragraph(text: string, attrs: Record<string, unknown> = {}): JSONContent {
  return {
    type: 'docParagraph',
    attrs,
    content: [{ type: 'text', text, marks: [{ type: 'bold' }] }],
  }
}
function blocks(editor: Editor) {
  return editor.state.doc.content.content.map((node) => ({
    type: node.type.name,
    text: node.textContent,
    pageBreakBefore: node.attrs.pageBreakBefore === true,
  }))
}
function oneUndoAndRedo(editor: Editor, original: JSONContent, beforeSelection: unknown) {
  const inserted = editor.getJSON(),
    blankSelection = editor.state.selection.toJSON()
  expect(undoDepth(editor.state)).toBe(1)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(original)
  expect(editor.state.selection.toJSON()).toEqual(beforeSelection)
  expect(undoDepth(editor.state)).toBe(0)
  expect(redoDepth(editor.state)).toBe(1)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.getJSON()).toEqual(inserted)
  expect(editor.state.selection.toJSON()).toEqual(blankSelection)
  expect(undoDepth(editor.state)).toBe(1)
  expect(redoDepth(editor.state)).toBe(0)
}

it('Docs Blank Page splits content around an empty page with two page boundaries and one undo', () => {
  const editor = create([paragraph('BeforeAfter', { align: 'center', indentRight: 720 })])
  editor.commands.setTextSelection(7)
  const original = editor.getJSON(),
    selection = editor.state.selection.toJSON()
  insertBlankPageAt(editor)
  expect(blocks(editor)).toEqual([
    { type: 'docParagraph', text: 'Before', pageBreakBefore: false },
    { type: 'docParagraph', text: '', pageBreakBefore: true },
    { type: 'docParagraph', text: 'After', pageBreakBefore: true },
  ])
  for (const index of [0, 2]) {
    expect(editor.state.doc.child(index).attrs).toMatchObject({ align: 'center', indentRight: 720 })
    expect(editor.state.doc.child(index).firstChild?.marks.map((mark) => mark.type.name)).toEqual([
      'bold',
    ])
  }
  expect(editor.state.selection.empty).toBe(true)
  expect(editor.state.selection.from).toBe(9)
  expect(editor.state.selection.$from.parent).toBe(editor.state.doc.child(1))
  oneUndoAndRedo(editor, original, selection)
})

it.each([false, true])(
  'Docs Blank Page preserves following paragraph attributes and an existing page boundary: %s',
  (existing) => {
    const editor = create([
      paragraph('Before'),
      paragraph('After', { pageBreakBefore: existing, align: 'right', shadingFill: '123456' }),
    ])
    editor.commands.setTextSelection(7)
    const original = editor.getJSON(),
      selection = editor.state.selection.toJSON()
    insertBlankPageAt(editor)
    expect(blocks(editor)).toEqual([
      { type: 'docParagraph', text: 'Before', pageBreakBefore: false },
      { type: 'docParagraph', text: '', pageBreakBefore: true },
      { type: 'docParagraph', text: 'After', pageBreakBefore: true },
    ])
    expect(editor.state.doc.child(2).attrs).toMatchObject({ align: 'right', shadingFill: '123456' })
    expect(editor.state.doc.child(2).firstChild?.marks.map((mark) => mark.type.name)).toEqual([
      'bold',
    ])
    expect(editor.state.selection.from).toBe(9)
    oneUndoAndRedo(editor, original, selection)
  },
)

it('Docs Blank Page places a second boundary before a following table without changing it', () => {
  const editor = create([
    paragraph('Before'),
    {
      type: 'docTable',
      content: [
        {
          type: 'docTableRow',
          content: [{ type: 'docTableCell', content: [paragraph('Cell text')] }],
        },
      ],
    },
    paragraph('After'),
  ])
  const table = editor.state.doc.child(1)
  editor.commands.setTextSelection(7)
  const original = editor.getJSON(),
    selection = editor.state.selection.toJSON()
  insertBlankPageAt(editor)
  expect(blocks(editor)).toEqual([
    { type: 'docParagraph', text: 'Before', pageBreakBefore: false },
    { type: 'docParagraph', text: '', pageBreakBefore: true },
    { type: 'docParagraph', text: '', pageBreakBefore: true },
    { type: 'docTable', text: 'Cell text', pageBreakBefore: false },
    { type: 'docParagraph', text: 'After', pageBreakBefore: false },
  ])
  expect(editor.state.doc.child(3).eq(table)).toBe(true)
  expect(editor.state.selection.from).toBe(9)
  expect(editor.state.selection.$from.parent).toBe(editor.state.doc.child(1))
  oneUndoAndRedo(editor, original, selection)
})

it('Docs Blank Page appends one final empty page without a third page', () => {
  const editor = create([paragraph('Before')])
  editor.commands.setTextSelection(7)
  const original = editor.getJSON(),
    selection = editor.state.selection.toJSON()
  insertBlankPageAt(editor)
  expect(blocks(editor)).toEqual([
    { type: 'docParagraph', text: 'Before', pageBreakBefore: false },
    { type: 'docParagraph', text: '', pageBreakBefore: true },
  ])
  expect(editor.state.doc.firstChild?.toJSON()).toEqual(original.content![0])
  expect(editor.state.selection.from).toBe(9)
  expect(editor.state.selection.$from.parent).toBe(editor.state.doc.lastChild)
  oneUndoAndRedo(editor, original, selection)
})

it.each(['read-only', 'destroyed'] as const)(
  'Docs Blank Page helper ignores read-only and destroyed editors: %s',
  (guard) => {
    const editor = create([paragraph('Untouched')]),
      original = editor.getJSON()
    if (guard === 'read-only') editor.setEditable(false)
    else editor.destroy()
    const chain = vi.spyOn(editor, 'chain')
    insertBlankPageAt(editor)
    expect(chain).not.toHaveBeenCalled()
    expect(editor.getJSON()).toEqual(original)
    expect(undoDepth(editor.state)).toBe(0)
  },
)
