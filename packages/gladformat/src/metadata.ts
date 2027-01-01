// SPDX-License-Identifier: Apache-2.0
// The common metadata every GladOffice format carries (docs/format/README.md, Common
// metadata): its fields, the one reader every format calls and the joins and splits of the
// export mappings. DOM-free.

/** the author roles this version names; `author` is the default and is never written */
export const AUTHOR_ROLES = [
  'author',
  'composer',
  'lyricist',
  'arranger',
  'artist',
  'editor',
  'translator',
  'illustrator',
] as const
export type AuthorRole = (typeof AUTHOR_ROLES)[number]

export interface Author {
  name: string
  /** absent: `author`; a role this version does not name is kept (a name from a growing list) */
  role?: string
}

export interface Metadata {
  title?: string
  description?: string
  keywords?: string[]
  authors?: Author[]
  /** an SPDX license expression */
  license?: string
  /** the terms in words, or their URL */
  licenseText?: string
  source?: string
  /** BCP 47 tags, the primary first */
  language?: string[]
}

export const METADATA_FIELDS = [
  'title',
  'description',
  'keywords',
  'authors',
  'license',
  'licenseText',
  'source',
  'language',
] as const satisfies readonly (keyof Metadata)[]
export type MetadataField = (typeof METADATA_FIELDS)[number]

/** the longest string of a field (characters) and the most items of a list */
export const METADATA_LIMITS = { text: 4096, long: 65536, items: 100 } as const
const LONG = new Set<MetadataField>(['description', 'licenseText'])
export const AUTHOR_KEYS: ReadonlySet<string> = new Set(['name', 'role'])
/** a name from a growing list (docs/format/README.md) */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/
/** what a file may hold: kept loose, as saved files with a wrong tag must still open */
const LANGUAGE_TAG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/
/**
 * BCP 47's parts in their order: language, script, region, variants, extensions, private use. A
 * second language part (`zh-yue`) only after those that have one, or `en-USA` would be a tag.
 */
const STRICT_LANGUAGE_TAG =
  /^(?:(?:(?:ar|kok|lv|ms|sgn|sw|uz|zh)-[A-Za-z]{3}|[A-Za-z]{2,3}|[A-Za-z]{5,8})(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|[0-9]{3}))?(?:-(?:[A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3}))*(?:-[0-9A-WYZa-wyz](?:-[A-Za-z0-9]{2,8})+)*(?:-[xX](?:-[A-Za-z0-9]{1,8})+)?|[xX](?:-[A-Za-z0-9]{1,8})+)$/
const SPDX_ID = /^[A-Za-z0-9.+:-]+$/
/** characters XML 1.0 cannot hold (Office's core.xml, an SVG's Dublin Core): a value with one is malformed */
export function unwritable(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if ((c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) || c === 0xfffe || c === 0xffff)
      return true
    // a surrogate must be half of a pair
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true
      i++
    } else if (c >= 0xdc00 && c <= 0xdfff) return true
  }
  return false
}
/** the characters `unwritable` finds */
const UNWRITABLE =
  // eslint-disable-next-line no-control-regex -- the controls XML 1.0 cannot hold are the point
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g
/** `s` without the characters XML cannot hold, for text an import takes from another format */
export const writableText = (s: string): string => s.replace(UNWRITABLE, '')
// the web build's configuration loads this file, where no @gladoffice package can be imported:
// so not the shared cut (@gladoffice/platform/cut-text)
const cutText = (s: string, max: number): string =>
  s.length > max ? s.slice(0, max).replace(/[\uD800-\uDBFF]$/, '') : s
const SPDX_OPERATORS = new Set(['AND', 'OR', 'WITH'])

/** Whether `s` is an SPDX license expression by its syntax (no list of identifiers). */
export function isSpdxExpression(s: string): boolean {
  const tokens = s.match(/\(|\)|[^\s()]+/g)
  if (!tokens) return false
  let depth = 0
  let wantId = true
  for (const token of tokens) {
    if (token === '(') {
      if (!wantId) return false
      depth++
    } else if (token === ')') {
      if (wantId || --depth < 0) return false
    } else if (SPDX_OPERATORS.has(token)) {
      if (wantId) return false
      wantId = true
    } else {
      if (!wantId || !SPDX_ID.test(token)) return false
      wantId = false
    }
  }
  return depth === 0 && !wantId
}

/** the SPDX identifiers of letters alone that are in use, to tell them from a word */
const WORD_LICENSES = new Set(
  'MIT ISC Zlib Unlicense NCSA WTFPL Beerware PostgreSQL OpenSSL Libpng libtiff curl Vim Ruby FTL NTP HPND TCL JSON'.split(
    ' ',
  ),
)

/**
 * The rights another format holds in one text, as the field they are in ours: a single word such
 * as "Proprietary" has the syntax of a licence identifier, and is the terms unless it is one.
 */
export const rightsIn = (s: string): Pick<Metadata, 'license' | 'licenseText'> =>
  isSpdxExpression(s) && (!/^[A-Za-z]+$/.test(s.trim()) || WORD_LICENSES.has(s.trim()))
    ? { license: s }
    : { licenseText: s }

/** Whether `s` has the form of a language tag, as a file may hold it. */
export const isLanguageTag = (s: string): boolean => LANGUAGE_TAG.test(s)
/** Whether `s` is a BCP 47 tag by its syntax: for new tags and for what we vouch for. */
export const isStrictLanguageTag = (s: string): boolean => STRICT_LANGUAGE_TAG.test(s)

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * The metadata in `raw` (a format's block), its fields only: a strict format checks the
 * block's other keys itself. Every malformed value is reported by its path in the block
 * (`authors[1].role`; `''` for a block that is not an object) and left out, and a string
 * over its limit is cut at a whole character; a strict format throws in `report`, a tolerant
 * one ignores it. A key an author does not have is reported with `unknown` set: a file of a
 * newer minor ignores it (`readInfoBlock`).
 */
export function readMetadata(
  raw: unknown,
  report: (path: string, unknown?: boolean) => void = () => {},
): Metadata {
  if (raw === undefined) return {}
  if (!isObject(raw)) {
    report('')
    return {}
  }
  const meta: Metadata = {}
  const text = (field: MetadataField, value: unknown, path: string): string | undefined => {
    if (typeof value !== 'string' || unwritable(value)) return void report(path)
    const max = LONG.has(field) ? METADATA_LIMITS.long : METADATA_LIMITS.text
    if (value.length > max) report(path)
    return cutText(value, max) || undefined
  }
  const list = <T>(field: MetadataField, item: (v: unknown, path: string) => T | undefined) => {
    const value = raw[field]
    if (!Array.isArray(value)) return void report(field)
    if (value.length > METADATA_LIMITS.items) report(field)
    const out = value.slice(0, METADATA_LIMITS.items).flatMap((v, i) => {
      const got = item(v, `${field}[${i}]`)
      return got === undefined ? [] : [got]
    })
    return out.length ? out : undefined
  }
  for (const field of METADATA_FIELDS) {
    if (raw[field] === undefined) continue
    let value: Metadata[MetadataField]
    if (field === 'keywords') value = list(field, (v, path) => text(field, v, path))
    else if (field === 'language')
      value = list(field, (v, path) => {
        const tag = text(field, v, path)
        if (tag && !isLanguageTag(tag)) return void report(path)
        return tag
      })
    else if (field === 'authors') value = list(field, readAuthor)
    else {
      value = text(field, raw[field], field)
      if (field === 'license' && value && !isSpdxExpression(value)) value = void report(field)
    }
    if (value !== undefined) (meta as Record<string, unknown>)[field] = value
  }
  return meta

  function readAuthor(v: unknown, path: string): Author | undefined {
    if (!isObject(v)) return void report(path)
    for (const key of Object.keys(v)) if (!AUTHOR_KEYS.has(key)) report(`${path}.${key}`, true)
    const given = typeof v.name === 'string' && !unwritable(v.name) ? v.name : ''
    if (given.length > METADATA_LIMITS.text) report(`${path}.name`)
    const name = cutText(given, METADATA_LIMITS.text)
    if (!name) return void report(`${path}.name`)
    if (v.role === undefined || v.role === 'author') return { name }
    if (typeof v.role !== 'string' || !NAME.test(v.role)) {
      report(`${path}.role`)
      return { name }
    }
    return { name, role: v.role }
  }
}

/** The metadata without empty values, its fields in field order and `author` roles left out. */
export function cleanMetadata(meta: Metadata): Metadata {
  const out: Metadata = {}
  for (const field of METADATA_FIELDS) {
    const value = meta[field]
    if (field === 'authors') {
      const authors = (value as Author[] | undefined)
        ?.filter((a) => a.name)
        .map((a) =>
          a.role && a.role !== 'author' ? { name: a.name, role: a.role } : { name: a.name },
        )
      if (authors?.length) out.authors = authors
    } else if (Array.isArray(value)) {
      const items = (value as string[]).filter(Boolean)
      if (items.length) (out as Record<string, unknown>)[field] = items
    } else if (value) (out as Record<string, unknown>)[field] = value
  }
  return out
}

export const isEmptyMetadata = (meta: Metadata | undefined): boolean =>
  !meta || !Object.keys(cleanMetadata(meta)).length

/** Two blocks say the same (empty values and `author` roles counting as absent). */
export const sameMetadata = (a: Metadata, b: Metadata): boolean =>
  JSON.stringify(cleanMetadata(a)) === JSON.stringify(cleanMetadata(b))

/** The role an author counts as: `author` when absent or not one this version names. */
export const roleOf = (author: Author): AuthorRole =>
  (AUTHOR_ROLES as readonly string[]).includes(author.role ?? '')
    ? (author.role as AuthorRole)
    : 'author'

/** The authors' names, all or those of one role. */
export const authorNames = (meta: Metadata, role?: AuthorRole): string[] =>
  (meta.authors ?? []).filter((a) => !role || roleOf(a) === role).map((a) => a.name)

/** The names an artist tag takes: the `artist` authors, else every author. */
export function artistNames(meta: Metadata): string[] {
  const artists = authorNames(meta, 'artist')
  return artists.length ? artists : authorNames(meta)
}

/** A list in one string (`dc:creator`, `cp:keywords`, a tag). */
export const joinList = (items: readonly string[]): string => items.join('; ')
const split = (s: string, at: RegExp) =>
  s
    .split(at)
    .map((x) => x.trim())
    .filter(Boolean)
/** Names from one string: split at `;` (a comma belongs to "Doe, Jane"). */
export const splitNames = (s: string): string[] => split(s, /;/)
export const splitKeywords = (s: string): string[] => split(s, /[;,]/)

/**
 * The metadata of a target that holds lists as one string and no license or source (a
 * docx's `core.xml`) with `rich`'s values where the flat ones say the same: the authors'
 * roles, keywords that hold a comma, the further languages, and the license, license text and
 * source the target cannot hold. A value the target changed wins. Names compare as the target
 * reads them back, so a name that holds `;` keeps its role where the target's string is its own.
 */
export function keepRicherMetadata(flat: Metadata, rich: Metadata): Metadata {
  const out: Metadata = { ...flat }
  const names = (m: Metadata) => joinList(splitNames(joinList(authorNames(m))))
  if (flat.authors && rich.authors && names(flat) === names(rich)) out.authors = rich.authors
  const words = (k: string[] | undefined) => joinList(splitKeywords(joinList(k ?? [])))
  if (flat.keywords && rich.keywords && words(flat.keywords) === words(rich.keywords))
    out.keywords = rich.keywords
  if (flat.language?.length === 1 && rich.language && rich.language[0] === flat.language[0])
    out.language = rich.language
  for (const field of ['license', 'licenseText', 'source'] as const)
    if (flat[field] === undefined && rich[field] !== undefined) out[field] = rich[field]
  return out
}

const STRING = { type: 'string', minLength: 1 } as const
const LIST = (items: object) => ({ type: 'array', maxItems: METADATA_LIMITS.items, items }) as const

/** The block's JSON Schema (the formats' generated schemas embed it). */
export const METADATA_JSON_SCHEMA = {
  type: 'object',
  description: 'Common metadata (docs/format/README.md, Common metadata)',
  properties: {
    title: { ...STRING, maxLength: METADATA_LIMITS.text },
    description: { ...STRING, maxLength: METADATA_LIMITS.long },
    keywords: LIST({ ...STRING, maxLength: METADATA_LIMITS.text }),
    authors: LIST({
      type: 'object',
      properties: {
        name: { ...STRING, maxLength: METADATA_LIMITS.text },
        role: { type: 'string', pattern: NAME.source },
      },
      required: ['name'],
      additionalProperties: false,
    }),
    license: {
      ...STRING,
      maxLength: METADATA_LIMITS.text,
      description: 'an SPDX license expression',
    },
    licenseText: { ...STRING, maxLength: METADATA_LIMITS.long },
    source: { ...STRING, maxLength: METADATA_LIMITS.text },
    language: LIST({ type: 'string', pattern: LANGUAGE_TAG.source }),
  },
} as const
