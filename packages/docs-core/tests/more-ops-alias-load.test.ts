// SPDX-License-Identifier: Apache-2.0
// The ops whose code loads on use answer to their aliases on first use too
// (docs/spec/agent-editors.md, Op aliases): no guide read first, the module not loaded.
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { executeTool } from '../src/ai/tools'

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
    { bullet: null, ordered: null },
  )
  expect(outcome.isError, outcome.output).toBeFalsy()
  expect(editor.state.doc.textContent).toBe('the cat')
  editor.destroy()
})
