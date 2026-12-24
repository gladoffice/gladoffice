// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { parseDocx } from '../src/index'
import {
  isMetafileMime as lazyMetafileMime,
  isTiffMime as lazyTiffMime,
} from '../src/glad/image-decoders'
import { buildDocx } from './helpers/build-docx'

// quality.md (Budgets): the EMF/WMF and TIFF decoders load only for a document
// that has such pictures. The factories run on the module's first import; the
// tests run in order, so the counts are cumulative.
const loaded = vi.hoisted(() => ({ metafile: 0, tiff: 0 }))
vi.mock('../src/metafile', async (importOriginal) => {
  loaded.metafile++
  const original = await importOriginal<typeof import('../src/metafile')>()
  return { ...original, metafileToDataUrl: vi.fn(async () => 'data:image/png;base64,EMFPNG') }
})
vi.mock('../src/tiff', async (importOriginal) => {
  loaded.tiff++
  const original = await importOriginal<typeof import('../src/tiff')>()
  return { ...original, tiffToDataUrlAsync: vi.fn(async () => 'data:image/png;base64,TIFFPNG') }
})

const picture = (rId: string) =>
  '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="457200"/>' +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  `<pic:pic><pic:blipFill><a:blip r:embed="${rId}"/></pic:blipFill></pic:pic>` +
  '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'

const rel = (rId: string, target: string) =>
  `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${target}"/>`

const payload = Buffer.from('not-a-real-picture').toString('base64')

describe('image decoders load on use', () => {
  it('a document without EMF, WMF or TIFF pictures does not load the decoders', async () => {
    const doc = await parseDocx(
      await buildDocx({ bodyXml: `<w:p><w:r><w:t>Plain</w:t></w:r></w:p>`, withImage: true }),
    )
    expect(doc.blocks.length).toBeGreaterThan(0)
    expect(loaded).toEqual({ metafile: 0, tiff: 0 })
  })

  it('a document with EMF and TIFF pictures loads them and renders them as before', async () => {
    const doc = await parseDocx(
      await buildDocx({
        bodyXml: picture('rId10') + picture('rId11'),
        extraRels: rel('rId10', 'media/image1.emf') + rel('rId11', 'media/image2.tiff'),
        binaryParts: [
          {
            path: 'word/media/image1.emf',
            base64: payload,
            extension: 'emf',
            contentType: 'image/x-emf',
          },
          {
            path: 'word/media/image2.tiff',
            base64: payload,
            extension: 'tiff',
            contentType: 'image/tiff',
          },
        ],
      }),
    )
    const images = doc.blocks.filter((block) => block.type === 'image')
    expect(images.map((block) => block.imageDataUrl)).toEqual([
      'data:image/png;base64,EMFPNG',
      'data:image/png;base64,TIFFPNG',
    ])
    expect(loaded).toEqual({ metafile: 1, tiff: 1 })
  })

  it('the light MIME checks agree with the decoders’ own', async () => {
    const { isMetafileMime } = await import('../src/metafile')
    const { isTiffMime } = await import('../src/tiff')
    const mimes = [undefined, 'image/png', 'image/jpeg', 'image/svg+xml', 'image/gif']
    for (const kind of ['emf', 'wmf', 'emz', 'wmz', 'tiff', 'tif'])
      mimes.push(`image/${kind}`, `image/x-${kind}`, `image/${kind.toUpperCase()}`)
    for (const mime of mimes) {
      expect(lazyMetafileMime(mime), String(mime)).toBe(isMetafileMime(mime))
      expect(lazyTiffMime(mime), String(mime)).toBe(isTiffMime(mime))
    }
  })
})
