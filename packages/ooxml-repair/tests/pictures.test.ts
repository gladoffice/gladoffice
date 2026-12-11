// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { pictureFit, pictureFormat, repairPackage, type ConvertPicture } from '../src/index'

const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="webp" ContentType="image/webp"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`
const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
const IMAGE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const DOC_RELS = (targets: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${targets
    .map((t, i) => `<Relationship Id="rId${i + 10}" Type="${IMAGE}" Target="${t}"/>`)
    .join('')}</Relationships>`
const DOC = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:r><w:t>x</w:t></w:r></w:p></w:body></w:document>`

/** a RIFF/WEBP header with `chunk` first (and a VP8X flags byte) */
function webp(chunk: 'VP8 ' | 'VP8L' | 'VP8X', flags = 0, inner?: 'VP8 ' | 'VP8L'): Uint8Array {
  const b = new Uint8Array(64)
  b.set(strToU8('RIFF'), 0)
  b.set(strToU8('WEBP'), 8)
  b.set(strToU8(chunk), 12)
  if (chunk === 'VP8X') {
    b[16] = 10
    b[20] = flags
    if (inner) b.set(strToU8(inner), 30)
  }
  return b
}
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

/** a decoder that writes what pictureFormat asked for (`scan` as PNG) */
const fake: ConvertPicture = async (_bytes, _mime, format) => (format === 'jpg' ? JPEG : PNG)

function docx(media: Record<string, Uint8Array>, targets: string[]) {
  return zipSync({
    '[Content_Types].xml': strToU8(CT),
    '_rels/.rels': strToU8(ROOT_RELS),
    'word/document.xml': strToU8(DOC),
    'word/_rels/document.xml.rels': strToU8(DOC_RELS(targets)),
    ...media,
  })
}

describe('pictures', () => {
  it('a WebP picture saves as PNG or JPEG with its relationships and content types', async () => {
    const bytes = docx(
      { 'word/media/image1.webp': webp('VP8 '), 'word/media/image2.webp': webp('VP8L') },
      ['media/image1.webp', '/word/media/image2.webp'],
    )
    const out = unzipSync(await repairPackage(bytes, 'docx', { convertPicture: fake }))
    expect(Object.keys(out).filter((n) => n.startsWith('word/media/'))).toEqual([
      'word/media/image1.jpg',
      'word/media/image2.png',
    ])
    expect(out['word/media/image1.jpg']).toEqual(JPEG)
    const rels = strFromU8(out['word/_rels/document.xml.rels']!)
    expect(rels).toContain('Target="media/image1.jpg"')
    expect(rels).toContain('Target="/word/media/image2.png"')
    expect(rels).not.toContain('.webp')
    const ct = strFromU8(out['[Content_Types].xml']!)
    expect(ct).toContain('Extension="jpg" ContentType="image/jpeg"')
    expect(ct).toContain('Extension="png" ContentType="image/png"')
  })

  it('an opaque lossy WebP becomes a JPEG and a lossless or transparent one a PNG', () => {
    expect(pictureFormat(webp('VP8 '))).toBe('jpg')
    expect(pictureFormat(webp('VP8L'))).toBe('png')
    expect(pictureFormat(webp('VP8X', 0x10, 'VP8 '))).toBe('png')
    expect(pictureFormat(webp('VP8X', 0, 'VP8 '))).toBe('jpg')
    expect(pictureFormat(webp('VP8X', 0, 'VP8L'))).toBe('png')
    // AVIF (and anything else): the pixels decide
    expect(pictureFormat(Uint8Array.from([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70]))).toBe('scan')
  })

  it('a package without WebP keeps its bytes', async () => {
    const bytes = docx({ 'word/media/image1.png': PNG }, ['media/image1.png'])
    let called = false
    const out = await repairPackage(bytes, 'docx', {
      convertPicture: async () => ((called = true), PNG),
    })
    // only the other rules ran (this fixture lacks the png content type)
    expect(out).toEqual(await repairPackage(bytes, 'docx', { convertPicture: null }))
    expect(called).toBe(false)
  })

  it('a picture the decoder cannot read stays as it was', async () => {
    const bytes = docx({ 'word/media/image1.webp': webp('VP8 ') }, ['media/image1.webp'])
    const out = unzipSync(await repairPackage(bytes, 'docx', { convertPicture: async () => null }))
    expect(out['word/media/image1.webp']).toEqual(webp('VP8 '))
    expect(strFromU8(out['word/_rels/document.xml.rels']!)).toContain('media/image1.webp')
  })

  it('a converted name that is taken gets a suffix', async () => {
    const bytes = docx({ 'word/media/a.webp': webp('VP8L'), 'word/media/a.png': PNG }, [
      'media/a.webp',
      'media/a.png',
    ])
    const out = unzipSync(await repairPackage(bytes, 'docx', { convertPicture: fake }))
    expect(out['word/media/a-1.png']).toEqual(PNG)
    expect(strFromU8(out['word/_rels/document.xml.rels']!)).toContain('Target="media/a-1.png"')
  })
})

describe('pictureFit', () => {
  it('a picture is fitted only when it is more than twice its displayed size', () => {
    expect(pictureFit({ width: 2400, height: 1600 }, { width: 336, height: 224 })).toEqual({
      width: 672,
      height: 448,
    })
    expect(pictureFit({ width: 600, height: 1000 }, { width: 336, height: 224 })).toEqual({
      width: 672,
      height: 448,
    })
    expect(pictureFit({ width: 672, height: 448 }, { width: 336, height: 224 })).toBeNull()
    expect(pictureFit({ width: 100, height: 100 }, { width: 336, height: 224 })).toBeNull()
  })
})
