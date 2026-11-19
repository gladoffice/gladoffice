// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection, setCellAttr } from '@tiptap/pm/tables'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { saveEditorDocx } from './helpers/save-editor'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import {
  createTableRibbonActions,
  setTableRowHeight,
  setTableColumnWidth,
} from '../src/renderer/table-ribbon-actions'

const editors: Editor[] = []
afterEach(() => {
  setActiveSubEditor(null)
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  document.body.replaceChildren()
})
function makeEditor() {
  const paragraph = (text: string): JSONContent => ({
    type: 'docParagraph',
    content: [{ type: 'text', text }],
  })
  const table = {
    type: 'docTable',
    content: [0, 1].map((r) => ({
      type: 'docTableRow',
      content: [0, 1].map((c) => ({
        type: 'docTableCell',
        attrs: { colwidth: [100] },
        content: [paragraph(`${r}${c}`)],
      })),
    })),
  }
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: { type: 'doc', content: [table, paragraph('Gap'), table] },
  })
  editors.push(editor)
  editor.commands.setTextSelection(4)
  return editor
}
function setup() {
  let editor = makeEditor(),
    allowed = true,
    key = {}
  const actions = createTableRibbonActions(
    () => editor,
    () => allowed,
    () => key,
  )
  return {
    actions,
    get editor() {
      return editor
    },
    permission: () => {
      allowed = false
    },
    replaceKey: () => {
      key = {}
    },
    replaceEditor: () => {
      editor = makeEditor()
    },
  }
}
it('Table ribbon commands normalize a selected table and isolate undo', () => {
  const { editor, actions } = setup()
  editor.commands.insertContent('x')
  const before = editor.state.doc.toJSON()
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
  expect(actions.run(setCellAttr('fill', 'C00000'))).toBe(true)
  expect(editor.state.selection).toBeInstanceOf(CellSelection)
  const fills: unknown[] = []
  editor.state.doc.child(0).descendants((node) => {
    if (node.type.name === 'docTableCell') fills.push(node.attrs.fill)
  })
  expect(fills).toEqual(['C00000', 'C00000', 'C00000', 'C00000'])
  editor.commands.undo()
  expect(editor.state.doc.toJSON()).toEqual(before)
  editor.commands.undo()
  expect(editor.state.doc.textContent).not.toContain('x')
})
it('Table ribbon commands reject changed documents, selections, permission and lifecycle', () => {
  for (const change of [
    'key',
    'owner',
    'selection',
    'document',
    'permission',
    'readonly',
    'destroy',
    'textbox',
  ] as const) {
    const view = setup(),
      editor = view.editor,
      target = view.actions.capture()!
    if (change === 'key') view.replaceKey()
    if (change === 'owner') view.replaceEditor()
    if (change === 'selection')
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 10)))
    if (change === 'document') editor.commands.insertContent('changed')
    if (change === 'permission') view.permission()
    if (change === 'readonly') editor.setEditable(false)
    if (change === 'destroy') editor.destroy()
    if (change === 'textbox') setActiveSubEditor(makeEditor())
    const command = vi.fn(() => true)
    expect(view.actions.run(command, target)).toBe(false)
    expect(command).not.toHaveBeenCalled()
    setActiveSubEditor(null)
  }
})
it('Table ribbon dimensions clamp selected rows and columns without changing other cells', () => {
  const { editor, actions } = setup()
  actions.run(setTableRowHeight(2000, 1200))
  expect(editor.state.doc.child(0).child(0).attrs.heightTwips).toBe(1200)
  expect(editor.state.doc.child(0).child(1).attrs.heightTwips).toBeNull()
  actions.run(setTableRowHeight(null, 1200))
  expect(editor.state.doc.child(0).child(0).attrs.heightTwips).toBeNull()
  actions.run(setTableColumnWidth(1800, 600))
  expect(editor.state.doc.child(0).child(0).child(0).attrs.colwidth).toEqual([120])
  expect(editor.state.doc.child(0).child(1).child(0).attrs.colwidth).toEqual([120])
  expect(editor.state.doc.child(0).child(0).child(1).attrs.colwidth).toEqual([100])
  const before = editor.state.doc
  expect(actions.run(setTableColumnWidth(0, 600))).toBe(false)
  expect(editor.state.doc).toBe(before)
})
it('Table ribbon column width 1.5 in saves w:gridCol and w:tcW 2160 and undo restores the old width', async () => {
  const { editor, actions } = setup()
  const before = editor.state.doc.toJSON()
  // the ribbon field parses "1.5 in" to 2160 twips and runs this command (TableLayout.svelte)
  expect(actions.run(setTableColumnWidth(2160, 600))).toBe(true)
  expect(editor.state.doc.child(0).child(0).child(0).attrs.colwidth).toEqual([144])
  expect(editor.state.doc.child(0).child(1).child(0).attrs.colwidth).toEqual([144])
  expect(editor.state.doc.child(0).child(0).child(1).attrs.colwidth).toEqual([100])
  const xml = (await savedTables(editor))[0]!
  expect(xml.match(/<w:gridCol w:w="\d+"\/>/g)).toEqual([
    '<w:gridCol w:w="2160"/>',
    '<w:gridCol w:w="1500"/>',
  ])
  const rows = xml.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g)!
  expect(rows).toHaveLength(2)
  for (const row of rows)
    expect(row.match(/<w:tcW [^>]*\/>/g)).toEqual([
      '<w:tcW w:w="2160" w:type="dxa"/>',
      '<w:tcW w:w="1500" w:type="dxa"/>',
    ])
  // the second table was not touched
  expect((await savedTables(editor))[1]).not.toContain('2160')
  editor.commands.undo()
  expect(editor.state.doc.toJSON()).toEqual(before)
  expect((await savedTables(editor))[0]).not.toContain('2160')
})
/** the tables of the editor saved the way the app saves it */
const savedTables = async (editor: Editor) => (await saveEditorDocx(editor)).tables
