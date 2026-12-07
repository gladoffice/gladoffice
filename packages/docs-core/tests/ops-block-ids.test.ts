// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, Docs block ids: ops take { id } (a block's w14:paraId) as a
// target, resolved through OpContext.paraIdOf against the document as earlier ops left it.
import { beforeAll, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { executeOps, deletedBlockCount } from '../src/ai/ops'
import { blockIds } from '../src/ai/block-ids'
import { loadMoreOps } from '../src/ai/more-op-catalog'

beforeAll(() => loadMoreOps())

const IDS: Record<number, string> = { 0: '1A2B3C4D', 1: '2B3C4D5E', 2: '3C4D5E6F' }
const paraIdOf = (docxIndex: number) => IDS[docxIndex]

function editorWith(texts: string[]): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent({
    type: 'doc',
    content: texts.map((t, i) => ({
      type: 'docParagraph',
      attrs: { docxIndex: i },
      content: [{ type: 'text', text: t }],
    })),
  } as never)
  return editor
}

const texts = (editor: Editor) => {
  const out: string[] = []
  editor.state.doc.forEach((n) => out.push(n.textContent))
  return out
}

it('matches a target by id through OpContext.paraIdOf', () => {
  const editor = editorWith(['one', 'two', 'three'])
  expect(blockIds(editor.state.doc, paraIdOf)).toEqual(['1A2B3C4D', '2B3C4D5E', '3C4D5E6F'])
  // deleting block 0 moves "three" to index 1; its id still finds it (lower case too)
  const outcome = executeOps(
    editor,
    [
      { op: 'deleteBlocks', target: { blockIndexes: [0] } },
      { op: 'findReplace', find: 'three', replace: 'THREE', target: { id: '3c4d5e6f' } },
      { op: 'setFont', target: { id: ['2B3C4D5E'] }, bold: true },
    ],
    { paraIdOf },
  )
  expect(outcome.ok, JSON.stringify(outcome)).toBe(true)
  expect(texts(editor)).toEqual(['two', 'THREE'])
  expect(JSON.stringify(editor.state.doc.child(0).toJSON())).toContain('"bold"')
  expect(JSON.stringify(editor.state.doc.child(1).toJSON())).not.toContain('"bold"')
  expect(
    deletedBlockCount(editor, [{ op: 'deleteBlocks', target: { id: '2B3C4D5E' } }], paraIdOf),
  ).toBe(1)
  editor.destroy()
})

it('an id target without paraIdOf is refused', () => {
  const editor = editorWith(['one'])
  const none = executeOps(editor, [{ op: 'setFont', target: { id: '1A2B3C4D' }, bold: true }])
  expect(none.ok).toBe(false)
  expect(none.error).toContain('blockIndexes')
  const unknown = executeOps(editor, [{ op: 'setFont', target: { id: '0000ABCD' }, bold: true }], {
    paraIdOf,
  })
  expect(unknown.ok).toBe(false)
  expect(unknown.error).toContain('no block has id "0000ABCD"')
  const malformed = executeOps(editor, [{ op: 'setFont', target: { id: 'xyz' }, bold: true }], {
    paraIdOf,
  })
  expect(malformed.ok).toBe(false)
  expect(malformed.error).toContain('8 hex digits')
  editor.destroy()
})

it('two blocks from one paragraph give its id to the first only', () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent({
    type: 'doc',
    content: ['sec', 'ond'].map((t) => ({
      type: 'docParagraph',
      attrs: { docxIndex: 1 },
      content: [{ type: 'text', text: t }],
    })),
  } as never)
  expect(blockIds(editor.state.doc, paraIdOf)).toEqual(['2B3C4D5E', undefined])
  editor.destroy()
})
