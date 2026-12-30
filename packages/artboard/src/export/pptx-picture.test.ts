// SPDX-License-Identifier: Apache-2.0
// The pictures of a .pptx's save (docs/spec/pptx-mapping.md, Saving onto the original).
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { registerArtboardCapabilities } from '../host/capabilities'
import { createDocument, createImage } from '../utils/factory'
import { loadPicture, toPptx } from './pptx-file'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const pptxOpen = vi.fn(() => import('@gladoffice/pptx-artboard/open'))

const register = () =>
  registerArtboardCapabilities({ pptx: () => import('@gladoffice/pptx-artboard'), pptxOpen })

// the export's code takes longer to load on a busy machine than a test may take
beforeAll(async () => {
  register()
  await toPptx(createDocument({ width: 1920, height: 1080, name: 'Warm' }))
}, 120_000)
beforeEach(() => {
  pptxOpen.mockClear()
  register()
})
afterEach(() => vi.unstubAllGlobals())

it('a picture is read with the code the opening loaded, before the rest of the PowerPoint code is there', async () => {
  registerArtboardCapabilities({ pptx: () => Promise.reject(new TypeError('Failed to fetch')) })
  expect((await loadPicture(PNG))?.ext).toBe('png')
})

it('a picture whose code cannot be loaded is a failure; one that cannot be drawn is left out', async () => {
  vi.stubGlobal('createImageBitmap', () => Promise.reject(new DOMException('no', 'EncodingError')))
  expect(await loadPicture('data:image/webp;base64,AQID')).toBeNull()
  vi.stubGlobal(
    'Image',
    class {
      decode = () => Promise.reject(new DOMException('no', 'EncodingError'))
    },
  )
  expect(await loadPicture('data:image/svg+xml,%3Csvg/%3E')).toBeNull()
  pptxOpen.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(loadPicture(PNG)).rejects.toThrow('Failed to fetch')
})

it('an export whose picture could not be loaded is refused, and the next one has the picture', async () => {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Export' })
  // a picture no other test loaded: the export keeps the last one's
  const src = `${PNG.slice(0, -4)}ggg=`
  doc.pages[0]!.elements.push(createImage({ src, width: 100, height: 100 }))
  pptxOpen.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(toPptx(doc)).rejects.toThrow('Failed to fetch')
  expect((await toPptx(doc)).lost).toEqual([])
})
