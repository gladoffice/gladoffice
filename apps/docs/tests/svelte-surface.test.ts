// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { docsHost } from '@gladoffice/docs-core/host'
import EditorSurface from '../src/web-svelte/EditorSurface.svelte'

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of cleanup.splice(0)) await dispose()
})

function surface() {
  const target = document.body.appendChild(document.createElement('div'))
  const host = { copyImageToClipboard: vi.fn(async () => true) }
  let editor!: Editor
  const instance = mount(EditorSurface, {
    target,
    props: {
      host,
      options: {
        content: {
          type: 'doc',
          content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Original' }] }],
        },
      },
      onReady: (value: Editor) => {
        editor = value
      },
    },
  })
  flushSync()
  const dispose = async () => {
    await unmount(instance)
    target.remove()
  }
  cleanup.push(dispose)
  return { target, host, editor, dispose }
}

it('Docs Svelte surface edits and undoes with the existing Tiptap schema', () => {
  const { target, editor, host } = surface()
  expect(target.querySelector('.ProseMirror')?.textContent).toBe('Original')
  expect(docsHost(editor)).toBe(host)
  editor.commands.selectAll()
  editor.commands.insertContent('Updated')
  expect(target.querySelector('.ProseMirror')?.textContent).toBe('Updated')
  editor.commands.undo()
  expect(target.querySelector('.ProseMirror')?.textContent).toBe('Original')
})

it('Docs Svelte surface destroys its editor and releases the injected host', async () => {
  const first = surface()
  const second = surface()
  await first.dispose()
  cleanup.shift()
  expect(first.editor.isDestroyed).toBe(true)
  expect(docsHost(first.editor)).toEqual({})
  expect(second.editor.isDestroyed).toBe(false)
  expect(docsHost(second.editor)).toBe(second.host)
  second.editor.commands.insertContent('Second')
  expect(second.target.textContent).toContain('Second')
})

it('Docs supplied editor surface retains editor identity and releases host on disposal', async () => {
  const editor = new Editor({
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }] },
  })
  const target = document.body.appendChild(document.createElement('div'))
  const host = { copyImageToClipboard: vi.fn(async () => true) }
  const ready = vi.fn()
  const destroyed = vi.fn()
  editor.on('destroy', destroyed)
  const instance = mount(EditorSurface, { target, props: { editor, host, onReady: ready } })
  flushSync()
  expect(ready).toHaveBeenCalledExactlyOnceWith(editor)
  expect(docsHost(editor)).toBe(host)
  editor.commands.insertContent('Borrowed editor')
  expect(target.textContent).toContain('Borrowed editor')
  await unmount(instance)
  expect(destroyed).not.toHaveBeenCalled()
  expect(docsHost(editor)).toEqual({})
  editor.mount(target)
  expect(editor.isDestroyed).toBe(false)
  expect(editor.getText()).toContain('Borrowed editor')
  editor.destroy()
  target.remove()
})
