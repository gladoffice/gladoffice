// SPDX-License-Identifier: Apache-2.0
// The assistant's index tools (docs/spec/docs-shared-agent.md, References): Mark Entry and
// Insert Index as mark_index_entry and insert_index, the ribbon's own commands.
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import {
  executeReferenceTool,
  REFERENCE_TOOLS,
  type ReferenceStores,
} from '../src/ai/reference-tools'

const tool = (name: string) => REFERENCE_TOOLS.find((t) => t.name === name)!
const stores: ReferenceStores = {
  doc: null,
  sources: [],
  setSources() {},
  setSourcesDirty() {},
}

it('mark_index_entry marks terms and insert_index lists them sorted', () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>Tidal output rises.</p><p>End.</p>',
  })
  editor.commands.setTextSelection(6)
  const marked = executeReferenceTool(editor, tool('mark_index_entry'), { term: ' tides ' }, stores)
  expect(marked.isError).toBeFalsy()
  const second = executeReferenceTool(editor, tool('mark_index_entry'), { term: 'output' }, stores)
  expect(second.isError).toBeFalsy()
  const terms: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docXeMark') terms.push(String(node.attrs.term))
  })
  expect(terms.sort()).toEqual(['output', 'tides'])
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  const index = executeReferenceTool(editor, tool('insert_index'), {}, stores)
  expect(index.isError).toBeFalsy()
  const lines: string[] = []
  editor.state.doc.forEach((node) => {
    if (node.attrs.fieldDisplay) lines.push(String(node.attrs.fieldDisplay.left))
  })
  expect(lines).toEqual(['output', 'tides'])
  editor.destroy()
})

it('mark_index_entry needs a term and insert_index needs marked terms', () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>Text.</p>',
  })
  const before = editor.state.doc
  expect(
    executeReferenceTool(editor, tool('mark_index_entry'), { term: ' ' }, stores).isError,
  ).toBe(true)
  expect(executeReferenceTool(editor, tool('insert_index'), {}, stores).isError).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
  editor.destroy()
})
