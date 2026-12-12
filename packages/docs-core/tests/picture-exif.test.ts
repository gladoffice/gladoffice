// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/architecture.md, Office compatibility on save, pictures: the in-app agent draws an
// Exif-rotated JPEG upright even when it is small enough to keep its bytes.
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { executeAsyncTool } from '../src/ai/tools/image-tools'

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

async function insert(orientation: number) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }] },
  })
  editors.push(editor)
  const url = `data:image/jpeg;base64,${Buffer.from(jpeg(orientation)).toString('base64')}`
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
