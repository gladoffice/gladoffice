// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { insertImageFromDataUrl } from '@gladoffice/docs-core/editor/image-actions'
const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  vi.unstubAllGlobals()
})
it('Docs image insertion rejects a replaced document while image decoding is pending', async () => {
  let decode: () => void = () => {}
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 100
      naturalHeight = 100
      onload = () => {}
      set src(_value: string) {
        decode = () => this.onload()
      }
    },
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>Original</p>',
  })
  editors.push(editor)
  let current = true
  const pending = insertImageFromDataUrl(
    editor,
    'data:image/png;base64,YQ==',
    'Picture',
    () => current,
  )
  current = false
  decode()
  expect(await pending).toBe(false)
  expect(editor.state.doc.textContent).toBe('Original')
  expect(editor.state.doc.childCount).toBe(1)
})
