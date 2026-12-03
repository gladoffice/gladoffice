// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { routeFile } from '../src/route-file'
import { documentKind, sniffFile } from '../src/unknown-file'
import { gladFile } from './glad-file'

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((part) => (typeof part === 'string' ? [...strToU8(part)] : part)))
const padded = (head: Uint8Array, size = 512) => {
  const out = new Uint8Array(Math.max(size, head.length))
  out.set(head)
  return out
}
const file = (name: string, data: Uint8Array, mimeType = '') => ({ name, mimeType, bytes: data })

/** a ZIP whose entries are stored, `mimetype` first as EPUB and OpenDocument put it */
const zip = (entries: Record<string, string>) =>
  zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([name, text]) => [name, [strToU8(text), { level: 0 }]]),
    ),
  )

/** the first 20 bytes of a real GLB (a cube): magic, version 2, total length 812, a JSON chunk */
const glbHead = bytes('glTF', [2, 0, 0, 0, 0x2c, 3, 0, 0, 0x68, 2, 0, 0], 'JSON')

const png = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13], 'IHDR')

describe('sniffing', () => {
  it('magic bytes name ZIP, EPUB, MP4, PDF, PNG and the other listed formats', () => {
    const tar = new Uint8Array(1024)
    tar.set(strToU8('ustar'), 257)
    const ico = padded(bytes([0, 0, 1, 0, 1, 0, 16, 16, 0, 0]))
    const bmp = padded(bytes('BM', [0, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0]))
    const pe = padded(bytes('MZ'), 256)
    pe.set([0x80], 0x3c)
    pe.set(strToU8('PE\0\0'), 0x80)
    const cases: [string, Uint8Array][] = [
      ['zip', zip({ 'a.txt': 'hello' })],
      ['epub', zip({ mimetype: 'application/epub+zip', 'META-INF/container.xml': '<x/>' })],
      ['odt', zip({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': '' })],
      ['ods', zip({ mimetype: 'application/vnd.oasis.opendocument.spreadsheet' })],
      ['odp', zip({ mimetype: 'application/vnd.oasis.opendocument.presentation' })],
      ['jar', zip({ 'META-INF/MANIFEST.MF': 'Manifest-Version: 1.0' })],
      ['apk', zip({ 'AndroidManifest.xml': '' })],
      ['pdf', bytes('%PDF-1.7\n')],
      ['png', png],
      ['jpeg', bytes([0xff, 0xd8, 0xff, 0xe0])],
      ['gif', bytes('GIF89a')],
      ['webp', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ')],
      ['bmp', bmp],
      ['ico', ico],
      ['tiff', bytes([0x49, 0x49, 0x2a, 0])],
      ['psd', bytes('8BPS')],
      ['heic', bytes([0, 0, 0, 24], 'ftypheic')],
      ['avif', bytes([0, 0, 0, 24], 'ftypavif')],
      ['mp4', bytes([0, 0, 0, 24], 'ftypisom')],
      ['mov', bytes([0, 0, 0, 20], 'ftypqt  ')],
      ['webm', bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84], 'webm')],
      ['mkv', bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x88], 'matroska')],
      ['mp3', bytes('ID3', [4, 0, 0])],
      ['mp3', bytes([0xff, 0xfb, 0x90, 0x64])],
      ['wav', bytes('RIFF', [0, 0, 0, 0], 'WAVEfmt ')],
      ['flac', bytes('fLaC')],
      ['ogg', bytes('OggS')],
      ['midi', bytes('MThd', [0, 0, 0, 6])],
      ['7z', bytes([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])],
      ['rar', bytes('Rar!', [0x1a, 0x07, 0])],
      ['gzip', bytes([0x1f, 0x8b, 8])],
      ['tar', tar],
      ['ttf', padded(bytes([0, 1, 0, 0, 0, 12]), 64)],
      ['otf', padded(bytes('OTTO', [0, 10]), 64)],
      ['woff', bytes('wOFF')],
      ['woff2', bytes('wOF2')],
      ['sqlite', bytes('SQLite format 3', [0])],
      ['elf', bytes([0x7f], 'ELF')],
      ['pe', pe],
      ['macho', bytes([0xcf, 0xfa, 0xed, 0xfe])],
      ['wasm', bytes([0], 'asm', [1, 0, 0, 0])],
      ['cfb', padded(bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))],
      ['rtf', bytes('{\\rtf1\\ansi hello}')],
      ['glb', glbHead],
    ]
    for (const [id, data] of cases) expect(sniffFile(data)?.id, id).toBe(id)
    expect(sniffFile(bytes('hello world'))).toBeUndefined()
    expect(sniffFile(bytes([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 52]))).toBeUndefined()
    // the label is the format's own name; the kind is whatever opens it on this build
    expect(sniffFile(png)).toEqual({ id: 'png', label: 'PNG', kind: 'image' })
    expect(sniffFile(bytes([0x7f], 'ELF'))).toEqual({ id: 'elf', label: 'ELF' })
  })

  it('only a real GLB header names glTF binary; four bytes glTF alone do not', () => {
    expect(sniffFile(glbHead)?.id).toBe('glb')
    // the magic followed by bytes that are not a GLB header: version, length or chunk wrong
    expect(
      sniffFile(bytes('glTF', [0x13, 0x37, 0xff, 0xfe, 0, 1, 2, 3, 4, 5, 6, 7], 'JSON')),
    ).toBeUndefined()
    expect(sniffFile(bytes('glTF', [2, 0, 0, 0]))).toBeUndefined()
    expect(
      sniffFile(bytes('glTF', [2, 0, 0, 0, 0x2c, 3, 0, 0, 0x68, 2, 0, 0], 'BIN', [0])),
    ).toBeUndefined()
    expect(
      sniffFile(bytes('glTF', [2, 0, 0, 0, 4, 0, 0, 0, 0x68, 2, 0, 0], 'JSON')),
    ).toBeUndefined()
  })

  it('an ISO file is HEIC or AVIF by any of its brands, AVIF first', () => {
    // a HEIF image whose major brand is the generic mif1: its compatible brands decide
    expect(sniffFile(bytes([0, 0, 0, 24], 'ftypmif1', [0, 0, 0, 0], 'mif1heic'))?.id).toBe('heic')
    expect(sniffFile(bytes([0, 0, 0, 28], 'ftypmif1', [0, 0, 0, 0], 'mif1avifmiaf'))?.id).toBe(
      'avif',
    )
    expect(sniffFile(bytes([0, 0, 0, 24], 'ftypavif', [0, 0, 0, 0], 'avifmif1'))?.id).toBe('avif')
    // a brand past the ftyp box's own size is not one of its brands
    expect(sniffFile(bytes([0, 0, 0, 16], 'ftypisom', [0, 0, 0, 0], 'heic'))?.id).toBe('mp4')
    expect(sniffFile(bytes([0, 0, 0, 20], 'ftypM4A ', [0, 0, 0, 0], 'isom'))?.id).toBe('m4a')
  })

  it('a ZIP holding an OOXML or EPUB part is named by what it holds', () => {
    const types = '<Types/>'
    expect(sniffFile(zip({ '[Content_Types].xml': types, 'word/document.xml': '' }))).toMatchObject(
      { id: 'docx', kind: 'docs' },
    )
    expect(sniffFile(zip({ '[Content_Types].xml': types, 'xl/workbook.xml': '' }))).toMatchObject({
      id: 'xlsx',
      kind: 'sheets',
    })
    expect(
      sniffFile(zip({ '[Content_Types].xml': types, 'ppt/presentation.xml': '' })),
    ).toMatchObject({ id: 'pptx', kind: 'slides' })
    expect(sniffFile(zip({ mimetype: 'application/epub+zip' }))).toMatchObject({
      id: 'epub',
      kind: 'ebook',
    })
    // without `mimetype` first, the container and package files still say EPUB
    expect(
      sniffFile(zip({ 'META-INF/container.xml': '<c/>', 'OEBPS/book.opf': '<p/>' })),
    ).toMatchObject({ id: 'epub' })
    expect(sniffFile(zip({ 'a.txt': 'x' }))).toMatchObject({ id: 'zip', kind: 'archive' })
    expect(sniffFile(zip({ 'META-INF/MANIFEST.MF': 'x' }))).toMatchObject({
      id: 'jar',
      kind: 'archive',
    })
  })
})

describe('routing', () => {
  it('a file with a wrong or missing extension opens in the editor its bytes name', async () => {
    expect(await routeFile(file('photo.dat', png))).toEqual({
      kind: 'image',
      sniffed: { id: 'png', label: 'PNG', kind: 'image' },
    })
    expect(
      (await routeFile(file('report', zip({ '[Content_Types].xml': '', 'word/a.xml': '' }))))?.kind,
    ).toBe('docs')
    expect((await routeFile(file('clip.bin', bytes([0, 0, 0, 24], 'ftypisom'))))?.kind).toBe(
      'video',
    )
    expect((await routeFile(file('scan', bytes('%PDF-1.4\n%\xe2\xe3'))))?.kind).toBe('pdf')
    // RTF is text, but its bytes name Docs before the text check
    expect((await routeFile(file('letter', bytes('{\\rtf1 hi}'))))?.kind).toBe('docs')
    // a name the shell knows wins, and says nothing
    expect(await routeFile(file('photo.png', png))).toEqual({ kind: 'image' })
    expect(await routeFile(file('notes.txt', png))).toEqual({ kind: 'code' })
  })

  it('a .glad package without a name or type opens in the design editor', async () => {
    // the stored mimetype names it (docs/spec/editors/design.md, The .glad file)
    const route = await routeFile(file('download', await gladFile({ kind: 'video' })))
    expect(route).toMatchObject({ kind: 'design', sniffed: { id: 'glad' } })
  })
  it('text opens in Code & Text whatever the extension', async () => {
    const text = bytes('key = value\nname = GladOffice\n')
    for (const name of [
      'settings.conf',
      'README',
      'data.bin',
      'archive.rar',
      'program.exe',
      'x.db',
    ])
      expect(await routeFile(file(name, text)), name).toEqual({ kind: 'code' })
    expect(await routeFile(file('blob', text, 'application/x-unknown'))).toEqual({ kind: 'code' })
    // not UTF-8: the legacy reader, loaded for this file only, says it is text (GBK here)
    const gbk = bytes('name = ', [0xd6, 0xd0, 0xce, 0xc4], '\n')
    expect(await routeFile(file('legacy.dat', gbk))).toEqual({ kind: 'code' })
  })

  it('anything else routes to the hex viewer', async () => {
    const binary = bytes([0x00, 0x13, 0x37, 0xff, 0xfe, 0x01, 0x80])
    expect(await routeFile(file('data.bin', binary))).toEqual({ kind: 'hex' })
    expect(await routeFile(file('program', bytes([0x7f], 'ELF', [2, 1, 1, 0])))).toEqual({
      kind: 'hex',
    })
    expect(await routeFile(file('old.rar', bytes('Rar!', [0x1a, 0x07, 0])))).toEqual({
      kind: 'hex',
    })
    // the old notice stays for an empty file
    expect(await routeFile(file('empty.bin', new Uint8Array()))).toBeUndefined()
  })
})

it('skips legacy routing for a package over its entry limit', async () => {
  const extras = Object.fromEntries(
    Array.from({ length: 20_000 }, (_, i) => [`part${i}`, new Uint8Array()]),
  )
  const archive = zipSync({ 'document.json': strToU8('{"kind":"video"}'), ...extras }, { level: 0 })
  expect(await documentKind(archive)).toBeUndefined()
})
