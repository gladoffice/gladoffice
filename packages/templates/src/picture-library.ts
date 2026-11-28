// SPDX-License-Identifier: MIT
/// <reference types="vite/client" />
// The image library in the browser (docs/spec/editors.md, Library pictures;
// IMAGES.md §12, Browser index): the index's head and the shards a style needs, fetched
// once each beside the template files (dev servers and tests read the package's own), and
// the ranking over them; for the image editor's library browser every shard, the names
// of the interface language, the sentence files and the template search lexicon. Loaded on
// first use, never with the catalogue index.
import type { PictureLibrary, PictureOptions, PictureSlot } from '@gladoffice/artboard/model'
import type { IndexHead, IndexNames, IndexRow } from '../scripts/picture-records.mjs'
import { orientationOf } from '../scripts/picture-records.mjs'
import { queryExpansion, type Lexicon } from '@gladoffice/artboard/search/expand'
import { foldDiacritics, lexiconQueryShards } from '@gladoffice/artboard/search/lexicon-shards.mjs'
import lexiconShards from './lexicon-shards.json'
import { filesBase, pictureUrl } from './pictures'
import { choosePictures, rankPictures, type PictureEntry, type RankSlot } from './picture-rank'
import {
  browseOrder,
  choice,
  decode,
  ofKinds,
  samplesLast,
  searchPictures,
  type LibraryEntry,
  type PictureKind,
} from './picture-search'

type BrowseOptions = Parameters<NonNullable<PictureLibrary['browse']>>[0]
type BrowsePage = Awaited<ReturnType<NonNullable<PictureLibrary['browse']>>>

/** how many similar styles' shards a ranking loads */
const SIMILAR = 24

/** a file of the index: from the template files in a build, from the package otherwise */
async function readIndexFile<T>(file: string): Promise<T> {
  if (import.meta.env.GLADOFFICE_TEMPLATES_URL) {
    const response = await fetch(new URL(`library/${file}`, filesBase()))
    if (!response.ok) throw new Error(`library/${file}: HTTP ${response.status}`)
    return response.json() as Promise<T>
  } else {
    return (await import('./catalog-bundled')).libraryFile(file) as Promise<T>
  }
}

/** loads once; a failed load is tried again next time */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined
  return () => {
    if (!pending) {
      pending = load()
      pending.catch(() => (pending = undefined))
    }
    return pending
  }
}

const head = once(() => readIndexFile<IndexHead>('index.json'))
const files = new Map<string, () => Promise<LibraryEntry[]>>()

/** one file of the index (`<shard>`, `<shard>-2`, `extra-1`…), decoded */
function shardFile(name: string, index: IndexHead): Promise<LibraryEntry[]> {
  let load = files.get(name)
  if (!load) {
    load = once(async () =>
      (await readIndexFile<IndexRow[]>(`${name}.json`)).map((row) => decode(row, index)),
    )
    files.set(name, load)
  }
  return load()
}

/** a shard's pictures: every file of it */
async function shard(name: string, index: IndexHead): Promise<PictureEntry[]> {
  const parts = index.parts?.[index.shards.indexOf(name)] ?? [name]
  // only suggested pictures are in the shards a ranking reads (IMAGES.md §12)
  const lists = await Promise.all(parts.map((part) => shardFile(part, index)))
  return lists.flat().filter((entry) => entry.suggested)
}

/**
 * The pictures of the shards that hold `styles` (a picture in several shards once); a
 * style the index does not know adds nothing, and without any known style the pictures
 * without a catalogue style are read.
 */
export async function picturesFor(styles: readonly string[]): Promise<Map<string, PictureEntry>> {
  const index = await head()
  const positions = new Map(index.styles.map((id, i) => [id, i]))
  const wanted = new Set<string>()
  for (const id of styles) {
    const at = positions.get(id)
    if (at !== undefined) wanted.add(index.shards[index.shard[at]!]!)
  }
  if (!wanted.size) wanted.add(index.shards[index.shards.length - 1]!)
  const out = new Map<string, PictureEntry>()
  for (const list of await Promise.all([...wanted].map((name) => shard(name, index))))
    for (const entry of list) if (!out.has(entry.name)) out.set(entry.name, entry)
  return out
}

/** similar subjects as the index lists them */
async function indexSimilarSubjects(): Promise<(subject: string) => string[]> {
  const index = await head()
  const at = new Map(index.subjects.map((id, i) => [id, i]))
  return (subject) => {
    const i = at.get(subject)
    return i === undefined ? [] : (index.similar?.[i] ?? []).map((j) => index.subjects[j]!)
  }
}

async function prepare(slots: PictureSlot[], style: string, options: PictureOptions) {
  const similar = options.similar?.(style).slice(0, SIMILAR) ?? []
  const entries = await picturesFor([style, ...similar, ...slots.flatMap((s) => s.styles ?? [])])
  const rankSlots: RankSlot[] = slots.map((slot) => ({
    width: slot.width,
    height: slot.height,
    ...(slot.picture ? { picture: slot.picture } : {}),
    ...(slot.picture && entries.has(slot.picture) ? { own: entries.get(slot.picture)! } : {}),
    ...(slot.text ? { text: slot.text } : {}),
    ...(slot.fullBleed ? { fullBleed: true } : {}),
  }))
  const rank = {
    style,
    seed: options.seed,
    similar,
    // the index's similar subjects (stylepick's similarSubjects), unless the host gives its own
    similarSubjects: options.similarSubjects ?? (await indexSimilarSubjects()),
    exclude: new Set(options.exclude ?? []),
  }
  return { entries, rankSlots, rank }
}

const everything = [false, true].map((extra) => once(() => readAll(extra)))

/** every picture of the index, each once, in name order: with `extra`, also those not suggested */
const allPictures = (extra = false) => everything[extra ? 1 : 0]!()

async function readAll(extra: boolean): Promise<LibraryEntry[]> {
  const index = await head()
  const names = [
    ...(index.parts ?? index.shards.map((s) => [s])).flat(),
    ...(extra ? (index.extra ?? []) : []),
  ]
  const out = new Map<string, LibraryEntry>()
  const lists = await Promise.all(names.map((name) => shardFile(name, index)))
  lists.forEach((list, at) =>
    list.forEach((entry, row) => {
      if (out.has(entry.name)) return
      out.set(entry.name, entry)
      // where its subject sentence is: the sentence file beside its shard file
      sentences.set(entry.name, [names[at]!, row])
    }),
  )
  return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** name → its shard file and row, for the sentence files */
const sentences = new Map<string, [string, number]>()
const texts = new Map<string, () => Promise<string[]>>()

/**
 * A picture's subject sentence (its tooltip in the library browser): read from the sentence
 * file beside its shard the first time one of that shard is needed. Undefined for a picture
 * the library has not listed yet or one without a sentence.
 */
export async function pictureSentence(name: string): Promise<string | undefined> {
  const at = sentences.get(name)
  if (!at) return undefined
  let load = texts.get(at[0])
  if (!load) texts.set(at[0], (load = once(() => readIndexFile<string[]>(`${at[0]}.text.json`))))
  return (await load())[at[1]] || undefined
}

const nameFiles = new Map<string, () => Promise<IndexNames>>()

/**
 * The names the library browser shows in `lang` (`names.<lang>.json`): the subject groups,
 * the subjects and the styles; English for a language without a file.
 */
export async function pictureNames(lang: string): Promise<{
  groups: { id: string; name: string }[]
  subject: (id: string) => string | undefined
  style: (id: string) => string | undefined
}> {
  const [index, names] = await Promise.all([head(), namesFile(lang)])
  const subjects = new Map(index.subjects.map((id, i) => [id, names.subjects[i]]))
  const styles = new Map(index.styles.map((id, i) => [id, names.styles[i]]))
  return {
    groups: Object.entries(names.groups).map(([id, name]) => ({ id, name })),
    subject: (id) => subjects.get(id),
    style: (id) => styles.get(id),
  }
}

function namesFile(lang: string): Promise<IndexNames> {
  let load = nameFiles.get(lang)
  if (!load) {
    load = once(() =>
      readIndexFile<IndexNames>(`names.${lang}.json`).catch((error: unknown) => {
        if (lang === 'en') throw error
        return namesFile('en')
      }),
    )
    nameFiles.set(lang, load)
  }
  return load()
}

// ---- the template search lexicon (search/lexicon.<lang>.<n>.json), shared with the template search ----

const LEXICON_SHARDS: Record<string, number> = lexiconShards
const lexicons = new Map<string, () => Promise<Lexicon>>()

function lexiconTable(lang: string, n: number): Promise<Lexicon> {
  const key = `${lang}.${n}`
  let load = lexicons.get(key)
  if (!load) {
    load = once(async () => {
      if (import.meta.env.GLADOFFICE_TEMPLATES_URL) {
        const response = await fetch(new URL(`search/lexicon.${key}.json`, filesBase()))
        if (!response.ok) throw new Error(`search/lexicon.${key}.json: HTTP ${response.status}`)
        return response.json() as Promise<Lexicon>
      } else {
        return (await import('./catalog-bundled')).lexicon(lang, n)
      }
    })
    lexicons.set(key, load)
  }
  return load()
}

/** the query's positions, each with the English concepts its words stand for in `lang` and English */
async function querySlots(query: string, lang: string) {
  const expansion = queryExpansion()
  const wanted = [...new Set([lang, 'en'])].flatMap((code) => {
    const count = LEXICON_SHARDS[code]
    return count ? lexiconQueryShards(query, count).map((n) => [code, n] as const) : []
  })
  for (const table of await Promise.all(wanted.map(([code, n]) => lexiconTable(code, n))))
    expansion.extend(table)
  return expansion.slots(query)
}

const lower = (text: string) => foldDiacritics(text.toLowerCase())
const wordsOf = (text: string) =>
  lower(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
/** a plural's singular: textures → texture */
const single = (word: string) => (word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word)

/**
 * What one picture is searched by: its subject's id words and its names (English and the
 * interface language's, with its group's), its styles' id words and names, its keywords,
 * colour names and kind.
 */
interface Searchable {
  subject: Set<string>
  subjectText: string
  styles: Set<string>
  styleText: string
  keywords: Set<string>
}

async function searchables(lang: string) {
  const [index, en, own] = await Promise.all([head(), namesFile('en'), namesFile(lang)])
  const text = (names: string[]) => names.filter(Boolean).map(lower).join(' | ')
  const subjectOf = new Map(
    index.subjects.map((id, i) => {
      const group = id.split('/')[0]!
      const names = [en.subjects[i]!, own.subjects[i]!, en.groups[group]!, own.groups[group]!]
      return [
        id,
        {
          words: new Set([...wordsOf(id), ...names.flatMap((n) => wordsOf(n ?? ''))]),
          text: text([id, ...names]),
        },
      ]
    }),
  )
  const styleOf = new Map(
    index.styles.map((id, i) => {
      const names = [en.styles[i]!, own.styles[i]!]
      return [
        id,
        {
          words: new Set([...wordsOf(id), ...names.flatMap((n) => wordsOf(n ?? ''))]),
          text: text([id, ...names]),
        },
      ]
    }),
  )
  const cache = new Map<string, Searchable>()
  return (entry: LibraryEntry): Searchable => {
    let found = cache.get(entry.name)
    if (!found) {
      const subject = entry.subject ? subjectOf.get(entry.subject) : undefined
      const styles = entry.styles.map((id) => styleOf.get(id)).filter((s) => !!s)
      found = {
        subject: subject?.words ?? new Set(),
        subjectText: subject?.text ?? '',
        styles: new Set(styles.flatMap((s) => [...s.words])),
        styleText: styles.map((s) => s.text).join(' | '),
        keywords: new Set(entry.keywords.flatMap((k) => [k, ...k.split(' ')])),
      }
      cache.set(entry.name, found)
    }
    return found
  }
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/

/**
 * How well a picture matches the query's positions: each position must match something
 * (its subject 3, a keyword 2, a colour name or kind 1, a style name 1 only where nothing
 * else matched); 0 when one matches nothing. A picture that matched a style name ranks just
 * below the same score without one, so "nature" shows nature photos before the "Nature
 * print" style's pictures (libraries.md, 6).
 */
function browseScore(
  entry: LibraryEntry,
  find: Searchable,
  slots: { concepts: string[] }[],
): number {
  let total = 0
  let styled = false
  for (const slot of slots) {
    let best = 0
    for (const raw of slot.concepts) {
      const term = lower(raw)
      // a phrase, a hyphenated word or CJK text is looked for in the names
      const phrase = /[^\p{L}\p{N}]/u.test(term) || CJK.test(term)
      let score = 0
      if (find.subject.has(term) || (phrase && find.subjectText.includes(term))) score += 3
      if (find.keywords.has(term) || find.keywords.has(single(term))) score += 2
      if (entry.colours.includes(term === 'gray' ? 'grey' : (term as never))) score += 1
      if (entry.kind === term || entry.kind === single(term)) score += 1
      const style = find.styles.has(term) || (phrase && find.styleText.includes(term))
      if (style) styled = true
      if (!score && style) score = 1
      best = Math.max(best, score)
    }
    if (!best) return 0
    total += best
  }
  return total * 2 - Number(styled)
}

/** a picture's subject group: the part of its subject id before the slash */
const groupOf = (entry: LibraryEntry) => entry.subject?.split('/')[0]

/**
 * Every picture of the library for the image editor's library browser
 * (docs/spec/editors.md, Library pictures; image-editor.md, Image library): filtered by
 * kind, orientation, colour and cut-out; with a query, those whose subject, styles,
 * keywords, colour names or kind match every word (through the lexicon of `lang`), best
 * first; without one, in the browse order (docs/spec/libraries.md, 8); the style samples
 * after the real photos and illustrations either way (docs/spec/libraries.md, 6). With `group`, only the pictures whose subject is in that
 * subject group; `groups` counts every group for the same filters and query without it
 * (gallery-frame.md, The image library browser).
 */
export async function browsePictures(options: BrowseOptions): Promise<BrowsePage> {
  const kinds = options.kinds?.length ? options.kinds : undefined
  let list = (await allPictures(true)).filter(
    (e) =>
      (!kinds || kinds.includes(e.kind)) &&
      (!options.orientation || orientationOf(e.aspect) === options.orientation) &&
      (!options.colour || e.colours.includes(options.colour as never)) &&
      (!options.cutout || e.cutout),
  )
  const query = options.query?.trim()
  if (query) {
    const lang = options.lang ?? 'en'
    const [slots, find] = await Promise.all([querySlots(query, lang), searchables(lang)])
    list = list
      .map((entry) => ({ entry, score: browseScore(entry, find(entry), slots) }))
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score || (a.entry.name < b.entry.name ? -1 : 1))
      .map((hit) => hit.entry)
    // the real photos and illustrations first, the style samples after them (libraries.md, 6)
    list = samplesLast(list)
  } else {
    // the rail's groups in order, the most used first (libraries.md, 8)
    list = browseOrder(list, Object.keys((await namesFile('en')).groups))
  }
  const groups: Record<string, number> = {}
  for (const entry of list) {
    const group = groupOf(entry)
    if (group) groups[group] = (groups[group] ?? 0) + 1
  }
  if (options.group) list = list.filter((entry) => groupOf(entry) === options.group)
  return {
    total: list.length,
    groups,
    pictures: list.slice(options.offset, options.offset + options.n).map((entry) => ({
      ...choice(entry),
      kind: entry.kind,
      ...(entry.subject ? { subject: entry.subject } : {}),
      styles: entry.styles,
      colours: entry.colours,
      cutout: entry.cutout,
    })),
  }
}

/** The image library over the browser index (`TemplateLibrary.pictures`). */
export const pictureLibrary: PictureLibrary = {
  async choose(slots, style, options) {
    const { entries, rankSlots, rank } = await prepare(slots, style, options)
    return choosePictures(rankSlots, [...entries.values()], rank).map(
      (chosen) => chosen && { ...choice(chosen.entry), ...(chosen.reused ? { reused: true } : {}) },
    )
  },
  async candidates(slot, style, options) {
    const { entries, rankSlots, rank } = await prepare([slot], style, options)
    // the slot's own picture is in the document: it is not offered again
    if (slot.picture) rank.exclude.add(slot.picture)
    return rankPictures(rankSlots[0]!, entries.values(), rank).slice(0, options.n).map(choice)
  },
  url: (name, options) => pictureUrl(name, options),
  async search(query, options) {
    // the other kinds and the pictures that are not suggested only for a search with kinds
    const all = await allPictures(!!options.kinds)
    return searchPictures(
      all.filter((e) => ofKinds(e, options.kinds as PictureKind[] | undefined)),
      query,
      options,
    )
  },
  browse: browsePictures,
}
