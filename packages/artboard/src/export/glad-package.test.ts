// SPDX-License-Identifier: Apache-2.0
// The .glad package (docs/spec/editors/design.md, The .glad file).
import { describe, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { gladPackageKind, isGladPackage } from '@gladoffice/platform/zip-head'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { type GladMediaCache, readGlad, writeGlad } from './glad-package'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import { GLADOFFICE_MIME } from './formats'
import { createDocument, createImage, createShape, createText } from '../utils/factory'
import { createMedia } from '../media/media'
import type { ArtboardDocument } from '../types'
import { checkDesign } from '../agent/validate'
import { scoreDataUrl } from '../media/backgroundMusic'

// the decode and the round-trip encode, counted (the real functions run)
vi.mock('@gladoffice/platform/base64', async (original) => {
  const real = await original<typeof import('@gladoffice/platform/base64')>()
  return { ...real, fromBase64: vi.fn(real.fromBase64), toBase64: vi.fn(real.toBase64) }
})

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const MP3 = 'data:audio/mpeg;base64,SUQzBAAAAAAA'
const SVG = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}`

function pictureDoc(): ArtboardDocument {
  const doc = createDocument({ name: 'Photos', width: 800, height: 600 })
  doc.kind = 'design'
  doc.pages[0]!.elements.push(
    createImage({ src: PNG }),
    createImage({ src: PNG, x: 300 }),
    createImage({ src: SVG }),
    createMedia({
      kind: 'audio',
      src: 'data:audio/mpeg;base64,SUQzBAAAAAAA',
      mimeType: 'audio/mpeg',
    }),
  )
  return doc
}

/** the entries of a package, in their order, with whether each is stored */
function entriesOf(bytes: Uint8Array): { name: string; stored: boolean }[] {
  const out: { name: string; stored: boolean }[] = []
  unzipSync(bytes, {
    filter(file) {
      out.push({ name: file.name, stored: file.compression === 0 })
      return false
    },
  })
  return out
}

describe('.glad package', () => {
  it('a .glad is a zip whose first entry is the stored mimetype', async () => {
    const bytes = await writeGlad(pictureDoc())
    const entries = entriesOf(bytes)
    expect(entries[0]).toEqual({ name: 'mimetype', stored: true })
    expect(entries[1]).toEqual({ name: 'kind', stored: true })
    expect(entries[2]).toEqual({ name: 'document.json', stored: false })
    const files = unzipSync(bytes)
    expect(strFromU8(files.mimetype!)).toBe(GLADOFFICE_MIME)
    expect(isGladPackage(bytes)).toBe(true)
    expect(gladPackageKind(bytes)).toBe('design')
    expect(JSON.parse(strFromU8(files['document.json']!)).schema).toBe(6)
  })

  it('a document without a kind writes no kind entry', async () => {
    const bytes = await writeGlad(createDocument({ name: 'x', width: 10, height: 10 }))
    const doc = await readGlad(bytes)
    expect(entriesOf(bytes).map((e) => e.name)).toEqual([
      'mimetype',
      'document.json',
      `pages/${doc.pages[0]!.id}.json`,
    ])
    expect(gladPackageKind(bytes)).toBeUndefined()
  })

  it('pictures move to media once per hash and come back as the same data URLs', async () => {
    const doc = pictureDoc()
    const bytes = await writeGlad(doc)
    const files = unzipSync(bytes)
    const media = Object.keys(files).filter((name) => name.startsWith('media/'))
    expect(media).toHaveLength(3)
    for (const name of media) expect(name).toMatch(/^media\/[0-9a-f]{16}\.(png|svg|mp3)$/)
    const json = strFromU8(files[`pages/${doc.pages[0]!.id}.json`]!)
    expect(json).not.toContain('data:')
    expect(json.match(/"media\/[0-9a-f]{16}\.png"/g)).toHaveLength(2)
    expect(await readGlad(bytes)).toEqual(parseGladOfficeFile(serializeDoc(doc)))
  })

  it('audio-only clips of a MOV or WebM move to media once and come back the same', async () => {
    const doc = createDocument({ width: 100, height: 100 })
    for (const mimeType of ['audio/quicktime', 'audio/webm']) {
      const src = `data:${mimeType};base64,AAAAIGZ0eXBxdCAg`
      for (const x of [0, 50])
        doc.pages[0]!.elements.push({ ...createMedia({ kind: 'audio', src, mimeType }), x })
    }
    const bytes = await writeGlad(doc)
    const media = Object.keys(unzipSync(bytes)).filter((name) => name.startsWith('media/'))
    expect(media.map((name) => name.split('.').pop()).sort()).toEqual(['qta', 'weba'])
    expect(await readGlad(bytes)).toEqual(parseGladOfficeFile(serializeDoc(doc)))
  })

  it('two clips of one piece share one stored score', async () => {
    // a background music's score and two music clips' (docs/spec/video.md, 1, Score snapshot)
    const score = scoreDataUrl('{"format": "gladmusic", "schema": 2}\n')
    const clip = (id: string, start: number) => ({
      ...{ id, track: 'music' as const, src: MP3, name: 'Theme', start, duration: 1000 },
      ...{ piece: 'theme-01', score },
    })
    const doc: ArtboardDocument = {
      ...createDocument({ name: 'Clip', width: 100, height: 100 }),
      kind: 'video',
      audio: [clip('a', 0), clip('b', 1000), { ...clip('c', 2000), score: 'data:text/plain,x' }],
    }
    const music = createMedia({ kind: 'audio', src: MP3, mimeType: 'audio/mpeg', name: 'm' })
    music.music = { piece: 'theme-01', name: 'Theme', score, edited: true }
    doc.pages[0]!.elements = [music]
    const bytes = await writeGlad(doc)
    const files = unzipSync(bytes)
    const scores = Object.keys(files).filter((name) => name.endsWith('.gladmusic'))
    expect(scores).toHaveLength(1)
    expect(entriesOf(bytes).find((e) => e.name === scores[0])!.stored).toBe(false)
    const audio = JSON.parse(strFromU8(files['document.json']!)).audio
    expect(audio.slice(0, 2).map((c: { score: string }) => c.score)).toEqual([scores[0], scores[0]])
    const back = await readGlad(bytes)
    expect(back.audio!.map((c) => c.score)).toEqual([score, score, undefined])
    // a malformed score is dropped and its clip kept; the background music keeps its own
    expect(back.audio![2]).toMatchObject({ id: 'c', piece: 'theme-01' })
    expect((back.pages[0]!.elements[0] as typeof music).music).toEqual(music.music)
  })

  it('compressed media are stored, others deflated', async () => {
    const entries = entriesOf(await writeGlad(pictureDoc()))
    const stored = (ext: string) => entries.find((e) => e.name.endsWith(`.${ext}`))!.stored
    expect(stored('png')).toBe(true)
    expect(stored('mp3')).toBe(true)
    expect(stored('svg')).toBe(false)
  })

  it('a data URL of an unknown type or non-canonical base64 stays inline', async () => {
    const doc = createDocument({ name: 'x', width: 10, height: 10 })
    doc.pages[0]!.elements.push(
      createImage({ src: 'data:image/x-icon;base64,AAAA' }),
      createImage({ src: 'data:image/png;base64,AB==' }),
    )
    const bytes = await writeGlad(doc)
    expect(Object.keys(unzipSync(bytes)).some((n) => n.startsWith('media/'))).toBe(false)
    expect(await readGlad(bytes)).toEqual(parseGladOfficeFile(serializeDoc(doc)))
  })

  it('an unchanged document saves to the same bytes', async () => {
    const doc = pictureDoc()
    expect(await writeGlad(doc)).toEqual(await writeGlad(structuredClone(doc)))
  })

  it('a second write of an unchanged document decodes and hashes no medium again', async () => {
    const cache: GladMediaCache = new Map()
    const doc = pictureDoc()
    const first = await writeGlad(doc, cache)
    vi.mocked(fromBase64).mockClear()
    vi.mocked(toBase64).mockClear()
    const digest = vi.spyOn(crypto.subtle, 'digest')
    try {
      // a recovery copy serializes the document again: new strings, the same media
      const second = await writeGlad(structuredClone(doc), cache)
      expect(fromBase64).not.toHaveBeenCalled()
      expect(toBase64).not.toHaveBeenCalled()
      expect(digest).not.toHaveBeenCalled()
      expect(second).toEqual(first)
    } finally {
      digest.mockRestore()
    }
    // the same bytes as a write without a cache
    expect(first).toEqual(await writeGlad(doc))
  })

  it('a medium many elements share is encoded once on open, not once per reference', async () => {
    // a 100-page deck with one 3 MiB background made 400 MiB of base64 text
    const doc = pictureDoc()
    for (let i = 0; i < 20; i++) doc.pages[0]!.elements.push(createImage({ src: PNG, x: i }))
    const bytes = await writeGlad(doc)
    vi.mocked(toBase64).mockClear()
    const back = await readGlad(bytes)
    const pngs = back.pages[0]!.elements.filter(
      (element) => element.type === 'image' && element.src === PNG,
    )
    expect(pngs).toHaveLength(22)
    // one encoding per distinct medium (the PNG, the SVG and the sound)
    expect(toBase64).toHaveBeenCalledTimes(3)
  })

  it('the media cache keeps only the media of the last write', async () => {
    const cache: GladMediaCache = new Map()
    const doc = pictureDoc()
    // a URL that stays inline holds no bytes
    doc.pages[0]!.elements.push(createImage({ src: 'data:image/png;base64,AB==' }))
    await writeGlad(doc, cache)
    expect(cache.size).toBe(3)
    // the pictures are deleted: their bytes leave the cache with the next write
    doc.pages[0]!.elements = doc.pages[0]!.elements.filter((element) => element.type !== 'image')
    await writeGlad(doc, cache)
    expect([...cache.keys()]).toEqual(['SUQzBAAAAAAA'])
  })

  it('refuses a plain JSON file, a zip without the mimetype and schema 5', async () => {
    const json = JSON.stringify({ ...createDocument({ name: 'x', width: 1, height: 1 }) })
    await expect(readGlad(new TextEncoder().encode(json))).rejects.toThrow(
      'Not a valid .glad design file: not a GladOffice package',
    )
    const noMime = zipSync({ 'document.json': new TextEncoder().encode(json) })
    await expect(readGlad(noMime)).rejects.toThrow('not a GladOffice package')
    const mimetype: [Uint8Array, { level: 0 }] = [
      new TextEncoder().encode(GLADOFFICE_MIME),
      { level: 0 },
    ]
    const schema5 = zipSync({
      mimetype,
      'document.json': new TextEncoder().encode(JSON.stringify({ ...JSON.parse(json), schema: 5 })),
    })
    await expect(readGlad(schema5)).rejects.toThrow('schema is not 6')
    await expect(readGlad(zipSync({ mimetype }))).rejects.toThrow('no document.json')
  })

  it('a file made with a newer GladOffice is refused, never opened with fields dropped', async () => {
    const doc = {
      ...createDocument({ name: 'x', width: 1, height: 1 }),
      schema: 7,
      slideTimeline: [],
    }
    const newer = zipSync({
      mimetype: [new TextEncoder().encode(GLADOFFICE_MIME), { level: 0 }],
      'document.json': new TextEncoder().encode(JSON.stringify(doc)),
    })
    await expect(readGlad(newer)).rejects.toThrow(
      'This design was made with a newer GladOffice (file schema 7; this version reads 6). Update GladOffice to open it.',
    )
    // the one newer-file error of every format, which the shell words (docs/format/README.md)
    await expect(readGlad(newer)).rejects.toMatchObject({
      code: 'newer_format',
      format: 'glad',
      fileSchema: 7,
      appSchema: 6,
    })
  })

  it('a writer writes the lowest minor the file uses: none for a file of minor 0', async () => {
    const files = unzipSync(await writeGlad(createDocument({ name: 'x', width: 1, height: 1 })))
    const json = JSON.parse(new TextDecoder().decode(files['document.json']))
    expect(json).toMatchObject({ format: 'glad', schema: 6 })
    expect(json).not.toHaveProperty('minor')
  })

  it('a media file whose bytes do not match its name is refused', async () => {
    const files = unzipSync(await writeGlad(pictureDoc()))
    const png = Object.keys(files).find((name) => name.endsWith('.png'))!
    files[png] = new Uint8Array([1, 2, 3])
    const swapped = zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, data]) => [name, [data, { level: 0 }] as const]),
      ) as Zippable,
    )
    await expect(readGlad(swapped)).rejects.toThrow(`${png} does not match its contents`)
  })

  it('an unknown field is refused with its path, at document, page and element level', async () => {
    const doc = createDocument({ name: 'x', width: 10, height: 10 })
    doc.pages[0]!.elements.push(createShape())
    const stray = [
      [{ ...doc, slideTimeline: [] }, 'slideTimeline'],
      [{ ...doc, pages: [{ ...doc.pages[0]!, pauses: [] }] }, 'pages[0].pauses'],
      [
        { ...doc, pages: [{ ...doc.pages[0]!, elements: [{ ...createShape(), note: 'x' }] }] },
        'pages[0].elements[0].note',
      ],
      [{ ...doc, extensions: [1] }, 'extensions (not a JSON object)'],
    ] as const
    for (const [bad, path] of stray)
      expect(() => parseGladOfficeFile(JSON.stringify(bad))).toThrow(
        `Not a valid .glad design file: unknown field ${path}; another tool's data belongs in "extensions"`,
      )
  })

  it('the design check names an unknown field, as the reader refuses it', () => {
    const doc = createDocument({ name: 'x', width: 10, height: 10 })
    doc.pages[0]!.elements.push({ ...createShape(), note: 'x' } as never)
    expect(checkDesign(doc).errors).toContain(
      'unknown field pages[0].elements[0].note; another tool\'s data belongs in "extensions"',
    )
  })

  it('extensions round-trip verbatim at document, page and element level', async () => {
    const doc = createDocument({ name: 'x', width: 10, height: 10 })
    const mine = { 'com.example': { rotation: 0, nested: [1, { a: null }], src: PNG } }
    doc.extensions = mine
    doc.pages[0]!.extensions = { pauses: [1200, 3400] }
    doc.pages[0]!.elements.push({ ...createShape(), extensions: { segment: 'intro' } })
    const read = await readGlad(await writeGlad(doc))
    expect(read.extensions).toEqual(mine)
    expect(read.pages[0]!.extensions).toEqual({ pauses: [1200, 3400] })
    expect(read.pages[0]!.elements[0]!.extensions).toEqual({ segment: 'intro' })
    expect(read).toEqual(parseGladOfficeFile(serializeDoc(doc)))
  })

  it('a media path with no entry stays a plain string, and the checks clear it', async () => {
    const doc = createDocument({ name: 'x', width: 10, height: 10 })
    const text = createText({ text: 'media/0123456789abcdef.png' })
    doc.pages[0]!.elements.push(text, createShape())
    const read = await readGlad(await writeGlad(doc))
    expect(read.pages[0]!.elements[0]).toMatchObject({ text: 'media/0123456789abcdef.png' })
  })
})
