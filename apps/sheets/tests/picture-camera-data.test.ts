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
import { handleInsertPicture } from '../src/renderer/visual-actions'
import { ribbonOpsFixture } from './ribbon-ops-harness'

afterEach(() => vi.unstubAllGlobals())

const SCAN = [0xff, 0xda]
/** the coded picture, from its first scan on */
const coded = (bytes: Uint8Array) => {
  const file = Buffer.from(bytes)
  return file.subarray(file.indexOf(Buffer.from(SCAN)), file.lastIndexOf(0xd9) + 1)
}

it('a photo a person or the assistant adds loses its camera data and nothing else', async () => {
  const fixture = join(__dirname, '../../../packages/ooxml-repair/tests/fixtures/hidden-data.docx')
  const zip = await JSZip.loadAsync(readFileSync(fixture))
  const photo = await zip.file('word/media/photo.jpg')!.async('uint8array')
  expect(jpegMetadata(photo)?.kinds).toContain('GPS')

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
