// SPDX-License-Identifier: Apache-2.0
// A file's text, and what is known of it, as an entry of a collection (docs/spec/site-content.md, 12).
import { stripPictureMetadata } from '@gladoffice/ooxml-repair/picture'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { marked, type Token } from 'marked'
import { mediaFor, type Collection, type Field, type Media, type SiteConfig } from './config'
import { isData, same, type Data } from './data'
import { dateFormat, localNow, writeDate } from './dates'
import { BODY, newValues, readEntry, withoutEmpty, writeEntry } from './entry'
import {
  entriesIn,
  entryName,
  free,
  mediaAddress,
  newMediaPath,
  pathInLocale,
  shownIn,
  slugOf,
} from './files'
import { withGiven } from './given'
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
/** the sign of a footnote, or a note of one word, which Markdown itself takes for a link and its address */
const isNote = ({ type, raw }: Token) => /^(?:link|def)$/.test(type) && raw.startsWith('[^')

/** the pieces of a text that hold no others; a picture's words belong to it */
function leaves(token: Token): Token[] {
  const whole = token.type === 'image' || isAutolink(token) || isNote(token)
  const kids = whole ? [] : inside(token)
  return kids.length ? kids.flatMap(leaves) : [token]
}

/** what of a heading is more than its words */
function moreThanWords(token: Token): string[] {
  if (token.type === 'image' || token.type === 'link' || /^<img\b/i.test(token.raw))
    return [token.raw]
  const kids = inside(token)
  return kids.length ? kids.flatMap(moreThanWords) : (token.raw.match(/\[\^[^\]]+\]/g) ?? [])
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
    .map((each) =>
      each.type === 'image' || isNote(each) || !('text' in each) ? '' : String(each.text),
    )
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
  const own =
    said ?? info.title ?? info.heading ?? (start?.type === 'heading' && words ? words : undefined)
  const title = own ?? likeName(name)
  const isTitle =
    (start?.type === 'heading' || (start?.type === 'paragraph' && words === info.heading)) &&
    words?.toLowerCase() === title.replace(/\s+/g, ' ').trim().toLowerCase()
  const rest = isTitle ? tokens.filter((each) => each !== start) : tokens
  const depths = rest.flatMap((each) => (each.type === 'heading' ? [each.depth as number] : []))
  const shift = depths.length ? 2 - Math.min(...depths) : 0
  const made = tokens.map((each) => {
    if (isTitle && each === start) {
      const more = moreThanWords(each)
      return more.length ? `${more.join(' ')}\n\n` : ''
    }
    if (each.type !== 'heading' || !shift) return each.raw
    const level = '#'.repeat(Math.min(6, each.depth + shift))
    return `${level} ${String(each.text).replace(/\n/g, ' ')}${/\n*$/.exec(each.raw)![0]}`
  })
  const kept = made.join('').replace(/^\n+|\n+$/g, '')
  return { title, isNamed: own !== undefined, text: kept && `${kept}\n` }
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

/** whether the field takes it; what a person can mend in a text is no hindrance */
const fits = (field: Field, value: unknown) =>
  value != null && !problemsIn([{ ...field, localized: false }], { [field.name]: value }).length

/** a language as the field has it */
const wordFor = (field: Field, spoken: string) =>
  [spoken, spoken.toLowerCase(), spoken.toLowerCase().split(/[-_]/)[0]].find((each) =>
    fits(field, each),
  )
const languageField = ({ fields }: Collection) =>
  fields.find(
    (each) => !each.hidden && !each.readonly && NAMES.language.includes(each.name.toLowerCase()),
  )

/** the language an article is in: what its own field says counts more than `known` */
export function languageOf(
  collection: Collection,
  values: unknown,
  known?: string,
): string | undefined {
  const field = languageField(collection)
  const said = field && isData(values) ? values[field.name] : undefined
  const codes = collection.locales?.codes.map(({ code }) => code) ?? []
  return (typeof said === 'string' && codeFor(said, codes)) || known
}

/** `values` of an article in another language */
export function inLanguage(collection: Collection, values: Data, code: string): Data {
  const field = languageField(collection)
  return field ? { ...values, [field.name]: wordFor(field, code) } : values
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
  const fields = collection.fields.filter((each) => each !== body && !each.hidden && !each.readonly)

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
  /** what the file itself does not say */
  const start = { ...values }
  const set = (field: Field, value: unknown, isNamed = true) => {
    const many = field.localized && locales?.scheme === 'fields'
    const made = many ? { [code || locales.default]: value } : value
    values[field.name] = made
    if (isNamed) delete start[field.name]
    else start[field.name] = made
  }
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
  /** in MDX these begin a component or an expression; what is escaped already stays */
  const safe = (words: string) =>
    isMdx ? words.replace(/\\.|[{<]/gs, (sign) => (sign.length > 1 ? sign : `\\${sign}`)) : words
  /** tags that Word's own text has are components of that name there too */
  const htmlIn = (piece: string) => {
    if (isMdx && /^<br\s*\/?>$/i.test(piece)) return '<br/>'
    if (/^<\/?(?:u|sub|sup|mark|del|ins|b|i|em|strong)>$/.test(piece)) return piece
    return safe(isMdx ? piece.replace(/<!--[^]*?-->/g, '') : piece)
  }
  const made = await rewrite(places.title ? own.text : text, async (token, piece) => {
    if (token.type === 'image') {
      const words = safe(/^!\[([^]*)\](?:\(|\[|$)/.exec(piece)?.[1] ?? '')
      const address = await addressOf(String(token.href), words, image)
      if (address === undefined) return words
      const name = token.title ? ` "${String(token.title).replace(/"/g, '\\"')}"` : ''
      return `![${words}](${address}${name})`
    }
    if (token.type === 'html') {
      let all = ''
      let at = 0
      for (const { 0: tag, 1: before, 2: href, index } of piece.matchAll(
        /(<img\b[^>]*?\ssrc\s*=\s*["'])([^"']*)["'][^>]*>/gi,
      )) {
        const words = safe(/\salt\s*=\s*["']([^"']*)/i.exec(tag)?.[1] ?? '')
        const address = await addressOf(href!, words, image)
        const shown = isMdx
          ? `![${words}](${address})`
          : tag.replace(before! + href!, () => before! + address)
        all += htmlIn(piece.slice(at, index)) + (address === undefined ? words : shown)
        at = index + tag.length
      }
      return all + htmlIn(piece.slice(at))
    }
    if (token.type === 'text' || isNote(token)) return safe(piece)
    if (!isMdx) return undefined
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
  /** on this device's clock, as `writeDate` takes it; a day alone stays the day that was written */
  const moment = /\d\d:\d\d.*(?:Z|[+-]\d\d:?\d\d)$/i.test(date) ? new Date(date) : undefined
  const clock = moment && !Number.isNaN(moment.valueOf()) ? localNow(moment) : undefined
  const written = day && `${day[1]}T${day[2] ?? '00:00'}${day[3] ?? ':00'}`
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
    date: () => written && format && writeDate((format.includes('HH') && clock) || written, format),
    description: () => wordsOf(said('description')) ?? info.description,
    author: (field) => (authors.length ? (field.list ? authors : authors.join(', ')) : undefined),
    language: (field) => spoken && wordFor(field, spoken),
    slug: () => wordsOf(said('slug')) ?? slugOf(title),
  }
  const filled = new Set<Role>()
  for (const role of ROLES) {
    const field = fieldOf(role)
    const value = field && known[role](field)
    if (!field || !value || !(fits(field, value) || (isText(field) && !field.list))) continue
    set(field, value, role !== 'title' || own.isNamed)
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
  return { values, start, files, left, ...(code ? { language: code } : {}) }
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
  const name = entryName(collection, values, now, paths)
  const others = paths.filter((each) => !entries.has(each))
  const mark = languageOf(collection, values, language) ?? collection.locales?.default
  const placed = (path: string) => (mark ? pathInLocale(path, mark, collection) : path)
  const wanted = placed(free(name, others, collection)).toLowerCase()
  const also = [...beside]
  // two files do not replace one entry
  const there = paths.find((each) => each.toLowerCase() === wanted && !also.includes(each))
  return {
    path: placed(free(name, [...paths, ...also], collection)),
    ...(there ? { there } : {}),
  }
}

/**
 * What a save writes for the `values` of a file: into `old`, the entry it replaces, or as a new one. `given`
 * counts more than what either has (`withGiven`), `start` is what the file did not say itself. Of `files` go those
 * the text shows.
 */
export function articleText(
  collection: Collection,
  values: Data,
  {
    draft,
    old,
    given = {},
    start,
    files = [],
    media = [],
  }: {
    draft: boolean
    old?: string | undefined
    given?: Data
    start?: Data
    files?: Added[]
    media?: Media[]
  },
): { problems: Problem[]; values: Data; text: string; files: Added[] } {
  const was = old === undefined ? undefined : (readEntry(old, collection) as Data)
  const made = was
    ? overOld(was, values, collection, start)
    : { ...values, [BODY]: values[BODY] ?? '' }
  const all = withGiven(given, made, collection)
  const mark = placesOf(collection).draft
  // no mark is no draft; an entry that is there keeps its own unless it is to be published
  if (mark && (draft ? !was : (all[mark.name] ?? mark.required))) all[mark.name] = draft
  const { fields, locales } = collection
  const text = writeEntry(old ?? '', withoutEmpty(all, was, fields), collection)
  return {
    problems: problemsIn(fields, all, was, locales),
    values: all,
    text,
    files: shownIn(text, files, media),
  }
}

/**
 * The values of an entry that a file replaces. What the file does not say stays, and so do its address, its
 * day and whether the website shows it.
 */
export function overOld(old: Data, made: Data, collection: Collection, start: Data = {}): Data {
  const { date, draft } = placesOf(collection)
  const stays = [date?.name, 'slug']
  const own = Object.entries(made).filter(([name, value]) => {
    const has = old[name] != null && old[name] !== ''
    if (name === draft?.name || (has && stays.includes(name))) return false
    return !(name in start && same(value, start[name]))
  })
  return over(old, Object.fromEntries(own))
}

/** `made` over `old` at every depth, but for what it leaves empty */
function over(old: Data, made: Data): Data {
  const values = { ...old }
  for (const [name, value] of Object.entries(made)) {
    const was = old[name]
    if (value != null && value !== '')
      values[name] = isData(value) && isData(was) ? over(was, value) : value
  }
  return values
}
