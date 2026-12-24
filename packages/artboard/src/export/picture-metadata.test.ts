// SPDX-License-Identifier: Apache-2.0
// docs/spec/office-hidden-data.md, Pictures in PDF, HTML and SVG exports
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { jpegMetadata, jpegOrientation } from '@gladoffice/ooxml-repair/jpeg'
import { dataUrlBytes, toBase64 } from '@gladoffice/platform/base64'
import { createMedia } from '../media/media'
import { createDocument, createImage, createPage } from '../utils/factory'
import { exportHtml } from './html/bundle'
import { stripPictures } from './picture-metadata'
import { exportSvg } from './svg'

// a photo with Exif, GPS, XMP, IPTC and a comment, turned by its orientation
const PHOTO = unzipSync(
  readFileSync(join(import.meta.dirname, '../../../ooxml-repair/tests/fixtures/hidden-data.docx')),
)['word/media/photo.jpg']!
const SRC = `data:image/jpeg;base64,${toBase64(PHOTO)}`

const design = () => {
  const d = createDocument({ width: 800, height: 600 })
  const page = createPage()
  page.elements.push(createImage({ src: SRC, width: 100, height: 100 }))
  page.backgroundImage = { src: SRC, mode: 'fill' }
  d.pages.push(page)
  return d
}

const clean = (jpeg: Uint8Array) => {
  expect(jpegMetadata(jpeg)).toBeNull()
  expect(jpegOrientation(jpeg)).toBe(jpegOrientation(PHOTO))
}

describe('camera data in exports', () => {
  it(
    'a website folder carries its photos without it, turned as before',
    { timeout: 60_000 },
    async () => {
      expect(jpegMetadata(PHOTO)?.kinds).toContain('GPS')
      const doc = design()
      const zip = await exportHtml(doc, 'site', { format: 'folder' })
      const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
      const photos = Object.keys(files).filter((name) => name.endsWith('.jpg'))
      expect(photos.length).toBeGreaterThan(0)
      for (const name of photos) clean(files[name]!)
      // the person's own document keeps its photo
      expect(JSON.stringify(doc)).toContain(SRC)
    },
  )

  it("a website folder carries a video without its location, the document's own keeps it", async () => {
    const box = (type: string, body: string) =>
      `\0\0\0${String.fromCharCode(body.length + 8)}${type}${body}`
    const mp4 = (moov: string) => box('ftyp', 'isom') + box('moov', moov) + box('mdat', 'FILM')
    const place = '+48.8584+002.2945/'
    const src = (type: string) =>
      `data:${type};base64,${btoa(mp4(box('udta', box('\xa9xyz', `\0\x12\x15\xc7${place}`))))}`
    for (const type of ['video/mp4', 'video/quicktime', 'video/mp4;codecs=avc1']) {
      const doc = design()
      doc.pages
        .at(-1)!
        .elements.push(
          createMedia({ kind: 'video', src: src(type), mimeType: type, width: 90, height: 60 }),
        )
      const zip = await exportHtml(doc, 'site', { format: 'folder' })
      const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
      const film = Object.entries(files).find(([name]) => /\.(mp4|mov)$/.test(name))![1]
      const free = box('free', '\0'.repeat(30))
      expect(String.fromCharCode(...film)).toBe(mp4(free))
      expect(JSON.stringify(doc)).toContain(src(type))
    }
  })

  it('a photo inside an SVG picture loses it too', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><title>é</title><image href="${SRC}"/></svg>`
    const doc = {
      base64: `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(svg))}`,
      text: `data:image/svg+xml,${encodeURIComponent(svg)}`,
      // as some drawing apps break the lines of a picture's base64
      lines: `data:image/svg+xml,${encodeURIComponent(svg.replace(SRC, SRC.replace(/.{76}/g, '$&&#10;&#x0A;')))}`,
      plain: 'data:image/svg+xml,%3Csvg/%3E',
    }
    await stripPictures(doc)
    expect(doc.plain).toBe('data:image/svg+xml,%3Csvg/%3E')
    for (const url of [doc.base64, doc.text, doc.lines]) {
      const out = new TextDecoder().decode(dataUrlBytes(url))
      expect(out).toContain('<title>é</title>')
      clean(dataUrlBytes(/href="([^"]+)"/.exec(out)![1]!))
    }
  })

  it('a single HTML file and an SVG do too', { timeout: 60_000 }, async () => {
    const doc = design()
    for (const blob of [
      await exportHtml(doc, 'design', { format: 'single' }),
      await exportSvg(doc, [doc.pages.length - 1]),
    ]) {
      const urls = (await blob.text()).match(/data:image\/jpeg;base64,[\w+/=]+/g) ?? []
      expect(urls.length).toBeGreaterThan(0)
      for (const url of urls) clean(dataUrlBytes(url))
    }
  })
})
