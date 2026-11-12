// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Linked tab (docs/spec/picture-editor.md, Linked tab): a picture edited in its own tab
// comes back into the design or deck.
import { beforeEach, expect, it, vi } from 'vitest'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument, createImage } from '../utils/factory'
import type { ImageElement } from '../types'
import { openLinkedPicture } from './linked'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const bytes = (file: OfficeFile) => [...file.bytes]

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
})

it('Slides, Design and Website & App replace the linked picture as one undoable change', async () => {
  const picture = createImage({ src: PNG, name: 'Harbour', x: 40, cropScale: 1.5 })
  editor.addElements([picture])
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  const openLinked = vi.fn((file: OfficeFile, link: EditorLink) => void opened.push({ file, link }))
  await openLinkedPicture(openLinked, picture.id)
  expect(opened).toHaveLength(1)
  const [{ file, link }] = opened as [(typeof opened)[0]]
  expect(file).toMatchObject({ name: 'Harbour.png', mimeType: 'image/png' })
  expect(bytes(file)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  expect(link.label).toBe('Harbour.png')
  expect(link.unsaved).toBeFalsy()

  // the host was edited meanwhile, on another page: Save replaces the picture as it is then
  editor.updateElements([picture.id], { x: 90 })
  editor.addPage()
  const steps = editor.past.length
  const saved: OfficeFile = { ...file, bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' }
  expect(await link.save(saved)).toBe('saved')
  expect(editor.past.length).toBe(steps + 1)
  const now = findElement(editor.doc.pages[0]!, picture.id) as ImageElement
  expect(now.src).toBe('data:image/png;base64,AQID')
  // same element, its frame and crop kept
  expect(now).toMatchObject({ x: 90, cropScale: 1.5 })
  editor.undo()
  expect((findElement(editor.doc.pages[0]!, picture.id) as ImageElement).src).toBe(PNG)

  // the picture is gone: 'gone'; undoing the deletion makes Save work again
  editor.setPageIndex(0)
  editor.deleteElements([picture.id])
  expect(await link.save(saved)).toBe('gone')
  editor.undo()
  expect(await link.save(saved)).toBe('saved')

  // from the modal: its picture, with its unsaved changes
  const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })
  await openLinkedPicture(openLinked, picture.id, { blob, unsaved: true })
  expect(opened[1]!.file).toMatchObject({ name: 'Harbour.jpg', mimeType: 'image/jpeg' })
  expect(opened[1]!.link.unsaved).toBe(true)
})
