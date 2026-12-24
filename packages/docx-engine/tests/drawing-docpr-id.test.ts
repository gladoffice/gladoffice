// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * wp:docPr/@id of a newly embedded picture: a new picture must never be handed an
 * id the document already uses. A duplicate drawing-object id makes Word flag the
 * file for repair, or silently drop one of the two drawings.
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { parseDocx, saveDocx, type SaveBlock } from '../src/index'
import { buildDocx, TINY_PNG_BASE64 } from './helpers/build-docx'

/** a paragraph whose inline picture already owns wp:docPr/@id `docPrId` */
const drawingParagraph = (docPrId: string) =>
  '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/>' +
  `<wp:docPr id=${docPrId} name="Original"/>` +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic>' +
  '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'

const TEXT_PARA = '<w:p><w:r><w:t>body</w:t></w:r></w:p>'

async function documentXmlOf(bytes: Uint8Array): Promise<string> {
  return (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
}

const docPrIds = (xml: string): string[] =>
  [...xml.matchAll(/<wp:docPr\s[^>]*?\bid=["'](\d+)["']/g)].map((m) => m[1])

/** save `bodyXml` with the originals kept and one new picture appended */
async function saveInsertingOneImage(bodyXml: string): Promise<string> {
  const parsed = await parseDocx(await buildDocx({ bodyXml, withImage: true }))
  const saved = await saveDocx(parsed, [
    { kind: 'original', docxIndex: 0 },
    { kind: 'original', docxIndex: 1 },
    { kind: 'original', docxIndex: 2 },
    {
      kind: 'image',
      image: { base64: TINY_PNG_BASE64, mime: 'image/png', widthPx: 20, heightPx: 20 },
    },
  ])
  return documentXmlOf(saved)
}

describe('wp:docPr ids of newly embedded pictures', () => {
  // The docPr counter was seeded from the media count only, so a document with no
  // GladOffice media always started it at the 9000 base: inserting one picture next
  // to an existing <wp:docPr id="9002"> emitted a second id 9002.
  it('never mints an id the document already uses', async () => {
    const xml = await saveInsertingOneImage(
      drawingParagraph('"9002"') + drawingParagraph('"9001"') + TEXT_PARA,
    )
    const ids = docPrIds(xml)
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(ids.length)
    // the pre-existing ids survive untouched, and the new one lands above them
    expect(ids).toContain('9002')
    expect(ids).toContain('9001')
    expect(Math.max(...ids.map(Number))).toBeGreaterThan(9002)
  })

  it('reads ids written with single quotes too', async () => {
    const xml = await saveInsertingOneImage(
      drawingParagraph("'9002'") + drawingParagraph("'1'") + TEXT_PARA,
    )
    const ids = docPrIds(xml)
    expect(new Set(ids).size).toBe(ids.length)
    expect(Math.max(...ids.map(Number))).toBeGreaterThan(9002)
  })

  it('keeps ids unique when several pictures are inserted into an empty body', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: TEXT_PARA }))
    const image = (): SaveBlock => ({
      kind: 'image',
      image: { base64: TINY_PNG_BASE64, mime: 'image/png', widthPx: 20, heightPx: 20 },
    })
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: 0 },
      image(),
      image(),
      image(),
    ])
    const ids = docPrIds(await documentXmlOf(saved))
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
  })

  it('charts draw from the same id space as pictures and existing drawings', async () => {
    const parsed = await parseDocx(
      await buildDocx({ bodyXml: drawingParagraph('"9001"') + TEXT_PARA, withImage: true }),
    )
    const chart = {
      kind: 'bar' as const,
      categories: ['a', 'b'],
      series: [{ name: 's', values: [1, 2] }],
    }
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: 0 },
      { kind: 'original', docxIndex: 1 },
      { kind: 'chart', chart },
      {
        kind: 'image',
        image: { base64: TINY_PNG_BASE64, mime: 'image/png', widthPx: 20, heightPx: 20 },
      },
      { kind: 'chart', chart },
    ])
    const ids = docPrIds(await documentXmlOf(saved))
    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(4)
    expect(ids).toContain('9001')
  })
})

describe('new pictures named and numbered by their bytes (docs-source-roundtrip.md, Writer hygiene)', () => {
  const RED_PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
  const saveWith = async (base64: string, bodyXml = TEXT_PARA, extraParts = []) => {
    const parsed = await parseDocx(await buildDocx({ bodyXml, extraParts }))
    return saveDocx(parsed, [
      { kind: 'original', docxIndex: 0 },
      { kind: 'image', image: { base64, mime: 'image/png', widthPx: 20, heightPx: 20 } },
    ])
  }

  it('ids are taken from the bytes, in range, and differ for different pictures', async () => {
    const a = docPrIds(await documentXmlOf(await saveWith(TINY_PNG_BASE64)))
    const again = docPrIds(await documentXmlOf(await saveWith(TINY_PNG_BASE64)))
    const b = docPrIds(await documentXmlOf(await saveWith(RED_PNG)))
    expect(a).toEqual(again)
    expect(a).not.toEqual(b)
    for (const id of [...a, ...b].map(Number)) {
      expect(id).toBeGreaterThanOrEqual(10000)
      expect(id).toBeLessThanOrEqual(0x7fffffff)
    }
  })

  it('an id a header already uses is skipped', async () => {
    const id = docPrIds(await documentXmlOf(await saveWith(TINY_PNG_BASE64)))[0]
    const header =
      '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
      drawingParagraph(`"${id}"`) +
      '</w:hdr>'
    const saved = await saveWith(TINY_PNG_BASE64, TEXT_PARA, [
      {
        path: 'word/header1.xml',
        xml: header,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
      },
    ] as never)
    expect(docPrIds(await documentXmlOf(saved))).toEqual([String(Number(id) + 1)])
  })

  it('the media part is named by the hash of its bytes', async () => {
    const zip = await JSZip.loadAsync(await saveWith(TINY_PNG_BASE64))
    const media = Object.keys(zip.files).filter((n) => /^word\/media\/./.test(n))
    expect(media).toHaveLength(1)
    expect(media[0]).toMatch(/^word\/media\/image-[0-9a-f]{12}\.png$/)
  })
})
