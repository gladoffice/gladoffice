// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it, vi } from 'vitest'
import { act, render } from './helpers/native-test-ui'
import { Editor } from '@tiptap/core'
import type { CommentInfo } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import CommentsPanel from '../src/web-svelte/CommentsPanel.svelte'
import { editComment, type ReviewContext } from '../src/renderer/review-actions'

// ---- editComment (review action) ----

function makeCtx(comments: CommentInfo[]): {
  ctx: ReviewContext
  state: { comments: CommentInfo[]; commentsDirty: boolean; dirty: boolean; status: string }
} {
  const state = { comments, commentsDirty: false, dirty: false, status: '' }
  const ctx = {
    editor: null,
    doc: null,
    dirtyRef: {
      get current() {
        return state.dirty
      },
      set current(v: boolean) {
        state.dirty = v
      },
    },
    setStatus: (s: string) => {
      state.status = s
    },
    setComments: (updater: unknown) => {
      state.comments = (updater as (prev: CommentInfo[]) => CommentInfo[])(state.comments)
    },
    setCommentsDirty: (v: boolean) => {
      state.commentsDirty = v
    },
  } as unknown as ReviewContext
  return { ctx, state }
}

setModuleLang('en')

describe('editComment', () => {
  const comments = (): CommentInfo[] => [
    { id: '1', author: 'Alice', date: '2026-01-01T00:00:00Z', text: 'first' },
    { id: '2', author: 'Bob', date: '2026-01-02T00:00:00Z', text: 'reply', parentId: '1' },
  ]

  it('replaces only the text, keeping author, date and thread structure', () => {
    const { ctx, state } = makeCtx(comments())
    editComment(ctx, '1', 'rewritten')
    expect(state.comments[0]).toEqual({
      id: '1',
      author: 'Alice',
      date: '2026-01-01T00:00:00Z',
      text: 'rewritten',
    })
    expect(state.comments[1]).toEqual(comments()[1])
    expect(state.commentsDirty).toBe(true)
    expect(state.dirty).toBe(true)
    expect(state.status).not.toBe('')
  })

  it('edits a reply without touching its parent', () => {
    const { ctx, state } = makeCtx(comments())
    editComment(ctx, '2', 'better reply')
    expect(state.comments[0]).toEqual(comments()[0])
    expect(state.comments[1]).toMatchObject({ id: '2', parentId: '1', text: 'better reply' })
  })
})

// ---- CommentsPanel edit flow ----

function makeEditor(): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'hello' }] }],
    },
  })
}

const noop = () => {}

describe('CommentsPanel editing', () => {
  it('opens a prefilled composer from the pencil and submits the new text', () => {
    const editor = makeEditor()
    const onEdit = vi.fn()
    const { unmount, container } = render(CommentsPanel, {
      comments: [{ id: 'c1', author: 'A', text: 'old text', done: false }] as CommentInfo[],
      docNode: editor.state.doc,
      composing: false,
      onSubmitNew: noop,
      onReply: noop,
      onEdit,
      onResolve: noop,
      onCancelNew: noop,
      onDelete: noop,
      onClose: noop,
      lang: 'en',
    })

    const pencil = container.querySelector<HTMLElement>('.comment-card-edit')!
    act(() => pencil.click())

    const textarea = container.querySelector<HTMLTextAreaElement>(
      '.comment-reply-compose textarea',
    )!
    expect(textarea.value).toBe('old text')

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(textarea, 'new text')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const save = [...container.querySelectorAll<HTMLButtonElement>('button.primary')].find(
      (b) => !b.disabled,
    )!
    act(() => save.click())

    expect(onEdit).toHaveBeenCalledWith('c1', 'new text')
    // the composer closes back to the plain card
    expect(container.querySelector('.comment-reply-compose')).toBeNull()

    void unmount()
    container.remove()
    editor.destroy()
  })

  it('shows when a comment was written on the clock of its reader', () => {
    const editor = makeEditor()
    const zone = process.env.TZ
    const shown = (TZ: string) => {
      process.env.TZ = TZ
      const written = { author: 'A', text: 'note', date: '2021-05-20T10:57:00Z' }
      const { unmount, container } = render(CommentsPanel, {
        comments: [
          { ...written, id: 'c1', dateUtc: '2021-05-20T02:57:00Z' },
          { ...written, id: 'c2' },
        ] as CommentInfo[],
        docNode: editor.state.doc,
        composing: false,
        onSubmitNew: noop,
        onReply: noop,
        onEdit: noop,
        onResolve: noop,
        onCancelNew: noop,
        onDelete: noop,
        onClose: noop,
        lang: 'de',
      })
      const dates = [...container.querySelectorAll('.comment-date')].map((el) => el.textContent)
      void unmount()
      container.remove()
      return dates
    }
    try {
      expect(shown('Asia/Shanghai')).toEqual(['20.05.2021, 10:57', '20.05.2021, 10:57'])
      expect(shown('America/New_York')).toEqual(['19.05.2021, 22:57', '20.05.2021, 10:57'])
    } finally {
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
      editor.destroy()
    }
  })

  it('shows comment dates in the UI language', () => {
    const editor = makeEditor()
    const date = '2026-01-02T03:04:00Z'
    const { unmount, container } = render(CommentsPanel, {
      comments: [{ id: 'c1', author: 'A', text: 'note', date }] as CommentInfo[],
      docNode: editor.state.doc,
      composing: false,
      onSubmitNew: noop,
      onReply: noop,
      onEdit: noop,
      onResolve: noop,
      onCancelNew: noop,
      onDelete: noop,
      onClose: noop,
      lang: 'de',
    })
    expect(container.querySelector('.comment-date')!.textContent).toBe('02.01.2026, 03:04')
    void unmount()
    container.remove()
    editor.destroy()
  })

  const mountOne = (handlers: {
    onEdit?: (id: string, text: string) => void
    onResolve?: (id: string, done: boolean) => void
  }) => {
    const editor = makeEditor()
    const mounted = render(CommentsPanel, {
      comments: [{ id: 'c1', author: 'A', text: 'old text', done: false }] as CommentInfo[],
      docNode: editor.state.doc,
      composing: false,
      onSubmitNew: noop,
      onReply: noop,
      onEdit: handlers.onEdit ?? noop,
      onResolve: handlers.onResolve ?? noop,
      onCancelNew: noop,
      onDelete: noop,
      onClose: noop,
      lang: 'en',
    })
    return { editor, ...mounted }
  }

  const typeInto = (textarea: HTMLTextAreaElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    setter.call(textarea, value)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  }

  it('second pencil click cancels the edit instead of resetting the draft', () => {
    const onEdit = vi.fn()
    const { editor, unmount, container } = mountOne({ onEdit })
    const pencil = () => container.querySelector<HTMLElement>('.comment-card-edit')!
    act(() => pencil().click())
    const textarea = container.querySelector<HTMLTextAreaElement>(
      '.comment-reply-compose textarea',
    )!
    act(() => typeInto(textarea, 'half-typed'))

    act(() => pencil().click())
    // the composer is gone, nothing was submitted
    expect(container.querySelector('.comment-reply-compose')).toBeNull()
    expect(onEdit).not.toHaveBeenCalled()

    void unmount()
    container.remove()
    editor.destroy()
  })

  it('resolving a thread mid-edit commits the draft instead of dropping it', () => {
    const onEdit = vi.fn()
    const onResolve = vi.fn()
    const { editor, unmount, container } = mountOne({ onEdit, onResolve })
    act(() => container.querySelector<HTMLElement>('.comment-card-edit')!.click())
    const textarea = container.querySelector<HTMLTextAreaElement>(
      '.comment-reply-compose textarea',
    )!
    act(() => typeInto(textarea, 'typed but not saved'))

    const resolveBtn = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === 'Resolve',
    )!
    act(() => resolveBtn.click())

    expect(onEdit).toHaveBeenCalledWith('c1', 'typed but not saved')
    expect(onResolve).toHaveBeenCalledWith('c1', true)

    void unmount()
    container.remove()
    editor.destroy()
  })
})
