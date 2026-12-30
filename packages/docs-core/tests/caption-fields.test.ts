// SPDX-License-Identifier: Apache-2.0
import { Editor } from '@tiptap/core'
import { beforeAll, expect, it } from 'vitest'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { executeOps } from '../src/ai/ops'
import { editorExtensions } from '../src/editor/extensions'

beforeAll(() => loadMoreOps())

const at = (index: number) => ({ blockIndexes: [index] })
const caption = (index: number, args = 'Figure') => ({
  op: 'insertField',
  target: at(index),
  type: 'SEQ',
  args,
})

it('insertField repeats and continues a restarted caption number', () => {
  const editor = new Editor({ extensions: editorExtensions, content: '<p>A</p><p>B</p><p>C</p>' })
  const result = executeOps(editor, [
    caption(0, 'Figure \\r 9'),
    caption(1, 'Figure \\c'),
    caption(2),
  ])
  expect(result.ok, result.error).toBe(true)
  expect(editor.state.doc.textContent).toBe('A9B9C10')
  editor.destroy()
})

it('updateFields refreshes a forward reference in the same pass as its caption', () => {
  const editor = new Editor({
    extensions: editorExtensions,
    content: '<p>See:</p><p>Figure:</p><p>Figure:</p>',
  })
  const result = executeOps(editor, [
    caption(2),
    { op: 'insertBookmark', target: at(2), name: 'Diagram' },
    { op: 'insertField', target: at(0), type: 'REF', args: 'Diagram' },
    caption(1, 'Figure \\r 9'),
  ])
  expect(result.ok, result.error).toBe(true)
  expect(executeOps(editor, [{ op: 'updateFields' }]).ok).toBe(true)
  expect(editor.state.doc.child(2).textContent).toBe('Figure:10')
  expect(editor.state.doc.child(0).textContent).toBe('See:Figure:10')
  editor.destroy()
})

it('updateFields uses the positions after earlier inserts in the batch', () => {
  const editor = new Editor({ extensions: editorExtensions, content: '<p>A</p><p>B</p>' })
  const result = executeOps(editor, [caption(1), caption(0), { op: 'updateFields' }])
  expect(result.ok, result.error).toBe(true)
  expect(editor.state.doc.textContent).toBe('A1B2')
  editor.destroy()
})

it('updateFields leaves a locked number, and a label counted by headings, as they are', () => {
  const field = (text: string, instr: string, attrs = {}) => ({
    type: 'docParagraph',
    content: [{ type: 'text', text, marks: [{ type: 'instrField', attrs: { instr, ...attrs } }] }],
  })
  const locked = '<w:r><w:fldChar w:fldCharType="begin" w:fldLock="1"/></w:r>'
  const editor = new Editor({
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        field('7', 'SEQ Figure', { code: locked }),
        field('7', 'SEQ Figure'),
        field('5', 'SEQ Table \\s 1'),
        field('6', 'SEQ Table'),
      ],
    },
  })
  expect(executeOps(editor, [{ op: 'updateFields' }]).ok).toBe(true)
  expect(editor.state.doc.content.content.map((node) => node.textContent)).toEqual([
    '7',
    '2',
    '5',
    '6',
  ])
  editor.destroy()
})
