// SPDX-License-Identifier: Apache-2.0
// The song's metadata (owner decision, 2026-12-03; docs/format/gladmusic.md, The song's
// metadata; docs/spec/music/format-ops.md, Song metadata): the common metadata and the
// transcription record in `meta`, and the setMeta op's fields.
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import {
  MusicFileError,
  applyMusicOps,
  newScore,
  parseMusicFile,
  readMusicFile,
  serializeText,
  soundTags,
  type MusicDoc,
} from '../src'
import { gladmusicSchema } from '../src/file-schema'

const FULL = {
  title: 'Harbour Song',
  description: 'A song for the harbour',
  keywords: ['folk', 'sea'],
  authors: [
    { name: 'Ann Lee', role: 'composer' },
    { name: 'Bo Chen', role: 'lyricist' },
  ],
  license: 'CC-BY-4.0',
  licenseText: 'Credit the harbour choir',
  source: 'https://example.org/harbour',
  language: ['en', 'zh-Hans'],
}
const TRANSCRIBED = {
  title: 'Air',
  licenseText: 'Public domain',
  source: 'https://example.org/scan',
  transcription: {
    edition: 'First edition',
    deviations: [{ kind: 'dropped', what: 'trill' }],
    others: [{ url: 'https://example.org/other', license: 'CC0' }],
    record: 'https://example.org/record.json',
  },
}

/** A file of `newScore` with `meta` and `minor` as given. */
function fileWith(meta: unknown, minor?: number): string {
  const file = JSON.parse(serializeText(newScore()))
  const { format, schema, minor: _minor, ...rest } = file
  return JSON.stringify({ format, schema, ...(minor ? { minor } : {}), ...rest, meta })
}
const fileError = (text: string) => {
  try {
    parseMusicFile(text)
  } catch (error) {
    // the message starts with the path
    if (error instanceof MusicFileError) return error.message
    throw error
  }
  throw new Error('the file was accepted')
}
const applied = (doc: MusicDoc, ops: unknown[]) => {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
const refusal = (doc: MusicDoc, ops: unknown[]) => {
  const result = applyMusicOps(doc, ops)
  if (!('failure' in result)) throw new Error('the batch was accepted')
  return result.failure.error
}
const valid = new Ajv2020({ strict: false }).compile(gladmusicSchema())

describe('song metadata', () => {
  it('a .gladmusic saved with the language en-USA opens with it', () => {
    const meta = { title: 'Air', language: ['en-USA'] }
    const file = fileWith(meta)
    expect(valid(JSON.parse(file))).toBe(true)
    expect(parseMusicFile(file).meta).toEqual(meta)
  })

  it('the common metadata round-trips in field order', () => {
    const doc = parseMusicFile(fileWith(FULL))
    expect(doc.meta).toEqual(FULL)
    const text = serializeText(doc)
    const file = JSON.parse(text)
    // the metadata needs no minor of its own
    expect(file).not.toHaveProperty('minor')
    expect(Object.keys(file.meta)).toEqual([
      'title',
      'description',
      'keywords',
      'authors',
      'license',
      'licenseText',
      'source',
      'language',
    ])
    // a field a line when meta does not fit on one line
    expect(text).toContain('  "meta": {\n    "title": "Harbour Song",\n')
    expect(text).toContain('\n    "keywords": ["folk", "sea"],\n')
    expect(parseMusicFile(text)).toEqual(doc)
    expect(serializeText(parseMusicFile(text))).toBe(text)
    expect(valid(file)).toBe(true)
    // the transcription record after the common fields
    const transcribed = serializeText(parseMusicFile(fileWith(TRANSCRIBED)))
    expect(Object.keys(JSON.parse(transcribed).meta)).toEqual([
      'title',
      'licenseText',
      'source',
      'transcription',
    ])
    expect(parseMusicFile(transcribed).meta).toEqual(TRANSCRIBED)
    expect(valid(JSON.parse(transcribed))).toBe(true)
  })

  it('the earlier composer and source object are refused', () => {
    expect(fileError(fileWith({ title: 'Ode', composer: 'Ann' }))).toBe(
      'meta.composer: unknown field',
    )
    expect(
      fileError(fileWith({ title: 'Air', source: { url: 'https://x.org', license: 'CC0' } })),
    ).toMatch(/^meta\.source: /)
    expect(valid(JSON.parse(fileWith({ title: 'Ode', composer: 'Ann' })))).toBe(false)
  })

  it('a malformed meta field is refused with its path', () => {
    expect(fileError(fileWith({ title: 'A', authors: [{ name: '' }] }))).toMatch(
      /^meta\.authors\[0\]\.name: /,
    )
    expect(fileError(fileWith({ title: 'A', license: 'MIT OR' }))).toMatch(/^meta\.license: /)
    expect(fileError(fileWith({ title: 'A', language: ['en', 'not a tag'] }))).toMatch(
      /^meta\.language\[1\]: /,
    )
    expect(fileError(fileWith({ title: 'A', authors: [{ name: 'B', age: 3 }] }))).toMatch(
      /^meta\.authors\[0\]\.age: /,
    )
    expect(fileError(fileWith({ title: 'A', mood: 'calm' }))).toBe('meta.mood: unknown field')
    expect(fileError(fileWith({ title: 'A', transcription: { deviations: [], x: 1 } }))).toBe(
      'meta.transcription.x: unknown field',
    )
    expect(fileError(fileWith({ keywords: ['x'] }))).toMatch(/^meta\.title: /)
    expect(valid(JSON.parse(fileWith({ title: 'A', license: 3 })))).toBe(false)
  })

  it('a title XML cannot hold is refused', () => {
    expect(fileError(fileWith({ title: 'Ode\u0001' }))).toMatch(/^meta\.title: /)
    expect(fileError(fileWith({ title: 'Ode \ud83c' }))).toMatch(/^meta\.title: /)
    expect(fileError(fileWith({ title: 'x'.repeat(201) }))).toMatch(/^meta\.title: /)
    expect(parseMusicFile(fileWith({ title: 'Ode\tto joy 🎵' })).meta.title).toBe('Ode\tto joy 🎵')
  })

  it("a newer minor's unknown meta key is ignored", () => {
    const { doc, newer } = readMusicFile(fileWith({ title: 'A', mood: 'calm', keywords: ['x'] }, 9))
    expect(newer).toEqual({ schema: 2, minor: 9 })
    expect(doc.meta).toEqual({ title: 'A', keywords: ['x'] })
  })

  it("a newer minor's unknown key inside an author is ignored; a bad name is not", () => {
    const authors = [{ name: 'Ana', future: 1 }]
    expect(readMusicFile(fileWith({ title: 'A', authors }, 9)).doc.meta.authors).toEqual([
      { name: 'Ana' },
    ])
    expect(fileError(fileWith({ title: 'A', authors }))).toMatch(/^meta\.authors\[0\]\.future: /)
    expect(fileError(fileWith({ title: 'A', authors: [{ name: '' }] }, 9))).toMatch(
      /^meta\.authors\[0\]\.name: /,
    )
  })
})

describe('soundTags', () => {
  it("a render's tags are the song's whole metadata, without the transcription", () => {
    expect(soundTags({ ...FULL, transcription: { deviations: [] } })).toEqual(FULL)
  })
})

describe('setMeta', () => {
  it('setMeta sets and removes the common metadata', () => {
    const { title: _title, ...fields } = FULL
    const doc = applied(newScore(), [{ op: 'setMeta', title: 'Harbour Song', ...fields }])
    expect(doc.meta).toEqual(FULL)
    const less = applied(doc, [{ op: 'setMeta', keywords: [], licenseText: '', language: ['de'] }])
    expect(less.meta).toEqual({
      title: 'Harbour Song',
      description: 'A song for the harbour',
      authors: FULL.authors,
      license: 'CC-BY-4.0',
      source: 'https://example.org/harbour',
      language: ['de'],
    })
    // an `author` role is the default and is not stored
    const plain = applied(doc, [{ op: 'setMeta', authors: [{ name: 'Cy', role: 'author' }] }])
    expect(plain.meta.authors).toEqual([{ name: 'Cy' }])
  })

  it('setMeta refuses a malformed field as setDocumentInfo does', () => {
    expect(refusal(newScore(), [{ op: 'setMeta', license: 'MIT OR' }])).toMatch(
      /setMeta: license is not valid/,
    )
    expect(
      refusal(newScore(), [
        { op: 'setMeta', authors: [{ name: 'A' }, { name: '' }], language: ['x y'] },
      ]),
    ).toMatch(/setMeta: authors\[1\]\.name, language\[0\] are not valid/)
    expect(refusal(newScore(), [{ op: 'setMeta', composer: 'Ann' }])).toMatch(/composer/)
    // the title as the reader checks it: MusicXML cannot hold a control character
    expect(refusal(newScore(), [{ op: 'setMeta', title: 'Ode\u0001' }])).toMatch(
      /setMeta: title is not valid/,
    )
    expect(refusal(newScore(), [{ op: 'setMeta', title: 'Ode \udc00' }])).toMatch(
      /setMeta: title is not valid/,
    )
  })
})
