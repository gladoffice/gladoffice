// SPDX-License-Identifier: Apache-2.0
import { mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { expect, it, vi } from 'vitest'
import type { ClipboardPayload } from '@gladoffice/docs-core/editor/paste-actions'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import PasteSpecial from '../src/web-svelte/PasteSpecial.svelte'
import { mockClipboard } from './helpers/clipboard'

it('Docs Paste Special rejects confirmation after the editor becomes read-only', async () => {
  mockClipboard(async () => ({ html: '', text: 'Clipboard replacement', image: null }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Original' }] }],
    },
  })
  editor.commands.selectAll()
  const target = document.body.appendChild(document.createElement('div'))
  const onClose = vi.fn()
  const component = mount(PasteSpecial, { target, props: { editor, onClose, lang: 'en' } })
  try {
    await vi.waitFor(() => expect(target.querySelector('input')).not.toBeNull())
    expect(document.activeElement).toBe(target.querySelector('input:checked'))
    editor.setEditable(false)
    await tick()
    target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click()
    expect(editor.getText()).toBe('Original')
    expect(onClose).not.toHaveBeenCalled()
  } finally {
    await unmount(component)
    editor.destroy()
    target.remove()
    vi.unstubAllGlobals()
  }
})

it.each(['denied', 'pending'] as const)(
  'Docs Paste Special accepts a keyboard paste when clipboard access is %s',
  async (access) => {
    let finish!: (payload: ClipboardPayload) => void
    mockClipboard(async () => {
      if (access === 'denied') throw new DOMException('Denied', 'NotAllowedError')
      return new Promise<ClipboardPayload>((resolve) => {
        finish = resolve
      })
    })
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Original' }] }],
      },
    })
    editor.commands.selectAll()
    const target = document.body.appendChild(document.createElement('div'))
    const onClose = vi.fn()
    const component = mount(PasteSpecial, { target, props: { editor, onClose, lang: 'en' } })
    try {
      await vi.waitFor(() => expect(target.querySelector('textarea')).not.toBeNull())
      expect(target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.disabled).toBe(
        true,
      )
      const data = new DataTransfer()
      data.setData('text/plain', 'Keyboard replacement')
      Object.defineProperty(data, 'files', { value: [] })
      target
        .querySelector('textarea')!
        .dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        )
      await tick()
      if (access === 'pending') {
        finish({ html: '', text: 'Stale clipboard', image: null })
        await new Promise((resolve) => setTimeout(resolve, 0))
        await tick()
      }
      expect(editor.getText()).toBe('Original')
      target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click()
      expect(editor.getText()).toBe('Keyboard replacement')
      expect(onClose).toHaveBeenCalledOnce()
      editor.commands.undo()
      expect(editor.getText()).toBe('Original')
    } finally {
      await unmount(component)
      editor.destroy()
      target.remove()
      vi.unstubAllGlobals()
    }
  },
)
