// SPDX-License-Identifier: Apache-2.0
// A comment's or note's body follows its anchor (review-actions.ts, followAnchors).
import { afterEach, describe, expect, it } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import type { CommentInfo, NoteInfo } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  addCommentAt,
  deleteComment,
  deleteNote,
  followAnchors,
  type AwayBodies,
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
const n = (id: string): NoteInfo => ({ id, text: `note ${id}` })
const text = (value: string, ids?: string): JSONContent => ({
  type: 'text',
  text: value,
  ...(ids ? { marks: [{ type: 'comment', attrs: { ids } }] } : {}),
})
const ref = (id: string): JSONContent => ({
  type: 'docNoteRef',
  attrs: { kind: 'footnote', id, num: Number(id) },
})

const editors: Editor[] = []
afterEach(() => editors.splice(0).forEach((editor) => editor.destroy()))

/** an editor whose lists follow it, as the controller's do */
function review(content: JSONContent[], comments: CommentInfo[], footnotes: NoteInfo[] = []) {
  const awayBodies: AwayBodies = { comment: new Map(), footnote: new Map(), endnote: new Map() }
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph', content }] },
    onUpdate: ({ transaction }) => followAnchors(ctx, transaction.before, editor.state.doc),
  })
  editors.push(editor)
  const set =
    (key: 'comments' | 'footnotes' | 'endnotes') =>
    (next: unknown): void => {
      const lists = ctx as unknown as Record<string, unknown>
      lists[key] = typeof next === 'function' ? next(lists[key]) : next
    }
  const ctx = {
    editor,
    comments,
    footnotes,
    endnotes: [],
    awayBodies,
    setComments: set('comments'),
    setFootnotes: set('footnotes'),
    setEndnotes: set('endnotes'),
    setCommentsDirty: () => undefined,
    setNotesDirty: () => undefined,
    setStatus: () => undefined,
    dirtyRef: { current: false },
  } as unknown as ReviewContext & { awayBodies: AwayBodies }
  const ids = () => [ctx.comments, ctx.footnotes].map((list) => list.map(({ id }) => id).join(' '))
  return { editor, ctx, ids }
}

describe('the lists of comments and notes follow the document', () => {
  it('a thread leaves with its anchor, comes back at its place with Undo, and goes with Redo', () => {
    const { editor, ctx, ids } = review(
      [text('alpha', '1 2'), text(' and '), text('beta', '3')],
      [c('1'), c('2', '1'), c('3')],
    )
    deleteComment(ctx, '1')
    expect(ids()).toEqual(['3', ''])
    // a thread is one step
    editor.commands.undo()
    expect(ids()).toEqual(['1 2 3', ''])
    editor.commands.redo()
    expect(ids()).toEqual(['3', ''])
  })

  it('a comment or note goes with the text deleted around its mark', () => {
    const { editor, ids } = review(
      [text('alpha '), text('beta', '1'), ref('1'), text(' gamma')],
      [c('1')],
      [n('1')],
    )
    editor.commands.deleteRange({ from: 5, to: 13 })
    expect(ids()).toEqual(['', ''])
    editor.commands.undo()
    expect(ids()).toEqual(['1', '1'])
  })

  it('a comment without an anchor stays listed until it is deleted', () => {
    const { editor, ctx, ids } = review([text('alpha')], [c('9')], [n('9')])
    editor.commands.insertContentAt(1, 'more ')
    editor.commands.undo()
    expect(ids()).toEqual(['9', '9'])
    deleteComment(ctx, '9')
    deleteNote(ctx, 'footnote', '9')
    expect(ids()).toEqual(['', ''])
  })

  it('a new comment never takes the id of one that Undo can bring back', () => {
    const { ctx, ids } = review([text('alpha', '2'), text(' beta')], [c('1'), c('2')])
    deleteComment(ctx, '2')
    expect(addCommentAt(ctx, { from: 1, to: 6 }, 'new', 'A')).toBe('3')
    expect(ids()).toEqual(['1 3', ''])
  })

  it('a footnote deleted in the notes pane comes back with its reference and as last edited', () => {
    const { editor, ctx, ids } = review(
      [text('alpha'), ref('1'), text(' beta'), ref('2')],
      [],
      [n('1'), n('2')],
    )
    ctx.setFootnotes((list) =>
      list.map((note) => (note.id === '1' ? { ...note, text: 'new' } : note)),
    )
    deleteNote(ctx, 'footnote', '1')
    expect(ids()).toEqual(['', '2'])
    editor.commands.undo()
    expect(ctx.footnotes).toEqual([{ id: '1', text: 'new' }, n('2')])
    editor.commands.redo()
    expect(ids()).toEqual(['', '2'])
  })
})
