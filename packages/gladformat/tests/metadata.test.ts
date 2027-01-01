// SPDX-License-Identifier: Apache-2.0
// The common metadata every format carries (docs/format/README.md, Common metadata).
import { describe, expect, it } from 'vitest'
import {
  AUTHOR_ROLES,
  METADATA_FIELDS,
  METADATA_JSON_SCHEMA,
  artistNames,
  authorNames,
  cleanMetadata,
  unwritable,
  writableText,
  isEmptyMetadata,
  isSpdxExpression,
  isStrictLanguageTag,
  rightsIn,
  joinList,
  keepRicherMetadata,
  readMetadata,
  sameMetadata,
  splitKeywords,
  splitNames,
  type Metadata,
} from '../src/metadata'

const problems = (raw: unknown) => {
  const out: string[] = []
  const meta = readMetadata(raw, (path) => out.push(path))
  return { meta, out }
}

describe('common metadata', () => {
  it('reads every field and writes them back in field order', () => {
    const raw = {
      language: ['zh-Hans', 'en'],
      source: 'https://example.org/score',
      licenseText: 'https://example.org/terms',
      license: 'CC-BY-4.0',
      authors: [{ name: 'Ana' }, { name: 'Bo', role: 'composer' }],
      keywords: ['song', 'folk'],
      description: 'A short song',
      title: 'Harbour',
    }
    const { meta, out } = problems(raw)
    expect(out).toEqual([])
    expect(Object.keys(cleanMetadata(meta))).toEqual([...METADATA_FIELDS])
    expect(cleanMetadata(meta).authors).toEqual([{ name: 'Ana' }, { name: 'Bo', role: 'composer' }])
  })

  it('the role author is the default and is left out', () => {
    const { meta } = problems({ authors: [{ name: 'Ana', role: 'author' }] })
    expect(cleanMetadata(meta)).toEqual({ authors: [{ name: 'Ana' }] })
    expect(AUTHOR_ROLES[0]).toBe('author')
  })

  it('an unknown role is kept and counts as author', () => {
    const { meta, out } = problems({ authors: [{ name: 'Cy', role: 'narrator' }] })
    expect(out).toEqual([])
    expect(meta.authors).toEqual([{ name: 'Cy', role: 'narrator' }])
    expect(authorNames(meta, 'author')).toEqual(['Cy'])
  })

  it('malformed values are reported by path and left out', () => {
    const { meta, out } = problems({
      title: 3,
      keywords: 'a, b',
      language: 'en',
      authors: [{ name: '' }, { name: 'Ana', role: 'bad role!' }, { name: 'Bo', age: 3 }],
      license: 'MIT OR',
    })
    expect(out).toEqual([
      'title',
      'keywords',
      'authors[0].name',
      'authors[1].role',
      'authors[2].age',
      'license',
      'language',
    ])
    expect(meta).toEqual({ authors: [{ name: 'Ana' }, { name: 'Bo' }] })
  })

  it('a value that is not an object reads as no metadata', () => {
    expect(problems([1]).out).toEqual([''])
    expect(problems(undefined)).toEqual({ meta: {}, out: [] })
  })

  it('empty strings and empty items are no value', () => {
    const { meta, out } = problems({ title: '', keywords: ['', 'a'], language: [] })
    expect(out).toEqual([])
    expect(cleanMetadata(meta)).toEqual({ keywords: ['a'] })
    expect(isEmptyMetadata({ title: '', keywords: [] })).toBe(true)
  })

  it('cuts a string over its limit and reports it', () => {
    const { meta, out } = problems({ title: 'x'.repeat(5000), description: 'y'.repeat(5000) })
    expect(out).toEqual(['title'])
    expect(meta.title).toHaveLength(4096)
    expect(meta.description).toHaveLength(5000)
  })

  it('a one-word licence text read from another format stays a text', () => {
    for (const license of ['MIT', 'ISC', 'CC-BY-4.0', 'LicenseRef-Own', 'MIT OR Apache-2.0'])
      expect(rightsIn(license)).toEqual({ license })
    for (const licenseText of [
      'Proprietary',
      'Proprietary ',
      'mine',
      'Public domain',
      'https://example.org/terms',
    ])
      expect(rightsIn(licenseText)).toEqual({ licenseText })
  })

  it('checks SPDX syntax and BCP 47 tags', () => {
    for (const ok of [
      'MIT',
      'CC-BY-4.0',
      'GPL-2.0+',
      '(MIT OR Apache-2.0) AND CC0-1.0',
      'Apache-2.0 WITH LLVM-exception',
      'LicenseRef-Own',
      'DocumentRef-x:LicenseRef-y',
    ])
      expect(isSpdxExpression(ok), ok).toBe(true)
    for (const bad of [
      '',
      'MIT OR',
      '(MIT',
      'MIT)',
      'MIT Apache-2.0',
      'AND MIT',
      'Public domain',
      'MIT or Apache-2.0',
    ])
      expect(isSpdxExpression(bad), bad).toBe(false)
    expect(problems({ language: ['en', 'zh-Hant-TW', 'x-klingon', 'not a tag'] }).out).toEqual([
      'language[3]',
    ])
    const tags = ['en', 'zh-Hant-TW', 'es-419', 'ca-valencia', 'de-CH-1996', 'zh-yue', 'x-klingon']
    for (const ok of [...tags, 'en-US-u-ca-gregory', 'sr-Latn-x-own'])
      expect(isStrictLanguageTag(ok), ok).toBe(true)
    for (const bad of ['not a tag', 'en_US', 'en-USA', 'e', 'en-', 'en-GB-US', 'englishtext'])
      expect(isStrictLanguageTag(bad), bad).toBe(false)
    // an earlier version saved it: the file must still open
    expect(problems({ language: ['en-USA'] }).out).toEqual([])
  })

  it('names by role, the artist names falling back to every author', () => {
    const meta: Metadata = {
      authors: [
        { name: 'Ana' },
        { name: 'Bo', role: 'composer' },
        { name: 'Cy', role: 'lyricist' },
      ],
    }
    expect(authorNames(meta)).toEqual(['Ana', 'Bo', 'Cy'])
    expect(authorNames(meta, 'composer')).toEqual(['Bo'])
    expect(artistNames(meta)).toEqual(['Ana', 'Bo', 'Cy'])
    expect(artistNames({ authors: [{ name: 'Ana' }, { name: 'Dee', role: 'artist' }] })).toEqual([
      'Dee',
    ])
  })

  it('joins and splits lists for one-string targets', () => {
    expect(joinList(['Ana', 'Bo'])).toBe('Ana; Bo')
    expect(splitNames(' Ana ;Bo; ')).toEqual(['Ana', 'Bo'])
    expect(splitNames('Doe, Jane')).toEqual(['Doe, Jane'])
    expect(splitKeywords('a; b, c')).toEqual(['a', 'b', 'c'])
  })

  it('keeps the richer metadata when a flattened copy says the same', () => {
    const rich: Metadata = {
      authors: [{ name: 'Ana', role: 'composer' }, { name: 'Bo' }],
      keywords: ['a,b', 'c'],
      language: ['de', 'en'],
      license: 'MIT',
      source: 'here',
    }
    const flat: Metadata = {
      title: 'T',
      authors: [{ name: 'Ana' }, { name: 'Bo' }],
      keywords: ['a', 'b', 'c'],
      language: ['de'],
    }
    expect(keepRicherMetadata(flat, rich)).toEqual({ title: 'T', ...rich })
    const changed = keepRicherMetadata({ authors: [{ name: 'Cy' }], language: ['fr'] }, rich)
    expect(changed).toEqual({
      authors: [{ name: 'Cy' }],
      language: ['fr'],
      license: 'MIT',
      source: 'here',
    })
  })

  it('compares metadata by what it says', () => {
    expect(sameMetadata({ title: 'a', keywords: [] }, { title: 'a' })).toBe(true)
    expect(
      sameMetadata({ authors: [{ name: 'a', role: 'author' }] }, { authors: [{ name: 'a' }] }),
    ).toBe(true)
    expect(sameMetadata({ title: 'a' }, { title: 'b' })).toBe(false)
  })

  it('a string XML cannot hold and an author name over its limit are reported', () => {
    const bad: string[] = []
    const meta = readMetadata(
      {
        title: 'Bell\u0007',
        keywords: ['ok', 'tab\tand\nline', 'nul\u0000'],
        authors: [{ name: 'A'.repeat(4097) }],
      },
      (path) => bad.push(path),
    )
    expect(bad).toEqual(['title', 'keywords[2]', 'authors[0].name'])
    expect(meta).toEqual({
      keywords: ['ok', 'tab\tand\nline'],
      authors: [{ name: 'A'.repeat(4096) }],
    })
  })

  it('a cut keeps whole characters, never half a surrogate pair', () => {
    const { meta, out } = problems({
      title: 'a'.repeat(4095) + '\u{1F600}',
      authors: [{ name: 'b'.repeat(4095) + '\u{1F600}' }],
    })
    expect(out).toEqual(['title', 'authors[0].name'])
    expect(meta.title).toBe('a'.repeat(4095))
    expect(meta.authors).toEqual([{ name: 'b'.repeat(4095) }])
  })

  it('an author name holding ";" keeps its role when Office says the same', () => {
    // dc:creator "Doe;Jane" reads back as two names; the previous list says the same
    const rich: Metadata = { authors: [{ name: 'Doe;Jane', role: 'editor' }] }
    const flat: Metadata = { authors: [{ name: 'Doe' }, { name: 'Jane' }] }
    expect(keepRicherMetadata(flat, rich)).toEqual(rich)
    expect(keepRicherMetadata({ authors: [{ name: 'Doe' }] }, rich)).toEqual({
      authors: [{ name: 'Doe' }],
    })
  })

  it('reports an unknown key of an author apart from a malformed value', () => {
    const seen: [string, boolean][] = []
    const meta = readMetadata(
      {
        authors: [
          { name: 'A', future: 1 },
          { name: 'B', role: '?' },
        ],
      },
      (path, unknown) => seen.push([path, !!unknown]),
    )
    expect(seen).toEqual([
      ['authors[0].future', true],
      ['authors[1].role', false],
    ])
    expect(meta.authors).toEqual([{ name: 'A' }, { name: 'B' }])
  })

  it('writableText drops what XML cannot hold', () => {
    const s = 'a\u0001b\tc\ud83c d\udc00e 🎵￿'
    expect(writableText(s)).toBe('ab\tc de 🎵')
    expect(unwritable(writableText(s))).toBe(false)
  })

  it('publishes a JSON Schema of the block', () => {
    expect(Object.keys(METADATA_JSON_SCHEMA.properties)).toEqual([...METADATA_FIELDS])
    expect(METADATA_JSON_SCHEMA.properties.language.type).toBe('array')
  })
})
