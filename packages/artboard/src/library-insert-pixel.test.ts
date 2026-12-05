// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A pixel-art picture from the image library is placed with its flag at a whole multiple of
// its pixel size (docs/spec/editors/design-styles.md, Pixel-art pictures; libraries.md, 5).
import { beforeEach, expect, it, vi } from 'vitest'
import type { LibraryInsertItem, OfficeFile } from '@gladoffice/platform'
import { deliverLibraryItem } from '@gladoffice/platform/library-insert'
import { editor } from './store/editorStore.svelte'
import type { ImageElement } from './types'
import { createDocument, createImage } from './utils/factory'
import { insertLibraryItem as prepare } from './library-insert'

/** an item prepared, then its step, as the shell's write gate runs it (libraries.md, 3) */
const insertLibraryItem = (item: LibraryInsertItem) =>
  deliverLibraryItem({ insertLibraryItem: prepare }, item, () => true)

// jsdom decodes no picture: a 16 × 24 sprite, as the browser would read it
const SRC = 'data:image/png;base64,iVBORw0KGgo='
vi.mock('./export/images', async (load) => ({
  ...(await load<typeof import('./export/images')>()),
  importImageFile: async () => ({ src: SRC, aspect: 16 / 24, width: 16, height: 24 }),
}))

const sprite = (): OfficeFile => ({
  id: 'f',
  name: 'knight.png',
  bytes: new Uint8Array([137, 80, 78, 71]),
  mimeType: 'image/png',
  lastModified: 0,
})
const images = () => editor.doc.pages[0]!.elements as ImageElement[]

beforeEach(() => editor.loadDoc(createDocument({ width: 1080, height: 1080 })))

it('a pixelated library pick lands with the flag at a whole multiple of its size, in a frame at the largest that fits', async () => {
  // where a picture goes: 4× its pixel size
  let steps = editor.past.length
  await insertLibraryItem({ library: 'pictures', file: sprite(), pixelated: true })
  expect(editor.past.length).toBe(steps + 1)
  expect(images()[0]).toMatchObject({ src: SRC, width: 64, height: 96, pixelated: true })

  // a picture without the flag is placed as before
  await insertLibraryItem({ library: 'pictures', file: sprite() })
  expect(images()[1]!.pixelated).toBeUndefined()
  expect(images()[1]!.width).not.toBe(64)

  // into the selected empty frame: the largest whole multiple that fits (300 × 200: 8×),
  // centred in it
  const frame = createImage({ id: 'frame', src: '', x: 100, y: 100, width: 300, height: 200 })
  editor.addElements([frame])
  editor.select(['frame'])
  steps = editor.past.length
  await insertLibraryItem({ library: 'pictures', file: sprite(), pixelated: true })
  expect(editor.past.length).toBe(steps + 1)
  const filled = images().find((el) => el.id === 'frame')!
  expect(filled).toMatchObject({ src: SRC, width: 128, height: 192, x: 186, y: 104 })
  expect(filled.pixelated).toBe(true)
  // one undo step back to the empty frame
  editor.undo()
  expect(images().find((el) => el.id === 'frame')).toMatchObject({ src: '', width: 300 })

  // a frame smaller than the sprite: 1×
  editor.addElements([createImage({ id: 'tiny', src: '', x: 0, y: 0, width: 10, height: 10 })])
  editor.select(['tiny'])
  await insertLibraryItem({ library: 'pictures', file: sprite(), pixelated: true })
  expect(images().find((el) => el.id === 'tiny')).toMatchObject({ width: 16, height: 24 })
})
