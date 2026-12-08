// SPDX-License-Identifier: Apache-2.0
// The picture's Info (docs/spec/image-editor.md, AI › document; Formats › Info;
// docs/spec/document-info.md, Agents): the shared setDocumentInfo op and the PNG chunks.
import { describe, expect, it, vi } from 'vitest'
import { zlibSync } from 'fflate'

// counts the inflaters made, so a test sees when the budget stops them
const inflaters = vi.hoisted(() => ({ made: 0 }))
vi.mock('fflate', async (original) => {
  const real = await original<typeof import('fflate')>()
  class Unzlib extends real.Unzlib {
    constructor(...args: ConstructorParameters<typeof real.Unzlib>) {
      super(...args)
      inflaters.made++
    }
  }
  return { ...real, Unzlib }
})
import { concat, encodePng, pngChunk } from '@gladoffice/platform/png'
import { PictureDoc } from '../src/doc'
import { applyImageOps, imageOpCatalogBody, readImage } from '../src/agent'
import { PngTextError, readPngInfo, withPngInfo } from '../src/formats/png-info'
import { solid } from './harness'

const picture = () => new PictureDoc(4, 3, solid(4, 3, [0, 0, 255, 255]))

describe('the picture Info', () => {
  it('image_apply setDocumentInfo is one undo step and image_read shows it', async () => {
    const doc = picture()
    const entry = imageOpCatalogBody().ops.find((e) => e.op === 'setDocumentInfo')!
    expect(entry.group).toBe('document')
    expect(Object.keys(entry.schema!.properties!)).toEqual([
      'op',
      'title',
      'description',
      'authors',
      'license',
      'licenseText',
      'source',
    ])
    const result = await applyImageOps(doc, [
      { op: 'setDocumentInfo', title: 'Harbour', authors: [{ name: 'Ada' }], license: 'CC0-1.0' },
    ])
    expect(result).toMatchObject({ changed: true })
    expect(doc.info).toEqual({ title: 'Harbour', authors: [{ name: 'Ada' }], license: 'CC0-1.0' })
    expect(doc.dirty).toBe(true)
    expect(doc.history.steps).toHaveLength(1)
    expect(readImage(doc)).toContain(
      'Info: {"title":"Harbour","authors":[{"name":"Ada"}],"license":"CC0-1.0"}',
    )
    // a later batch sets one field and removes another, the others stay
    await applyImageOps(doc, [{ op: 'setDocumentInfo', title: '', source: 'https://example.org' }])
    expect(doc.info).toEqual({
      authors: [{ name: 'Ada' }],
      license: 'CC0-1.0',
      source: 'https://example.org',
    })
    doc.undo()
    expect(doc.info?.title).toBe('Harbour')
    doc.undo()
    expect(doc.info).toBeUndefined()
    expect(doc.dirty).toBe(false)
    expect(readImage(doc)).not.toContain('Info:')
    doc.redo()
    expect(doc.info?.title).toBe('Harbour')
  })

  it('a field a PNG cannot hold and a malformed value are refused, nothing changes', async () => {
    const doc = picture()
    const keywords = await applyImageOps(doc, [{ op: 'setDocumentInfo', keywords: ['sea'] }])
    expect(keywords).toMatchObject({ failure: { index: 0, reason: 'unknown_field' } })
    expect(JSON.stringify(keywords)).toContain('a PNG cannot hold it')
    const bad = await applyImageOps(doc, [{ op: 'setDocumentInfo', license: 'MIT OR' }])
    expect(bad).toMatchObject({ failure: { index: 0, reason: 'op_rejected' } })
    expect(doc.info).toBeUndefined()
    expect(doc.history.steps).toHaveLength(0)
  })

  it('a PNG save carries the Info and opening it reads it back', () => {
    const png = encodePng(2, 2, new Uint8Array(16).fill(255))
    expect(withPngInfo(png, undefined)).toBe(png)
    expect(withPngInfo(png, {})).toBe(png)
    const info = {
      title: 'Hafen – 港',
      description: 'A harbour at dawn',
      authors: [{ name: 'Ada' }, { name: 'Bo', role: 'artist' }],
      licenseText: 'All rights reserved',
      source: 'https://example.org/harbour',
    }
    const saved = withPngInfo(png, info)
    // iTXt chunks right after IHDR (8 + 25 bytes), the image data untouched
    expect(String.fromCharCode(...saved.subarray(37, 41))).toBe('iTXt')
    expect(saved.subarray(saved.length - png.length + 33)).toEqual(png.subarray(33))
    expect(readPngInfo(saved)).toEqual({
      title: 'Hafen – 港',
      description: 'A harbour at dawn',
      authors: [{ name: 'Ada' }, { name: 'Bo' }],
      licenseText: 'All rights reserved',
      source: 'https://example.org/harbour',
    })
    // Copyright is the license when it is an SPDX expression
    expect(readPngInfo(withPngInfo(png, { license: 'CC-BY-4.0', licenseText: 'x' }))).toEqual({
      license: 'CC-BY-4.0',
    })
    expect(readPngInfo(png)).toBeUndefined()
    // another program's tEXt chunks read the same
    const text = pngChunk('tEXt', new TextEncoder().encode('Author\0Ada; Bo'))
    const other = concat([png.subarray(0, 33), text, png.subarray(33)])
    expect(readPngInfo(other)).toEqual({ authors: [{ name: 'Ada' }, { name: 'Bo' }] })
    // ISO-8859-1, not windows-1252: 0x80 is U+0080, not €
    const latin = pngChunk('tEXt', concat([new TextEncoder().encode('Title\0A'), [0x80, 0xe9]]))
    expect(readPngInfo(concat([png.subarray(0, 33), latin, png.subarray(33)]))).toEqual({
      title: 'A\u0080é',
    })
  })

  it('a compressed iTXt is read, a malformed keyword is skipped and a save replaces the old Info', () => {
    const png = encodePng(2, 2, new Uint8Array(16).fill(255))
    const at = (...chunks: Uint8Array[]) =>
      concat([png.subarray(0, 33), ...chunks, png.subarray(33)])
    const utf8 = (s: string) => new TextEncoder().encode(s)
    // keyword, NUL, compressed, method 0, no language tag, no translated keyword, zlib text
    const zipped = pngChunk(
      'iTXt',
      concat([utf8('Title'), [0, 1, 0, 0, 0], zlibSync(utf8('Hafen – 港'))]),
    )
    // a keyword longer than PNG's 79 bytes, without its NUL: ignored, never thrown on
    const long = pngChunk('tEXt', new Uint8Array(200_000).fill(0x41))
    const bomb = pngChunk(
      'iTXt',
      concat([utf8('Description'), [0, 1, 0, 0, 0], zlibSync(new Uint8Array(5_000_000))]),
    )
    expect(readPngInfo(at(long, zipped, bomb))).toEqual({ title: 'Hafen – 港' })
    // a second save writes the Info once, and other chunks stay
    const once = withPngInfo(at(zipped, long), { title: 'New' })
    const twice = withPngInfo(once, { title: 'Newer' })
    expect(readPngInfo(twice)).toEqual({ title: 'Newer' })
    const text = new TextDecoder('latin1').decode(twice)
    expect(text.split('iTXtTitle').length).toBe(2)
    expect(text).toContain(`tEXt${'A'.repeat(100)}`)
  })

  it('a zTXt is read, and a save keeps the chunks of the fields that did not change', () => {
    const png = encodePng(2, 2, new Uint8Array(16).fill(255))
    const utf8 = (s: string) => new TextEncoder().encode(s)
    // keyword, NUL, method 0, zlib Latin-1 text
    const copyright = pngChunk('zTXt', concat([utf8('Copyright'), [0, 0], zlibSync(utf8('MIT'))]))
    // a localized title: language tag and translated keyword
    const german = pngChunk(
      'iTXt',
      concat([utf8('Title'), [0, 0, 0], utf8('de'), [0], utf8('Titel'), [0], utf8('Hafen')]),
    )
    const author = pngChunk('tEXt', utf8('Author\0Ada'))
    const source = concat([png.subarray(0, 33), copyright, german, author, png.subarray(33)])
    expect(readPngInfo(source)).toEqual({
      title: 'Hafen',
      license: 'MIT',
      authors: [{ name: 'Ada' }],
    })
    const saved = withPngInfo(source, {
      title: 'Harbour',
      license: 'MIT',
      authors: [{ name: 'Ada' }],
    })
    const has = (chunk: Uint8Array) =>
      new TextDecoder('latin1').decode(saved).includes(new TextDecoder('latin1').decode(chunk))
    expect(has(copyright)).toBe(true)
    expect(has(author)).toBe(true)
    expect(has(german)).toBe(false)
    expect(readPngInfo(saved)).toEqual({
      title: 'Harbour',
      license: 'MIT',
      authors: [{ name: 'Ada' }],
    })
    // the same Info again changes nothing; no Info removes every Info chunk
    expect(withPngInfo(saved, readPngInfo(saved))).toEqual(saved)
    expect(readPngInfo(withPngInfo(saved, undefined))).toBeUndefined()
  })

  it("a picture's compressed text inflates to a bounded total, the last text of each keyword read", () => {
    const png = encodePng(2, 2, new Uint8Array(16).fill(255))
    const at = (...chunks: Uint8Array[]) =>
      concat([png.subarray(0, 33), ...chunks, png.subarray(33)])
    const utf8 = (s: string) => new TextEncoder().encode(s)
    const ztxt = (keyword: string, text: Uint8Array) =>
      pngChunk('zTXt', concat([utf8(keyword), [0, 0], zlibSync(text)]))
    // many long descriptions: only the last is read (the one the Info keeps)
    const long = ztxt('Description', new Uint8Array(200_000).fill(0x61))
    const many = Array.from({ length: 800 }, () => long)
    expect(readPngInfo(at(...many, ztxt('Description', utf8('last'))))).toEqual({
      description: 'last',
    })
    // texts past the per-text limit use up the picture's whole budget: the rest is not read
    const over = ztxt('Description', new Uint8Array(300_000).fill(0x61))
    const spent = at(ztxt('Title', utf8('Early')), ...Array.from({ length: 40 }, () => over))
    // review r5: once the budget is spent, no further compressed text is inflated at all
    inflaters.made = 0
    expect(readPngInfo(spent)).toBeUndefined()
    expect(inflaters.made).toBeLessThan(10)
    // review r5: a text the budget left unread is kept by an edit of another field
    const saved = withPngInfo(spent, { source: 'https://example.com' })
    expect(Buffer.from(saved).includes(Buffer.from(ztxt('Title', utf8('Early'))))).toBe(true)
    // and replaced when the edit sets it
    const titled = withPngInfo(spent, { title: 'Late' })
    expect(Buffer.from(titled).includes(Buffer.from(ztxt('Title', utf8('Early'))))).toBe(false)
    // review r6: a save that encodes the pixels again keeps them too, from the opened file
    const encoded = encodePng(2, 2, new Uint8Array(16).fill(0))
    const again = withPngInfo(encoded, { source: 'https://example.com' }, spent)
    expect(Buffer.from(again).includes(Buffer.from(ztxt('Title', utf8('Early'))))).toBe(true)
    expect(Buffer.from(again).includes(Buffer.from(encoded.subarray(33)))).toBe(true)
  })

  it('a save that encodes the pixels again carries every whole text chunk and refuses a damaged one', () => {
    // review r7: tEXt Software went; a short final tEXt broke the new file
    const png = encodePng(2, 2, new Uint8Array(16).fill(255))
    const software = pngChunk('tEXt', new TextEncoder().encode('Software\0Recorder'))
    const title = pngChunk('tEXt', new TextEncoder().encode('Title\0Harbour'))
    const opened = concat([png.subarray(0, 33), software, title, png.subarray(33)])
    const encoded = encodePng(2, 2, new Uint8Array(16).fill(0))
    const saved = Buffer.from(withPngInfo(encoded, readPngInfo(opened), opened))
    expect(saved.includes(Buffer.from(software))).toBe(true)
    expect(saved.includes(Buffer.from(title))).toBe(true)
    expect(readPngInfo(saved)).toEqual({ title: 'Harbour' })
    // a text chunk whose length runs past the file: the structure is damaged, refused
    const iend = png.length - 12
    const short = concat([png.subarray(0, iend), title.subarray(0, title.length - 1)])
    expect(() => withPngInfo(encoded, undefined, short)).toThrow(/damaged PNG structure/)
    // a whole chunk whose CRC is wrong: refused, named
    const crc = concat([png.subarray(0, 33), title, png.subarray(33)])
    const last = 33 + title.length - 1
    crc[last] = crc[last]! ^ 1
    expect(() => withPngInfo(encoded, undefined, crc)).toThrow(/tEXt chunk "Title" is damaged/)
    expect(() => withPngInfo(encoded, undefined, crc)).toThrow(PngTextError)
  })

  it('a re-encode refuses a source whose chunks do not account for every byte up to IEND', () => {
    // review r8: a final tEXt cut to 8-11 bytes was dropped without a word
    const png = encodePng(2, 2, new Uint8Array(16).fill(255))
    const encoded = encodePng(2, 2, new Uint8Array(16).fill(0))
    const title = pngChunk('tEXt', new TextEncoder().encode('Title\0Harbour'))
    const body = png.subarray(0, png.length - 12)
    for (const cut of [8, 9, 10, 11]) {
      const damaged = concat([body, title.subarray(0, cut)])
      expect(() => withPngInfo(encoded, undefined, damaged)).toThrow(/damaged PNG structure/)
    }
    // bytes after IEND, and no IEND at all
    const trailing = concat([png, new Uint8Array([1, 2, 3])])
    expect(() => withPngInfo(encoded, undefined, trailing)).toThrow(PngTextError)
    expect(() => withPngInfo(encoded, undefined, body)).toThrow(/damaged PNG structure/)
    // review r9: an IEND with bytes in it (its CRC right) was taken and the bytes lost
    const fullEnd = concat([body, pngChunk('IEND', new Uint8Array(8).fill(7))])
    expect(() => withPngInfo(encoded, undefined, fullEnd)).toThrow(/damaged PNG structure/)
    // a whole file still saves
    expect(() => withPngInfo(encoded, undefined, png)).not.toThrow()
  })

  it('a text that gives the Info no value is never read as none, so an edit of another field keeps it', () => {
    // review r6: Author=Alice then Author=; both went when only the source changed
    const png = encodePng(2, 2, new Uint8Array(16).fill(255))
    const alice = pngChunk('tEXt', new TextEncoder().encode('Author\0Alice'))
    const empty = pngChunk('tEXt', new TextEncoder().encode('Author\0;'))
    const file = concat([png.subarray(0, 33), alice, empty, png.subarray(33)])
    const saved = Buffer.from(withPngInfo(file, { ...readPngInfo(file), source: 'https://x.org' }))
    expect(saved.includes(Buffer.from(alice))).toBe(true)
    expect(saved.includes(Buffer.from(empty))).toBe(true)
    // alone it is unread, and kept as well
    const only = concat([png.subarray(0, 33), empty, png.subarray(33)])
    expect(readPngInfo(only)).toBeUndefined()
    const kept = Buffer.from(withPngInfo(only, { source: 'https://x.org' }))
    expect(kept.includes(Buffer.from(empty))).toBe(true)
  })
})
