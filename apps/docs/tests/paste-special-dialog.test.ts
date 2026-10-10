// SPDX-License-Identifier: Apache-2.0
import { mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { expect, it, vi } from 'vitest'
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
    editor.setEditable(false)
    await tick()
    target.querySelector<HTMLButtonElement>('.primary')!.click()
    expect(editor.getText()).toBe('Original')
    expect(onClose).not.toHaveBeenCalled()
  } finally {
    await unmount(component)
    editor.destroy()
    target.remove()
    vi.unstubAllGlobals()
  }
})
