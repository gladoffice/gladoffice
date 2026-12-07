// SPDX-License-Identifier: Apache-2.0
// edit_comment and resolve_comment reopen (docs/spec/docs-shared-agent.md, Comments): the
// comments pane's Edit and Reopen through the host's comments store.
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import type { CommentInfo } from '@gladoffice/docx-engine'
import { editorExtensions } from '../src/editor/extensions'
import { executeTool, type AiCommentsAccess } from '../src/ai/tools'

/** a comments store as the hosts keep it: a thread of a resolved comment and its reply */
function store(): { readonly list: CommentInfo[]; access: AiCommentsAccess } {
  let list: CommentInfo[] = [
    { id: '1', author: 'Ana', date: '', text: 'Check the figure.', done: true },
    { id: '2', author: 'Bo', date: '', text: 'Agreed.', parentId: '1', done: true },
  ]
  const access: AiCommentsAccess = {
    list: () => list,
    reply: () => false,
    resolve(id, done = true) {
      if (!list.some((c) => c.id === id)) return false
      list = list.map((c) => (c.id === id || c.parentId === id ? { ...c, done } : c))
      return true
    },
    edit(id, text) {
      if (!list.some((c) => c.id === id)) return false
      list = list.map((c) => (c.id === id ? { ...c, text } : c))
      return true
    },
  }
  return {
    get list() {
      return list
    },
    access,
  }
}

const call = (editor: Editor, comments: AiCommentsAccess, name: string, input: object) =>
  executeTool(
    editor,
    { id: 'c', name, input: input as Record<string, unknown> },
    { bullet: null, ordered: null },
    undefined,
    undefined,
    null,
    comments,
  ) as Awaited<ReturnType<typeof executeTool>>

it('edit_comment rewrites a comment and resolve_comment reopen opens the thread again', () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>Text.</p>',
  })
  const comments = store()
  const edited = call(editor, comments.access, 'edit_comment', {
    id: '2',
    text: ' Agreed, fixed. ',
  })
  expect(edited.isError).toBeFalsy()
  expect(comments.list.find((c) => c.id === '2')!.text).toBe('Agreed, fixed.')
  const reopened = call(editor, comments.access, 'resolve_comment', { id: '2', reopen: true })
  expect(reopened.isError, reopened.output).toBeFalsy()
  expect(comments.list.every((c) => !c.done)).toBe(true)
  expect(call(editor, comments.access, 'edit_comment', { id: '9', text: 'x' }).isError).toBe(true)
  expect(call(editor, comments.access, 'edit_comment', { id: '1', text: ' ' }).isError).toBe(true)
  editor.destroy()
})
