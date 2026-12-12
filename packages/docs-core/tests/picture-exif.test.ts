// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/architecture.md, Office compatibility on save, pictures: the in-app agent draws an
// Exif-rotated JPEG upright even when it is small enough to keep its bytes.
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { executeAsyncTool } from '../src/ai/tools/image-tools'
import { rasterPictureAttrs } from '../src/editor/image-actions'
import { bindDocsHost } from '../src/host'

const DRAWN = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])
const convert = vi.fn(async () => DRAWN)
vi.mock('@gladoffice/ooxml-repair', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/ooxml-repair')>()),
  browserConvertPicture: () => convert,
}))
// the browser reads the turned sides: stored 80 x 40, it shows 40 wide and 80 high
vi.mock('../src/ai/tools/tool-helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/ai/tools/tool-helpers')>()),
  imageSizeOf: vi.fn(async () => ({ width: 40, height: 80 })),
}))

// the Exif reader sits in the lazy hidden-data chunk: only a JPEG loads it
const jpegLoaded = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/ooxml-repair/jpeg', async (importOriginal) => {
  jpegLoaded()
  return importOriginal()
})

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  convert.mockClear()
})

const jpeg = (orientation: number) =>
  // prettier-ignore
  Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8,
    0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0,
    0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0, 0, 0xff, 0xd9,
  ])

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

async function insert(orientation: number, bytes = jpeg(orientation)) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }] },
  })
  editors.push(editor)
  const mime = bytes === PNG ? 'image/png' : 'image/jpeg'
  const url = `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`
  const done = await executeAsyncTool(editor, {
    id: '1',
    name: 'insert_picture',
    input: { url, afterBlockIndex: 0 },
  })
  expect(done.output).toContain('Inserted')
  let src = ''
  editor.state.doc.descendants((node) => {
    if (node.attrs.blockType === 'image') src = String(node.attrs.imageDataUrl)
  })
  return src
}

// first in the file: the module stays loaded once a JPEG has loaded it
it('insert_picture loads the Exif reader for a JPEG only', async () => {
  expect(await insert(1, PNG)).toContain(Buffer.from(PNG).toString('base64'))
  // a WebP the user inserts comes back from the converter as a JPEG, with no Exif to read
  const webp = await rasterPictureAttrs('data:image/webp;base64,UklGRg==', 'Picture', {
    width: 40,
    height: 80,
  })
  expect(webp?.imageDataUrl).toBe(`data:image/jpeg;base64,${Buffer.from(DRAWN).toString('base64')}`)
  expect(jpegLoaded).not.toHaveBeenCalled()
  convert.mockClear()
})

it('insert_picture draws a small Exif-rotated JPEG upright', async () => {
  expect(await insert(6)).toBe(`data:image/jpeg;base64,${Buffer.from(DRAWN).toString('base64')}`)
  expect(convert).toHaveBeenCalledWith(expect.any(Uint8Array), 'image/jpeg', 'scan', {
    width: 40,
    height: 80,
  })
  // an upright one keeps its bytes
  expect(await insert(1)).toContain(Buffer.from(jpeg(1)).toString('base64'))
  expect(convert).toHaveBeenCalledTimes(1)
})

it('insert_image draws a small Exif-rotated JPEG upright', async () => {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }] },
  })
  editors.push(editor)
  bindDocsHost(editor, {
    fetchImage: async () => ({
      base64: Buffer.from(jpeg(6)).toString('base64'),
      mime: 'image/jpeg',
    }),
  })
  const done = await executeAsyncTool(editor, {
    id: '1',
    name: 'insert_image',
    input: { url: 'https://example.com/photo.jpg' },
  })
  expect(done.output).toContain('Inserted')
  let attrs: Record<string, unknown> = {}
  editor.state.doc.descendants((node) => {
    if (node.attrs.blockType === 'image') attrs = node.attrs
  })
  expect(attrs).toMatchObject({
    imageDataUrl: `data:image/jpeg;base64,${Buffer.from(DRAWN).toString('base64')}`,
    imageWidthPx: 40,
    imageHeightPx: 80,
  })
})

it("the user's Insert, paste and drop draw an Exif-rotated JPEG upright", async () => {
  const url = (bytes: Uint8Array) =>
    `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`
  const size = { width: 40, height: 80 }
  expect(await rasterPictureAttrs(url(jpeg(6)), 'Picture', size)).toMatchObject({
    imageDataUrl: url(DRAWN),
    genImage: { base64: Buffer.from(DRAWN).toString('base64'), mime: 'image/jpeg' },
  })
  expect(convert).toHaveBeenCalledWith(expect.any(Uint8Array), 'image/jpeg', 'scan', size)
  expect(await rasterPictureAttrs(url(jpeg(1)), 'Picture', size)).toMatchObject({
    imageDataUrl: url(jpeg(1)),
  })
  expect(convert).toHaveBeenCalledTimes(1)
})
