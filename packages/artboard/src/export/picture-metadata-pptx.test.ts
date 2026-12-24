// SPDX-License-Identifier: Apache-2.0
// docs/spec/office-hidden-data.md, Pictures in PDF, HTML and SVG exports: PowerPoint. In Node:
// jsdom's Uint8Array is another realm's, which JSZip refuses.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { jpegMetadata, jpegOrientation } from '@gladoffice/ooxml-repair/jpeg'
import type { EditorContext } from '@gladoffice/platform'
import { toBase64 } from '@gladoffice/platform/base64'
import { pptx } from '../host/capabilities'
import { mountEditor } from '../island'
import type { ArtboardEditorContext } from '../mount'
import { createDocument, createImage, createPage } from '../utils/factory'
import { toPptx } from './pptx-file'

const shell = vi.hoisted(() => ({ mountEditor: vi.fn() }))
vi.mock('../mount', () => shell)
vi.mock('../host/capabilities', async (original) => ({
  ...(await original<object>()),
  templates: async () => ({ templateLibrary: {} }),
}))

// a photo with Exif, GPS, XMP, IPTC and a comment, turned by its orientation
const PHOTO = unzipSync(
  readFileSync(join(import.meta.dirname, '../../../ooxml-repair/tests/fixtures/hidden-data.docx')),
)['word/media/photo.jpg']!
const url = (jpeg: Uint8Array) => `data:image/jpeg;base64,${toBase64(jpeg)}`
/** the same photo with another last byte of its pixels: a picture of its own */
const OTHER = PHOTO.slice()
OTHER[OTHER.length - 3]! ^= 1
const DRAWN = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])

const image = (src: string) => createImage({ src, width: 100, height: 100 })
const design = (photo = PHOTO) => {
  const d = createDocument({ width: 800, height: 600 })
  const page = createPage()
  page.elements.push(image(url(photo)))
  page.backgroundImage = { src: url(photo), mode: 'fill' }
  d.pages = [page]
  return d
}
/** the JPEG pictures of a PowerPoint file */
const photos = (bytes: Uint8Array) =>
  Object.entries(unzipSync(bytes))
    .filter(([name]) => /^ppt\/media\/.*\.jpe?g$/.test(name))
    .map(([, jpeg]) => jpeg)
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b))

/** a browser's canvas, whose every JPEG is `DRAWN` */
const canvas = () => {
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 2, close() {} }))
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => ({ drawImage() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) })
      convertToBlob = async () => ({ arrayBuffer: async () => DRAWN.slice().buffer })
    },
  )
}
afterEach(() => vi.unstubAllGlobals())

it('a PowerPoint export carries its photos without it', async () => {
  const doc = design()
  const { bytes, lost } = await toPptx(doc)
  expect(lost).toEqual([])
  // the person's own document keeps its photo
  expect(JSON.stringify(doc)).toContain(url(PHOTO))
  expect(photos(bytes).length).toBeGreaterThan(0)
  for (const photo of photos(bytes)) {
    expect(jpegMetadata(photo)).toBeNull()
    expect(jpegOrientation(photo)).toBe(jpegOrientation(PHOTO))
  }
})

it('a photo the camera turned is drawn upright in a PowerPoint export', async () => {
  expect(jpegOrientation(PHOTO)).toBeGreaterThan(1)
  canvas()
  const { bytes } = await toPptx(design(OTHER))
  expect(photos(bytes).length).toBeGreaterThan(0)
  for (const photo of photos(bytes)) expect([...photo]).toEqual([...DRAWN])
})

it('a photo added to a deck opened from PowerPoint loses it, the deck’s own keep theirs', async () => {
  // a deck of another program: its photo as the camera wrote it
  const { exportPptx } = await pptx()
  const deck = (await exportPptx(design())).bytes
  const own = photos(deck)
  expect(own.length).toBeGreaterThan(0)
  for (const photo of own) expect(same(photo, PHOTO)).toBe(true)

  vi.stubGlobal('document', { fonts: { add() {} } })
  vi.stubGlobal('FontFace', class {})
  await mountEditor({} as HTMLElement, { lang: 'en' } as EditorContext)
  const context = shell.mountEditor.mock.lastCall![1] as ArtboardEditorContext
  const opened = await context.fromPptx!(deck, 'deck.pptx')
  opened.loaded(structuredClone(opened.doc))
  canvas()
  const doc = structuredClone(opened.doc)
  const [page] = doc.pages
  // a photo, an own photo again, and one on a page of its own
  page!.elements.push(image(url(OTHER)), image(page!.elements.find((e) => e.type === 'image')!.src))
  const added = createPage()
  added.elements.push(image(url(OTHER)))
  doc.pages.push(added)
  for (const saved of [await opened.save(doc), await opened.save(doc)]) {
    const after = photos(saved.bytes)
    expect(after.filter((photo) => same(photo, PHOTO)).length).toBeGreaterThanOrEqual(own.length)
    expect(after.some((photo) => same(photo, DRAWN))).toBe(true)
    for (const photo of after) expect(same(photo, PHOTO) || same(photo, DRAWN)).toBe(true)
  }
  // the document in the editor keeps the photo as it was added
  expect(JSON.stringify(doc)).toContain(url(OTHER))
})

it('a save or export whose cleaning code cannot load fails and writes nothing; the next one works', async () => {
  const { exportPptx } = await pptx()
  const deck = (await exportPptx(design())).bytes
  vi.stubGlobal('document', { fonts: { add() {} } })
  vi.stubGlobal('FontFace', class {})
  await mountEditor({} as HTMLElement, { lang: 'en' } as EditorContext)
  const context = shell.mountEditor.mock.lastCall![1] as ArtboardEditorContext
  const opened = await context.fromPptx!(deck, 'deck.pptx')
  opened.loaded(structuredClone(opened.doc))
  const doc = structuredClone(opened.doc)
  doc.pages[0]!.elements.push(image(url(OTHER)))
  vi.doMock('./picture-metadata', () => {
    throw new Error('offline')
  })
  try {
    await expect(opened.save(doc)).rejects.toThrow()
    await expect(toPptx(doc)).rejects.toThrow()
  } finally {
    vi.doUnmock('./picture-metadata')
  }
  // the document still holds the photo, and the next save writes it cleaned
  expect(JSON.stringify(doc)).toContain(url(OTHER))
  canvas()
  for (const { bytes } of [await opened.save(doc), await toPptx(doc)]) {
    expect(photos(bytes).some((photo) => same(photo, DRAWN))).toBe(true)
    expect(photos(bytes).some((photo) => same(photo, OTHER))).toBe(false)
  }
})
