// SPDX-License-Identifier: Apache-2.0
import { unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { compressPalmDoc, writeKf8 } from '../src/kf8-write'
// the reader the viewer uses, to read our own output back
import { MOBI } from '../src/vendor/foliate-js/mobi.js'
import { PNG, PNG2, sampleBook } from './fixtures'

const u32 = (b: Uint8Array, at: number) =>
  new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at)
const u16 = (b: Uint8Array, at: number) =>
  new DataView(b.buffer, b.byteOffset, b.byteLength).getUint16(at)
const ascii = (b: Uint8Array, at: number, n: number) =>
  String.fromCharCode(...b.subarray(at, at + n))

/** the PalmDB records of a file */
function records(file: Uint8Array): Uint8Array[] {
  const count = u16(file, 76)
  const starts = Array.from({ length: count }, (_, i) => u32(file, 78 + i * 8))
  return starts.map((start, i) => file.subarray(start, starts[i + 1] ?? file.length))
}

/** the EXTH records of record 0: type → values */
function exth(record0: Uint8Array): Map<number, Uint8Array[]> {
  const at = 16 + u32(record0, 20)
  expect(ascii(record0, at, 4)).toBe('EXTH')
  const out = new Map<number, Uint8Array[]>()
  let pos = at + 12
  for (let i = 0; i < u32(record0, at + 8); i++) {
    const type = u32(record0, pos)
    const length = u32(record0, pos + 4)
    out.set(type, [...(out.get(type) ?? []), record0.subarray(pos + 8, pos + length)])
    pos += length
  }
  return out
}

const text = (b: Uint8Array) => new TextDecoder().decode(b)

async function readBack(bytes: Uint8Array) {
  const file = new File([bytes.slice()], 'book.azw3')
  const mobi = new MOBI({ unzlib: unzlibSync })
  const book = await mobi.open(file)
  return { mobi, book }
}

describe('kf8-write', () => {
  it('the AZW3 has PalmDB, MOBI and EXTH headers a Kindle lists as a book', () => {
    const bytes = writeKf8(sampleBook())
    expect(ascii(bytes, 60, 8)).toBe('BOOKMOBI')
    expect(ascii(bytes, 0, 11)).toBe('A_Test_Book')
    const recs = records(bytes)
    const r0 = recs[0]!
    // PalmDOC: compression 2, no encryption, 4096-byte records
    expect(u16(r0, 0)).toBe(2)
    expect(u16(r0, 10)).toBe(4096)
    expect(u16(r0, 12)).toBe(0)
    const textRecords = u16(r0, 8)
    expect(textRecords).toBeGreaterThan(2)
    // MOBI: a book, UTF-8, KF8 (version 8), EXTH present
    expect(ascii(r0, 16, 4)).toBe('MOBI')
    expect(u32(r0, 24)).toBe(2)
    expect(u32(r0, 28)).toBe(65001)
    expect(u32(r0, 36)).toBe(8)
    expect(u32(r0, 128) & 0x40).toBe(0x40)
    // the records the header points at
    const at = (offset: number) => recs[u32(r0, offset)]!
    expect(ascii(at(192), 0, 4)).toBe('FDST')
    expect(ascii(at(200), 0, 4)).toBe('FCIS')
    expect(ascii(at(208), 0, 4)).toBe('FLIS')
    for (const index of [244, 248, 252]) {
      expect(ascii(at(index), 0, 4)).toBe('INDX')
      expect(ascii(at(index), u32(at(index), 4), 4)).toBe('TAGX')
    }
    expect(u32(r0, 260)).toBe(0xffffffff)
    expect(recs.at(-1)).toEqual(Uint8Array.of(0xe9, 0x8e, 0x0d, 0x0a))
    // EXTH: title, authors, language, cdetype EBOK, the cover's resource
    const e = exth(r0)
    expect(text(e.get(503)![0]!)).toBe('A Test Book')
    expect(e.get(100)!.map(text)).toEqual(['Ada Writer', 'Bo Second'])
    expect(text(e.get(524)![0]!)).toBe('en')
    expect(text(e.get(501)![0]!)).toBe('EBOK')
    const cover = u32(e.get(201)![0]!, 0)
    expect(recs[u32(r0, 108) + cover]).toEqual(PNG)
    expect(text(e.get(129)![0]!)).toBe(
      `kindle:embed:${(cover + 1).toString(32).toUpperCase().padStart(4, '0')}`,
    )
    // the title in record 0 where the header says
    expect(text(r0.subarray(u32(r0, 84), u32(r0, 84) + u32(r0, 88)))).toBe('A Test Book')
    // the trailing entries: multibyte only
    expect(u32(r0, 240)).toBe(1)
  })

  it('the text records decompress to the chapters', async () => {
    const book = sampleBook()
    const { mobi } = await readBack(writeKf8(book))
    const parts: Uint8Array[] = []
    for (let i = 0; i < mobi.headers.palmdoc.numTextRecords; i++) {
      const record: Uint8Array = await mobi.loadText(i)
      // every record but the last holds exactly 4096 bytes of text
      if (i < mobi.headers.palmdoc.numTextRecords - 1) expect(record.length).toBe(4096)
      parts.push(record)
    }
    const all = text(Uint8Array.from(parts.flatMap((p) => [...p])))
    // a valid UTF-8 whole: no character cut at a record boundary
    expect(all).not.toContain('�')
    for (const chapter of book.chapters) {
      const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(chapter.xhtml)![1]!
      // the paragraphs come through byte for byte
      expect(all).toContain(
        body.slice(body.indexOf('<p>Paragraph 0'), body.indexOf('<p>Paragraph 29')),
      )
    }
    expect(all).toContain('p { margin: 0 0 1em; }')
  })

  it('our AZW3 reads back with the same chapters, contents and cover', async () => {
    const source = sampleBook()
    const { book } = await readBack(writeKf8(source))
    expect(book.metadata.title).toBe('A Test Book')
    expect(book.metadata.author).toEqual(['Ada Writer', 'Bo Second'])
    expect(book.metadata.language).toEqual(['en'])
    expect(book.sections).toHaveLength(2)
    const docs: Document[] = await Promise.all(
      book.sections.map((s: { createDocument(): Promise<Document> }) => s.createDocument()),
    )
    expect(docs[0]!.querySelector('h1')!.textContent).toBe('Chapter One')
    expect(docs[1]!.querySelector('h1')!.textContent).toBe('Chapter Two')
    expect(docs[0]!.querySelectorAll('p').length).toBe(62)
    expect(docs[0]!.querySelector('img')!.getAttribute('src')).toMatch(
      /^kindle:embed:\w{4}\?mime=image\/png$/,
    )
    expect(docs[0]!.querySelector('link')!.getAttribute('href')).toMatch(
      /^kindle:flow:0001\?mime=text\/css$/,
    )
    // the contents: labels, nesting and where each entry goes
    const toc = book.toc as {
      label: string
      href: string
      subitems?: { label: string; href: string }[]
    }[]
    expect(toc.map((t) => t.label)).toEqual(['Chapter One', 'Chapter Two'])
    expect(toc[0]!.subitems!.map((t) => t.label)).toEqual(['Part B'])
    const partB = await book.resolveHref(toc[0]!.subitems![0]!.href)
    expect(partB!.index).toBe(0)
    expect(partB!.anchor(docs[0]).id).toBe('part-b')
    const two = await book.resolveHref(toc[1]!.href)
    expect(two!.index).toBe(1)
    // a link to another chapter becomes a Kindle position there
    const link = docs[0]!.querySelector('a[href^="kindle:pos"]')!.getAttribute('href')!
    const end = await book.resolveHref(link)
    expect(end!.index).toBe(1)
    expect(end!.anchor(docs[1]).id).toBe('end')
    // the cover and the picture
    const cover = new Uint8Array(await (await book.getCover()).arrayBuffer())
    expect(cover).toEqual(PNG)
    const src = docs[0]!.querySelector('img')!.getAttribute('src')!
    const id = parseInt(/kindle:embed:(\w+)/.exec(src)![1]!, 32)
    expect(new Uint8Array(await book.mobi.loadResource(id - 1))).toEqual(PNG2)
  })

  it('PalmDOC compression round-trips edge cases', () => {
    // repeats (length-distance pairs), space + letter pairs, bytes >= 0x80 and 1-8
    const cases = [
      new TextEncoder()
        .encode('abcabcabcabc hello world hello world \u0001\u0002 é日本 '.repeat(80))
        .slice(0, 4096),
      Uint8Array.of(0, 1, 8, 9, 0x7f, 0x80, 0xff, 32, 32, 0x40, 32, 0x7f, 32),
      new Uint8Array(4096).fill(97),
      new Uint8Array(0),
    ]
    for (const sample of cases) {
      const packed = compressPalmDoc(sample)
      expect([...decompress(packed)]).toEqual([...sample])
    }
    expect(compressPalmDoc(cases[0]!).length).toBeLessThan(cases[0]!.length / 2)
  })
})

/** PalmDOC LZ77, decoded as the MobileRead description says */
function decompress(input: Uint8Array): Uint8Array {
  const out: number[] = []
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!
    if (c >= 1 && c <= 8) for (let n = 0; n < c; n++) out.push(input[++i]!)
    else if (c < 0x80) out.push(c)
    else if (c >= 0xc0) out.push(32, c ^ 0x80)
    else {
      const pair = (c << 8) | input[++i]!
      const distance = (pair >> 3) & 0x7ff
      const length = (pair & 7) + 3
      for (let n = 0; n < length; n++) out.push(out[out.length - distance]!)
    }
  }
  return Uint8Array.from(out)
}
