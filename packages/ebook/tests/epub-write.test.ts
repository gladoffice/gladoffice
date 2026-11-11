// SPDX-License-Identifier: Apache-2.0
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { writeEpub } from '../src/epub-write'
import { sampleBook } from './fixtures'

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml')

/** the local file headers in order: [name, compression method] */
function zipEntries(bytes: Uint8Array): [string, number][] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out: [string, number][] = []
  for (let at = 0; view.getUint32(at, true) === 0x04034b50;) {
    const method = view.getUint16(at + 8, true)
    const size = view.getUint32(at + 18, true)
    const nameLength = view.getUint16(at + 26, true)
    const extra = view.getUint16(at + 28, true)
    out.push([strFromU8(bytes.subarray(at + 30, at + 30 + nameLength)), method])
    at += 30 + nameLength + extra + size
  }
  return out
}

function open() {
  const bytes = writeEpub(sampleBook())
  const files = unzipSync(bytes)
  const text = (name: string) => strFromU8(files[name]!)
  const container = parse(text('META-INF/container.xml'))
  const opfPath = container.querySelector('rootfile')!.getAttribute('full-path')!
  const opf = parse(text(opfPath))
  const dir = opfPath.replace(/[^/]*$/, '')
  return { bytes, files, text, opf, dir }
}

describe('epub-write', () => {
  it('the EPUB has a stored mimetype first, a container and a package', () => {
    const { bytes, files, opf, text } = open()
    const entries = zipEntries(bytes)
    expect(entries[0]).toEqual(['mimetype', 0])
    // no extra field: "mimetype" then its bytes at offset 38
    expect(strFromU8(bytes.subarray(30, 38))).toBe('mimetype')
    expect(strFromU8(bytes.subarray(38, 58))).toBe('application/epub+zip')
    expect(text('mimetype')).toBe('application/epub+zip')
    expect(files['META-INF/container.xml']).toBeDefined()
    const pkg = opf.documentElement
    expect(pkg.localName).toBe('package')
    expect(pkg.getAttribute('version')).toBe('3.0')
    const uidId = pkg.getAttribute('unique-identifier')!
    const dc = (name: string) =>
      Array.from(opf.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', name))
    expect(dc('identifier').find((el) => el.getAttribute('id') === uidId)?.textContent).toBe(
      'urn:uuid:0b6f3c4e-2c1f-4c33-9a59-6a0b9d6c1e01',
    )
    expect(dc('title')[0]?.textContent).toBe('A Test Book')
    expect(dc('language')[0]?.textContent).toBe('en')
    expect(dc('creator').map((el) => el.textContent)).toEqual(['Ada Writer', 'Bo Second'])
    const modified = Array.from(opf.getElementsByTagName('meta')).find(
      (el) => el.getAttribute('property') === 'dcterms:modified',
    )
    expect(modified?.textContent).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/)
  })

  it('manifest, spine and nav agree and every chapter is listed', () => {
    const { files, opf, dir, text } = open()
    const items = Array.from(opf.querySelectorAll('manifest > item'))
    const byId = new Map(items.map((el) => [el.getAttribute('id')!, el]))
    // every manifest item exists in the zip, and every content file is in the manifest
    const hrefs = items.map((el) => dir + el.getAttribute('href'))
    for (const href of hrefs) expect(files[href], href).toBeDefined()
    for (const name of Object.keys(files))
      if (name !== 'mimetype' && !name.startsWith('META-INF/') && !name.endsWith('.opf'))
        expect(hrefs, name).toContain(name)
    expect(new Set(byId.keys()).size).toBe(items.length)
    // the spine names manifest items, in chapter order
    const spine = Array.from(opf.querySelectorAll('spine > itemref')).map((el) =>
      byId.get(el.getAttribute('idref')!)!.getAttribute('href'),
    )
    expect(spine).toEqual(['chapter-1.xhtml', 'chapter-2.xhtml'])
    // EPUB 3 nav and EPUB 2 NCX
    const nav = items.find((el) => el.getAttribute('properties')?.split(' ').includes('nav'))!
    const ncxId = opf.querySelector('spine')!.getAttribute('toc')!
    expect(byId.get(ncxId)!.getAttribute('media-type')).toBe('application/x-dtbncx+xml')
    const navDoc = parse(text(dir + nav.getAttribute('href')))
    const navLinks = Array.from(navDoc.querySelectorAll('nav a')).map((a) => [
      a.textContent,
      a.getAttribute('href'),
    ])
    expect(navLinks).toEqual([
      ['Chapter One', 'chapter-1.xhtml'],
      ['Part B', 'chapter-1.xhtml#part-b'],
      ['Chapter Two', 'chapter-2.xhtml'],
    ])
    expect(navDoc.querySelector('nav')!.getAttribute('epub:type')).toBe('toc')
    const ncx = parse(text(dir + byId.get(ncxId)!.getAttribute('href')))
    const points = Array.from(ncx.querySelectorAll('navPoint')).map((p) => [
      p.querySelector('text')!.textContent,
      p.querySelector('content')!.getAttribute('src'),
      p.getAttribute('playOrder'),
    ])
    expect(points).toEqual([
      ['Chapter One', 'chapter-1.xhtml', '1'],
      ['Part B', 'chapter-1.xhtml#part-b', '2'],
      ['Chapter Two', 'chapter-2.xhtml', '3'],
    ])
    expect(ncx.querySelector('meta[name="dtb:uid"]')!.getAttribute('content')).toBe(
      'urn:uuid:0b6f3c4e-2c1f-4c33-9a59-6a0b9d6c1e01',
    )
    // the chapters are well-formed XHTML
    for (const href of spine) {
      const doc = parse(text(dir + href))
      expect(doc.querySelector('parsererror')).toBeNull()
      expect(doc.documentElement.namespaceURI).toBe('http://www.w3.org/1999/xhtml')
    }
  })

  it('the cover is declared for EPUB 2 and 3 readers', () => {
    const { opf } = open()
    const cover = Array.from(opf.querySelectorAll('manifest > item')).find((el) =>
      el.getAttribute('properties')?.split(' ').includes('cover-image'),
    )!
    expect(cover.getAttribute('href')).toBe('images/cover.png')
    expect(cover.getAttribute('media-type')).toBe('image/png')
    const meta = Array.from(opf.getElementsByTagName('meta')).find(
      (el) => el.getAttribute('name') === 'cover',
    )!
    expect(meta.getAttribute('content')).toBe(cover.getAttribute('id'))
  })

  it('a book without a cover, toc or files still writes a valid package', () => {
    const book = sampleBook()
    book.cover = undefined
    book.files = []
    book.toc = []
    const files = unzipSync(writeEpub(book))
    const nav = strFromU8(files['OEBPS/nav.xhtml']!)
    // the nav falls back to the chapters' titles
    expect(nav).toContain('Chapter Two')
    expect(Object.keys(files)).not.toContain('OEBPS/images/cover.png')
  })
})
