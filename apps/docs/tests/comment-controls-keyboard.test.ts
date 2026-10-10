// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: test comment keyboard activation directly in Svelte.
import { describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { CommentInfo } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import CommentsPanel from '../src/web-svelte/CommentsPanel.svelte'
import { act, render } from './helpers/native-test-ui'

setModuleLang('en')

const noop = () => {}

function mount(onDelete = noop) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'hello' }] }],
    },
  })
  const view = render(CommentsPanel, {
    lang: 'en',
    comments: [
      { id: 'c1', author: 'A', text: 'thread', done: false },
      { id: 'r1', author: 'B', text: 'reply', parentId: 'c1' },
    ] as CommentInfo[],
    docNode: editor.state.doc,
    composing: false,
    onSubmitNew: noop,
    onReply: noop,
    onEdit: noop,
    onResolve: noop,
    onCancelNew: noop,
    onDelete,
    onClose: noop,
  })
  return {
    ...view,
    unmount: async () => {
      await view.unmount()
      editor.destroy()
    },
  }
}

const press = (el: HTMLElement, key: string) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })

describe('comment controls keyboard activation', () => {
  it('Enter on the reply pencil opens the editor', () => {
    const { unmount, container } = mount()
    const pencil = container.querySelector<HTMLElement>('.comment-reply .comment-card-edit')!
    press(pencil, 'Enter')
    expect(container.querySelector('.comment-reply textarea')).not.toBeNull()
    void unmount()
  })

  it('Space on the reply trash deletes the reply', () => {
    const onDelete = vi.fn()
    const { unmount, container } = mount(onDelete)
    press(container.querySelector<HTMLElement>('.comment-reply .comment-card-del')!, ' ')
    expect(onDelete).toHaveBeenCalledWith('r1')
    void unmount()
  })

  it('Space on the thread trash deletes the thread', () => {
    const onDelete = vi.fn()
    const { unmount, container } = mount(onDelete)
    press(container.querySelector<HTMLElement>('.comment-card .comment-card-del')!, ' ')
    expect(onDelete).toHaveBeenCalledWith('c1')
    void unmount()
  })
})
