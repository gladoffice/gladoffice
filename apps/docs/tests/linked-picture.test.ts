// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Linked tab (docs/spec/picture-editor.md, Linked tab): a picture of the document edited in
// its own tab comes back as one undoable change.
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { imageSizeOf } from '@gladoffice/docs-core/editor/image-actions'
import { openLinkedPicture } from '../src/web-svelte/linked-picture'

vi.mock('@gladoffice/docs-core/editor/image-actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/docs-core/editor/image-actions')>()),
  imageSizeOf: vi.fn(async () => ({ width: 40, height: 20 })),
}))
const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  document.body.replaceChildren()
})

function imageEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docParagraph', content: [{ type: 'text', text: 'Before' }] },
        {
          type: 'docProtected',
          attrs: {
            blockType: 'image',
            docxIndex: 2,
            imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
            imageWidthPx: 200,
            imageHeightPx: 100,
            imageWrap: 'square',
          },
        },
        { type: 'docParagraph', content: [{ type: 'text', text: 'After' }] },
      ],
    },
  })
  editors.push(editor)
  return editor
}
const pictureAt = (editor: Editor) => {
  let found: Record<string, unknown> | undefined
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docProtected' && node.attrs.blockType === 'image') found = node.attrs
  })
  return found
}

it('Docs replaces the linked picture as one undoable change', async () => {
  const editor = imageEditor()
  const position = editor.state.doc.firstChild!.nodeSize
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  await openLinkedPicture({
    openLinked: (file, link) => void opened.push({ file, link }),
    editor,
    position,
    src: pictureAt(editor)!.imageDataUrl as string,
    name: 'Picture',
    canEdit: () => true,
  })
  const [{ file, link }] = opened as [(typeof opened)[0]]
  expect(file).toMatchObject({ name: 'Picture.png', mimeType: 'image/png' })
  expect(link.label).toBe('Picture.png')

  // the document was edited meanwhile, before the picture: Save still finds it
  editor.commands.insertContentAt(0, {
    type: 'docParagraph',
    content: [{ type: 'text', text: 'New' }],
  })
  const edited = editor.getJSON()
  const saved = { ...file, bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' }
  expect(await link.save(saved)).toBe('saved')
  expect(imageSizeOf).toHaveBeenCalledWith('data:image/png;base64,AQID')
  expect(pictureAt(editor)).toMatchObject({
    imageWidthPx: 200,
    imageHeightPx: 100,
    imageWrap: 'square',
    imageReplace: { base64: 'AQID', mime: 'image/png' },
  })
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(edited)

  // the picture is gone; undoing the deletion makes Save work again
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docProtected') at = pos
  })
  editor.commands.deleteRange({ from: at, to: at + editor.state.doc.nodeAt(at)!.nodeSize })
  expect(pictureAt(editor)).toBeUndefined()
  expect(await link.save(saved)).toBe('gone')
  expect(editor.commands.undo()).toBe(true)
  expect(await link.save(saved)).toBe('saved')
  expect(pictureAt(editor)!.imageReplace).toMatchObject({ base64: 'AQID' })

  // from the modal: its picture and changes
  await openLinkedPicture({
    openLinked: (file, link) => void opened.push({ file, link }),
    editor,
    position: at,
    src: 'data:image/png;base64,AA==',
    name: 'Picture',
    canEdit: () => true,
    from: { blob: new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' }), unsaved: true },
  })
  expect(opened[1]!.file).toMatchObject({ name: 'Picture.jpg', mimeType: 'image/jpeg' })
  expect(opened[1]!.link.unsaved).toBe(true)
})
