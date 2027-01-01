// SPDX-License-Identifier: Apache-2.0
// A file's text, and what is known of it, as an entry of a collection (docs/spec/site-content.md, 12).
import { stripPictureMetadata } from '@gladoffice/ooxml-repair/picture'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { marked, type Token } from 'marked'
import { mediaFor, type Collection, type Field, type SiteConfig } from './config'
import { isData, same, type Data } from './data'
import { dateFormat, writeDate } from './dates'
import { BODY, newValues, readEntry, withoutEmpty, writeEntry } from './entry'
import {
  entriesIn,
  free,
  localeOf,
  mediaAddress,
  newEntryPath,
  newMediaPath,
  pathInLocale,
  slugOf,
} from './files'
import { placesOf } from './places'
import type { Added } from './preview'
import { problemsIn, type Problem } from './validate'
import type { DocumentInfo, LeftOut } from './word'

/** what the website does not get of a file; `names` says which pictures and details */
export interface Left {
  what: LeftOut | 'pictures' | 'details'
  names?: string[]
}

export interface Source {
  /** the file's name */
  name: string
  /** its text as Markdown, pictures as `data:` addresses */
  text: string
  info?: DocumentInfo
  left?: LeftOut[]
  /** pictures that the text could not take */
  lost?: string[]
  /** the language of the text, when it was found out */
  language?: string
  /** a picture that the text names by a path */
  beside?: (path: string) => Promise<Uint8Array | undefined>
}

interface Options {
  /** every path in the repository, and those of the files that go with the same save */
  taken: Iterable<string>
  /** `yyyy-MM-ddTHH:mm:ss` */
  now: string
  /** a picture in another format, `webp`, `png` or `jpg`; none when it cannot be made */
  fit?: (bytes: Uint8Array, type: string, from: string) => Promise<Uint8Array | undefined>
}

/** front matter and fields that mean the same */
const NAMES = {
  title: ['title'],
  date: ['date', 'pubdate', 'published', 'publishdate'],
  description: ['description', 'summary', 'excerpt'],
  author: ['author', 'authors'],
  language: ['lang', 'language', 'locale'],
  slug: ['slug'],
}
type Role = keyof typeof NAMES
const ROLES = Object.keys(NAMES) as Role[]

const inside = (token: Token): Token[] => [
  ...(('tokens' in token && token.tokens) || []),
  ...(('items' in token && (token.items as Token[])) || []),
  ...(token.type === 'table'
    ? [token.header, ...token.rows].flat().flatMap((cell: { tokens: Token[] }) => cell.tokens)
    : []),
]
const isAutolink = ({ type, raw }: Token) => type === 'link' && raw.startsWith('<')

/** the pieces of a text that hold no others; a picture's words belong to it */
function leaves(token: Token): Token[] {
  const kids = token.type === 'image' || isAutolink(token) ? [] : inside(token)
  return kids.length ? kids.flatMap(leaves) : [token]
}

/** `text` with what `change` says for its pieces; every other byte stays */
async function rewrite(
  text: string,
  change: (token: Token, raw: string) => Promise<string | undefined>,
): Promise<string> {
  let made = ''
  let at = 0
  for (const token of marked.lexer(text).flatMap(leaves)) {
    // the lines of a piece in a list or a quote have signs before them that `raw` lacks
    const split = token.type === 'text' || token.type === 'code'
    for (const raw of split ? token.raw.split('\n') : [token.raw]) {
      const start = raw ? text.indexOf(raw, at) : -1
      if (start < 0) continue
      made += text.slice(at, start) + ((await change(token, raw)) ?? raw)
      at = start + raw.length
    }
  }
  return made + text.slice(at)
}

const plain = (token: Token): string =>
  leaves(token)
    .map((each) => (each.type === 'image' || !('text' in each) ? '' : String(each.text)))
    .join('')
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const likeName = (name: string) =>
  name
    .replace(/\.[^.]+$/, '')
    .replace(/_+|(?<=\p{L})-+(?=\p{L})/gu, ' ')
    .trim()

/** The title, and the text without it and with its highest heading at level 2. */
function titled(text: string, said: string | undefined, info: DocumentInfo, name: string) {
  const tokens = marked.lexer(text) as Token[]
  const first = tokens.findIndex((each) => each.type !== 'space' && plain(each))
  const start = tokens[first]
  const words = start && plain(start)
  const title =
    said ??
    info.title ??
    info.heading ??
    (start?.type === 'heading' && words ? words : likeName(name))
  const isTitle =
    (start?.type === 'heading' || (start?.type === 'paragraph' && words === info.heading)) &&
    words?.toLowerCase() === title.replace(/\s+/g, ' ').trim().toLowerCase()
  const rest = isTitle ? tokens.filter((_, index) => index !== first) : tokens
  const depths = rest.flatMap((each) => (each.type === 'heading' ? [each.depth as number] : []))
  const shift = depths.length ? 2 - Math.min(...depths) : 0
  const made = rest.map((each) => {
    if (each.type !== 'heading' || !shift) return each.raw
    const level = '#'.repeat(Math.min(6, each.depth + shift))
    return `${level} ${String(each.text).replace(/\n/g, ' ')}${/\n*$/.exec(each.raw)![0]}`
  })
  return { title, text: made.join('').trim() ? `${made.join('').replace(/^\n+|\n+$/g, '')}\n` : '' }
}

const TYPES: Record<string, string> = { jpeg: 'jpg', 'svg+xml': 'svg' }
/** the pictures a browser shows */
const SHOWN = ['png', 'jpg', 'gif', 'webp', 'avif', 'svg']
const DATA_PICTURE = /data:image\/([\w.+-]+);base64,[\w+/=]+/g
/** stands for a picture's bytes while the text is read: they may be many megabytes */
const MARK = 'gladoffice-picture:'

/** the code among `codes` for a language, `pt` for `pt-BR` too */
export function codeFor(language: string, codes: string[]): string | undefined {
  const [whole, base] = [language.toLowerCase(), language.toLowerCase().split(/[-_]/)[0]]
  return (
    codes.find((code) => code.toLowerCase() === whole) ??
    codes.find((code) => code.toLowerCase().split(/[-_]/)[0] === base)
  )
}

export async function articleFrom(
  source: Source,
  collection: Collection,
  config: SiteConfig,
  { taken, now, fit }: Options,
) {
  const { info = {}, beside } = source
  const { locales } = collection
  const places = placesOf(collection)
  const body = places.text
  if (!body) throw new Error(`${collection.name} has no field for a text`)
  const fields = collection.fields.filter((each) => !each.hidden && !each.readonly)

  const isMarkdown = /\.(?:md|markdown)$/i.test(source.name)
  const raw = source.text.replace(/\r\n?/g, '\n')
  const entry = isMarkdown ? readEntry(raw, { format: 'front-matter', fields: [] }) : undefined
  const { [BODY]: below = raw, ...front } = (entry ?? {}) as Data
  const said = (role: Role) =>
    Object.entries(front).find(([key]) => NAMES[role].includes(key.toLowerCase()))?.[1]
  const wordsOf = (value: unknown) =>
    typeof value === 'string' || typeof value === 'number'
      ? String(value).trim() || undefined
      : undefined

  const urls: string[] = []
  const text = String(below).replace(DATA_PICTURE, (url) => {
    if (!urls.includes(url)) urls.push(url)
    return MARK + urls.indexOf(url)
  })
  const own = titled(text, wordsOf(said('title')), info, source.name)
  const title = own.title
  const spoken = wordsOf(said('language')) ?? source.language
  const code =
    spoken &&
    locales &&
    codeFor(
      spoken,
      locales.codes.map((each) => each.code),
    )

  const values = newValues(collection.fields, now)
  const set = (field: Field, value: unknown) => {
    const many = field.localized && locales?.scheme === 'fields'
    values[field.name] = many ? { [code || locales.default]: value } : value
  }
  /** whether the field takes it; what a person can mend in a text is no hindrance */
  const fits = (field: Field, value: unknown) =>
    value != null && !problemsIn([{ ...field, localized: false }], { [field.name]: value }).length

  const files: Added[] = []
  const lost = { pictures: [...(source.lost ?? [])], details: [] as string[] }
  const pictures = new Map<string, Promise<string | undefined>>()
  let count = 0

  async function taking(bytes: Uint8Array, type: string, field: Field) {
    const media = mediaFor(config, field)
    if (!media) return undefined
    const number = ++count
    const put = (content: Uint8Array, extension: string) => {
      const file = { name: `${slugOf(title) || 'picture'}-${number}.${extension}` }
      const all = [...taken, ...files.map(({ path }) => path)]
      const path = newMediaPath({ ...file, size: content.length }, media, all)
      if (typeof path !== 'string') return undefined
      files.push({ path, content })
      return mediaAddress(path, media)
    }
    const clean = stripPictureMetadata(bytes)
    const kept = SHOWN.includes(type) ? put(clean, type) : undefined
    if (kept !== undefined) return kept
    const other = ['webp', 'png', 'jpg'].find((each) => media.extensions?.includes(each) ?? true)
    const made = other && (await fit?.(clean, other, type))
    return made ? put(made, other) : undefined
  }

  /** the address a picture has on the website; none when it has none there */
  function addressOf(href: string, words: string, field: Field): Promise<string | undefined> {
    const known = pictures.get(href)
    if (known) return known
    const load = async () => {
      const url = href.startsWith(MARK) ? urls[Number(href.slice(MARK.length))] : undefined
      if (!url && /^(?:[a-z][\w+.-]*:|\/|#)/i.test(href)) return href
      let path = href.replace(/[?#].*$/, '')
      try {
        path = decodeURIComponent(path)
      } catch {
        // a name with a percent sign of its own
      }
      const bytes = url ? dataUrlBytes(url) : await beside?.(path)
      const kind = url ? /^data:image\/([\w.+-]+)/.exec(url)?.[1] : /\.(\w+)$/.exec(path)?.[1]
      const type = kind?.toLowerCase() ?? ''
      const address = bytes && (await taking(bytes, TYPES[type] ?? type, field))
      if (address === undefined) lost.pictures.push(url ? words || `${pictures.size}` : path)
      return address
    }
    const made = load()
    pictures.set(href, made)
    return made
  }

  const image: Field = { ...body, type: 'image' }
  const isMdx = /\.mdx$/i.test(collection.filename.template)
  const made = await rewrite(places.title ? own.text : text, async (token, piece) => {
    if (token.type === 'image') {
      const words = /^!\[([^]*)\](?:\(|\[|$)/.exec(piece)?.[1] ?? ''
      const address = await addressOf(String(token.href), words, image)
      if (address === undefined) return words
      const name = token.title ? ` "${String(token.title).replace(/"/g, '\\"')}"` : ''
      return `![${words}](${address}${name})`
    }
    if (token.type === 'html') {
      let all = piece
      for (const [tag, before, href] of piece.matchAll(
        /(<img\b[^>]*?\ssrc\s*=\s*["'])([^"']*)["'][^>]*>/gi,
      )) {
        const words = /\salt\s*=\s*["']([^"']*)/i.exec(tag)?.[1] ?? ''
        const address = await addressOf(href!, words, image)
        const now = address === undefined ? words : tag.replace(before! + href!, before! + address)
        all = all.replace(tag, () => now)
      }
      return all
    }
    if (!isMdx) return undefined
    // these begin an expression or a component there
    if (token.type === 'text') return piece.replace(/[{<]/g, '\\$&')
    return isAutolink(token)
      ? `[${plain(token)}](${token.type === 'link' ? token.href : ''})`
      : undefined
  })
  set(
    body,
    made.replace(new RegExp(`${MARK}(\\d+)`, 'g'), (_, i) => urls[Number(i)]!),
  )

  const date = wordsOf(said('date')) ?? info.created ?? now
  const day = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d)(:\d\d)?)?/.exec(date)
  const format = places.date && dateFormat(places.date)
  const authors = [said('author') ?? info.authors ?? []].flat().flatMap((each) => {
    const name = wordsOf(isData(each) ? each.name : each)
    return name ? [name] : []
  })
  const fieldOf = (role: Role) =>
    role === 'title' || role === 'date'
      ? places[role]
      : fields.find((each) => NAMES[role].includes(each.name.toLowerCase()))
  const isText = (field: Field) => field.type === 'string' || field.type === 'text'
  const known: Record<Role, (field: Field) => unknown> = {
    title: () => title,
    date: () =>
      day && format && writeDate(`${day[1]}T${day[2] ?? '00:00'}${day[3] ?? ':00'}`, format),
    description: () => wordsOf(said('description')) ?? info.description,
    author: (field) => (authors.length ? (field.list ? authors : authors.join(', ')) : undefined),
    language: (field) =>
      spoken &&
      [spoken, spoken.toLowerCase(), spoken.toLowerCase().split(/[-_]/)[0]].find((each) =>
        fits(field, each),
      ),
    slug: () => wordsOf(said('slug')) ?? slugOf(title),
  }
  const filled = new Set<Role>()
  for (const role of ROLES) {
    const field = fieldOf(role)
    const value = field && known[role](field)
    if (!field || !value || !(fits(field, value) || (isText(field) && !field.list))) continue
    set(field, value)
    filled.add(role)
  }

  for (const [key, value] of Object.entries(front)) {
    const role = ROLES.find((each) => NAMES[each].includes(key.toLowerCase()))
    if (key.toLowerCase() === 'draft' || value == null || value === '') continue
    if (role && (filled.has(role) || (role === 'language' && code))) continue
    const field = fields.find((each) => each.name === key)
    if (field?.type === 'image' && !field.list && typeof value === 'string') {
      const address = await addressOf(value, key, field)
      if (address !== undefined) set(field, address)
    } else if (field && fits(field, value)) set(field, value)
    else lost.details.push(key)
  }
  if (places.draft) set(places.draft, true)

  const left: Left[] = [
    ...(source.left ?? []).map((what) => ({ what })),
    ...(['pictures', 'details'] as const).flatMap((what) =>
      lost[what].length ? [{ what, names: lost[what] }] : [],
    ),
  ]
  return { values, files, left, ...(code ? { language: code } : {}) }
}

/** The file of a new entry, and the entry that has its name already. */
export function articlePath(
  collection: Collection,
  values: unknown,
  now: string,
  /** every path in the repository */
  paths: string[],
  { language, beside = [] }: { language?: string; beside?: Iterable<string> } = {},
): { path: string; there?: string } {
  const entries = new Set(
    entriesIn(collection, paths).flatMap(({ path, locales }) => [path, ...Object.values(locales)]),
  )
  const first = newEntryPath(
    collection,
    values,
    now,
    paths.filter((each) => !entries.has(each)),
  )
  const wanted = language
    ? pathInLocale(localeOf(first, collection).path, language, collection)
    : first
  const there = paths.find((each) => each.toLowerCase() === wanted.toLowerCase())
  const also = [...beside]
  // two files do not replace one entry
  const replaced = there && also.includes(there)
  return { path: free(wanted, [...paths, ...also]), ...(there && !replaced ? { there } : {}) }
}

/**
 * What a save writes for the `values` of a file: into `old`, the entry it replaces, or as a new one. `given`
 * counts more than what either has.
 */
export function articleText(
  collection: Collection,
  values: Data,
  { draft, old, given = {} }: { draft: boolean; old?: string | undefined; given?: Data },
): { problems: Problem[]; values: Data; text: string } {
  const was = old === undefined ? undefined : (readEntry(old, collection) as Data)
  const all = {
    ...(was ? overOld(was, values, collection) : { ...values, [BODY]: values[BODY] ?? '' }),
    ...given,
  }
  const mark = placesOf(collection).draft
  // no mark is no draft; an entry that is there keeps its own unless it is to be published
  if (mark && (draft ? !was : (all[mark.name] ?? mark.required))) all[mark.name] = draft
  const { fields, locales } = collection
  return {
    problems: problemsIn(fields, all, was, locales),
    values: all,
    text: writeEntry(old ?? '', withoutEmpty(all, was, fields), collection),
  }
}

/**
 * The values of an entry that a file replaces. What the file does not say stays, and so do its address, its
 * day and whether the website shows it.
 */
export function overOld(old: Data, made: Data, collection: Collection): Data {
  const { date, draft } = placesOf(collection)
  const stays = [date?.name, 'slug']
  const values = { ...old }
  for (const [name, value] of Object.entries(made)) {
    const has = old[name] != null && old[name] !== ''
    const start = collection.fields.find((each) => each.name === name)?.default
    if (value == null || value === '' || name === draft?.name) continue
    if (has && (stays.includes(name) || (start !== undefined && same(value, start)))) continue
    values[name] = isData(value) && isData(old[name]) ? { ...old[name], ...value } : value
  }
  return values
}
