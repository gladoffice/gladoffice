// SPDX-License-Identifier: Apache-2.0
// The ops whose code loads on use answer to their aliases on first use too
// (docs/spec/agent-editors.md, Op aliases): no guide read first, the module not loaded.
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { needsMoreOps } from '../src/ai/more-op-catalog'
import { opNames, opSignatures } from '../src/ai/ops'
import { executeTool } from '../src/ai/tools'

const context = { bullet: null, ordered: null }

// first, before another test has loaded the code: the first open holds the names only
it('insertField, insertBookmark and updateFields are listed at once and load with their first apply_ops', async () => {
  const names = ['insertField', 'insertBookmark', 'updateFields']
  expect(opNames()).toEqual(expect.arrayContaining(names))
  expect(needsMoreOps(names.map((op) => ({ op })))).toBe(true)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>Figure</p>',
  })
  const outcome = await executeTool(
    editor,
    {
      id: 't0',
      name: 'apply_ops',
      input: {
        ops: [
          { op: 'insertField', target: { blockIndexes: [0] }, type: 'SEQ', args: 'Figure' },
          { op: 'insertBookmark', target: { blockIndexes: [0] }, name: 'fig' },
          { op: 'updateFields' },
        ],
      },
    },
    context,
  )
  expect(outcome.isError, outcome.output).toBeFalsy()
  expect(editor.state.doc.textContent).toBe('Figure1')
  expect(opSignatures().join('\n')).toContain('{ op: "insertField", target, type: "SEQ"')
  editor.destroy()
})

it('a first apply_ops with find_replace loads its code and runs', async () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>teh cat</p>',
  })
  const outcome = await executeTool(
    editor,
    {
      id: 't1',
      name: 'apply_ops',
      input: { ops: [{ op: 'find_replace', find: 'teh', replace: 'the' }] },
    },
    context,
  )
  expect(outcome.isError, outcome.output).toBeFalsy()
  expect(editor.state.doc.textContent).toBe('the cat')
  editor.destroy()
})
