// SPDX-License-Identifier: Apache-2.0
// The docs block ops read aliases as the CLI does (docs/spec/agent-editors.md, Op aliases and
// unknown fields): the in-app apply_ops and live_tab_execute run through executeOps.
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import { editorExtensions } from '../src/editor/extensions'
import { blocksToPmDoc } from '../src/editor/convert'
import { deletedBlockCount, executeOps } from '../src/ai/ops'

async function editorWith(html: string): Promise<Editor> {
  const parsed = await parseDocx(await buildBlankDocx())
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  editor.commands.setContent(html)
  return editor
}

it('the in-app docs apply accepts the same aliases', async () => {
  const editor = await editorWith('<h1>Title</h1><p>Body</p>')
  // another casing of the op name, nodeType heading, firstLineIndent for indentFirstLine
  const outcome = executeOps(editor, [
    { op: 'set_font', target: { nodeType: 'heading' }, bold: true },
    { op: 'setParagraphFormat', target: { nodeType: 'paragraph' }, firstLineIndent: 240 },
  ])
  // an unknown field or nodeType would reject the batch
  expect(outcome.ok, JSON.stringify(outcome)).toBe(true)
  expect(JSON.stringify(editor.getJSON())).toContain('"bold"')
  // a deletion under another casing is counted for the confirm
  expect(
    deletedBlockCount(editor, [{ op: 'delete_blocks', target: { blockIndexes: [0, 1] } }]),
  ).toBe(2)
  editor.destroy()
})
