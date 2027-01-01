// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/office-hidden-data.md: a picture put into a workbook goes without its camera data
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { afterEach, expect, it, vi } from 'vitest'
import { jpegMetadata, jpegOrientation } from '@gladoffice/ooxml-repair/jpeg'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { readAttachmentImages } from '../src/renderer/ai/attachment-images'
import { toSaveVisualAdds } from '../src/renderer/edit-journal-visuals'
import { t } from '../src/renderer/i18n/locale'
import { PICTURE_MAX_BYTES } from '../src/renderer/picture-paste'
import { handleInsertPicture } from '../src/renderer/visual-actions'
import { ribbonOpsFixture } from './ribbon-ops-harness'

afterEach(() => vi.unstubAllGlobals())

const SCAN = [0xff, 0xda]
/** the coded picture, from its first scan on */
const coded = (bytes: Uint8Array) => {
  const file = Buffer.from(bytes)
  return file.subarray(file.indexOf(Buffer.from(SCAN)), file.lastIndexOf(0xd9) + 1)
}

const stubImage = () =>
  vi.stubGlobal(
    'Image',
    class extends EventTarget {
      naturalWidth = 40
      naturalHeight = 30
      onload?: () => void
      set src(_: string) {
        queueMicrotask(() => {
          this.onload?.()
          this.dispatchEvent(new Event('load'))
        })
      }
    },
  )

// docs/spec/architecture.md, Office compatibility on save, pictures
it('a WebP picture goes into the workbook as a PNG, and one that cannot be drawn is refused', async () => {
  const small = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  )
  let png: Uint8Array = Buffer.concat([small, Buffer.alloc(PICTURE_MAX_BYTES)])
  stubImage()
  const draw = vi.fn().mockRejectedValueOnce(new Error('damaged'))
  draw.mockResolvedValue({ width: 40, height: 30, close() {} })
  vi.stubGlobal('createImageBitmap', draw)
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => ({ drawImage() {} })
      convertToBlob = async () => ({ arrayBuffer: async () => new Uint8Array(png).buffer })
    },
  )
  const f = ribbonOpsFixture()
  f.select('B5')
  const webp = new File(['RIFF\0\0\0\0WEBPVP8L\0\0\0\0\0\0'], 'jar.webp', { type: 'image/webp' })
  const context = f.ribbon.visualContext()
  const setMessage = vi.fn()
  // the second is drawn, but larger than the save takes
  for (const said of [t('appImageNotLoaded', { path: 'jar.webp' }), t('appPictureTooLarge')]) {
    handleInsertPicture({ ...context, setMessage }, webp)
    await vi.waitFor(() => expect(setMessage.mock.lastCall).toEqual([said]), { timeout: 10_000 })
  }
  expect(f.state.editJournal.visualAdds).toHaveLength(0)
  png = small
  handleInsertPicture(context, webp)
  await vi.waitFor(() => expect(f.state.editJournal.visualAdds).toHaveLength(1), {
    timeout: 10_000,
  })
  expect(f.state.editJournal.visualAdds[0]!.mediaDataUrl).toMatch(/^data:image\/png;/)
  f.dispose()
})

it('a photo a person or the assistant adds loses its camera data and nothing else', async () => {
  const fixture = join(__dirname, '../../../packages/ooxml-repair/tests/fixtures/hidden-data.docx')
  const zip = await JSZip.loadAsync(readFileSync(fixture))
  const photo = await zip.file('word/media/photo.jpg')!.async('uint8array')
  expect(jpegMetadata(photo)?.kinds).toContain('GPS')

  stubImage()
  const f = ribbonOpsFixture()
  f.select('B5')
  handleInsertPicture(
    f.ribbon.visualContext(),
    new File([photo.slice()], 'photo.jpg', { type: 'image/jpeg' }),
  )
  await vi.waitFor(() => expect(toSaveVisualAdds(f.state.editJournal)).toHaveLength(1), {
    timeout: 10_000,
  })
  const inserted = f.state.editJournal.visualAdds[0]!.mediaDataUrl!
  f.dispose()

  const attached = await readAttachmentImages(
    ['attachment:0'],
    { id: 'run', attachmentIds: ['a'] },
    async () => ({ ok: true, value: { name: 'photo.jpg', bytes: photo } }),
    async () => ({ width: 40, height: 30 }),
  )
  for (const url of [inserted, attached.get('attachment:0')!.dataUrl]) {
    const bytes = dataUrlBytes(url)
    expect(jpegMetadata(bytes)).toBeNull()
    expect(jpegOrientation(bytes)).toBe(jpegOrientation(photo))
    expect(coded(bytes)).toEqual(coded(photo))
  }
})
