// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import EditorSurface from '../src/web-svelte/EditorSurface.svelte'

it('Docs supplied editor surface retains editor identity across mounting', async () => {
  const editor = new Editor({
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }] },
  })
  const target = document.body.appendChild(document.createElement('div'))
  const destroyed = vi.fn()
  editor.on('destroy', destroyed)
  const instance = mount(EditorSurface, { target, props: { editor } })
  flushSync()
  expect(target.querySelector('.docs-editor-surface .ProseMirror')).toBe(editor.view.dom)
  editor.commands.insertContent('Borrowed editor')
  expect(target.textContent).toContain('Borrowed editor')
  await unmount(instance)
  expect(destroyed).not.toHaveBeenCalled()
  editor.mount(target)
  expect(editor.isDestroyed).toBe(false)
  expect(editor.getText()).toContain('Borrowed editor')
  editor.destroy()
  target.remove()
})
