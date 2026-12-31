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
  let decode: (() => void) | undefined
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
  await vi.waitFor(() => expect(decode).toBeDefined(), { timeout: 10_000 })
  current = false
  decode!()
  expect(await pending).toBe(false)
  expect(editor.state.doc.textContent).toBe('Original')
  expect(editor.state.doc.childCount).toBe(1)
})

it('a WebP picture goes into the document as a JPEG or PNG, ready for the Word file', async () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])
  vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 1, close() {} }))
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { drawImage() {} }
      }
      async convertToBlob(options: { type: string }) {
        expect(options.type).toBe('image/jpeg')
        return new Blob([jpeg])
      }
    },
  )
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 2
      naturalHeight = 1
      onload = () => {}
      set src(_value: string) {
        queueMicrotask(() => this.onload())
      }
    },
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>Original</p>',
  })
  editors.push(editor)
  // a lossy WebP header: written as a JPEG
  const webp = btoa('RIFF\0\0\0\0WEBPVP8 \0\0\0\0\0\0\0\0\0')
  expect(await insertImageFromDataUrl(editor, `data:image/webp;base64,${webp}`)).toBe(true)
  const images: Record<string, unknown>[] = []
  editor.state.doc.descendants((node) => {
    if (node.attrs.blockType === 'image') images.push(node.attrs)
  })
  expect(images).toHaveLength(1)
  expect(images[0]!.imageDataUrl).toMatch(/^data:image\/jpeg;base64,/)
  expect(images[0]!.genImage).toMatchObject({
    mime: 'image/jpeg',
    base64: btoa(String.fromCharCode(...jpeg)),
  })
})
