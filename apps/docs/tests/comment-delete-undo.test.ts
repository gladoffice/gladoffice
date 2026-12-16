// SPDX-License-Identifier: Apache-2.0
// A deleted comment's body follows its anchor through Undo and Redo (review-actions.ts).
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import type { CommentInfo } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  addCommentAt,
  reconcileDeletedComments,
  type DeletedComment,
  type ReviewContext,
} from '../src/renderer/review-actions'

const c = (id: string, parentId?: string): CommentInfo =>
  ({
    id,
    author: 'A',
    date: '',
    text: `text ${id}`,
    ...(parentId ? { parentId } : {}),
  }) as CommentInfo

describe('reconcileDeletedComments', () => {
  const thread = [c('1'), c('2', '1'), c('3')]
  const deleted = new Map<string, DeletedComment>([
    ['1', { info: thread[0]!, index: 0 }],
    ['2', { info: thread[1]!, index: 1 }],
  ])

  it('brings a thread back at its place when its anchors return', () => {
    const after = reconcileDeletedComments([thread[2]!], deleted, new Set(['1', '2', '3']))
    expect(after?.map((x) => x.id)).toEqual(['1', '2', '3'])
  })

  it('takes it away again when its anchors go (Redo)', () => {
    const after = reconcileDeletedComments(thread, deleted, new Set(['3']))
    expect(after?.map((x) => x.id)).toEqual(['3'])
  })

  it('leaves comments that were never deleted alone, and reports no change', () => {
    expect(reconcileDeletedComments(thread, deleted, new Set(['1', '2', '3']))).toBeNull()
    // an unanchored comment that was never deleted stays listed
    expect(reconcileDeletedComments([c('9')], deleted, new Set())).toBeNull()
  })
})

describe('a new comment after a delete', () => {
  it('never takes the id of a deleted comment that Undo can bring back', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'alpha beta' }] }],
      },
    })
    let comments = [c('1')]
    const ctx = {
      editor,
      comments,
      deletedComments: new Map<string, DeletedComment>([['2', { info: c('2'), index: 1 }]]),
      setComments: (value: CommentInfo[] | ((prev: CommentInfo[]) => CommentInfo[])) => {
        comments = typeof value === 'function' ? value(comments) : value
      },
      setCommentsDirty: () => undefined,
      setStatus: () => undefined,
      dirtyRef: { current: false },
    } as unknown as ReviewContext
    expect(addCommentAt(ctx, { from: 1, to: 6 }, 'new', 'A')).toBe('3')
    expect(comments.map((x) => x.id)).toEqual(['1', '3'])
    editor.destroy()
  })
})
