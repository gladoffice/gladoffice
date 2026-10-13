// SPDX-License-Identifier: Apache-2.0
// A deleted comment's body follows its anchor through Undo and Redo (review-actions.ts).
import { describe, expect, it } from 'vitest'
import type { CommentInfo } from '@gladoffice/docx-engine'
import { reconcileDeletedComments, type DeletedComment } from '../src/renderer/review-actions'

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
