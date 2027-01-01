// SPDX-License-Identifier: MIT
/// <reference types="vite/client" />
// The image library in the browser (docs/spec/editors.md, Library pictures;
// IMAGES.md §12, Browser index): the index's head and the shards a style needs, fetched
// once each beside the template files (dev servers and tests read the package's own), and
// the ranking over them; for the image editor's library browser every shard, the names
// of the interface language, the sentence files and the template search lexicon
// (./lexicon). Loaded on first use, never with the catalogue index.
import type { PictureLibrary, PictureOptions, PictureSlot } from '@gladoffice/artboard/model'
import type { IndexHead, IndexNames, IndexRow, KeywordShard } from '../scripts/picture-records.mjs'
import { lexiconBucket } from '@gladoffice/artboard/search/lexicon-shards.mjs'
import { ALT_PARTS, ofPictureType, orientationOf } from '../scripts/picture-records.mjs'
import { expandQuery as expand } from './lexicon'
import { filesBase, pictureUrl } from './pictures'
import { choosePictures, rankPictures, type PictureEntry, type RankSlot } from './picture-rank'
import {
  browseOrder,
  choice,
  decode,
  keywordTokens,
  matchPicture,
  ofKinds,
  pictureTerms,
  queryTokens,
  samplesLast,
  searchPictures,
  tokenShards,
  type LibraryEntry,
  type PictureKind,
} from './picture-search'

type BrowseOptions = Parameters<NonNullable<PictureLibrary['browse']>>[0]
type BrowsePage = Awaited<ReturnType<NonNullable<PictureLibrary['browse']>>>

/** how many similar styles' shards a ranking loads */
const SIMILAR = 24

/**
 * A file of the index: from the template files in a build, from the package otherwise. On the
 * template site every file but the head is read from the folder its head names
 * (`library/<rev>/`, docs/spec/architecture.md, Templates): their rows point into that head's
 * tables by position, so a head a cache kept from one release never meets a file of the next.
 */
async function readIndexFile<T>(file: string, index?: IndexHead, fresh = false): Promise<T> {
  if (import.meta.env.GLADOFFICE_TEMPLATES_URL) {
    const path = `library/${index?.rev ? `${index.rev}/` : ''}${file}`
    const url = new URL(path, filesBase())
    // past the service worker's cached copy and any other cache
    if (fresh) url.search = `?fresh=${Date.now()}`
    const response = await fetch(url)
    if (response.status === 404 && index?.rev) staleHead(index)
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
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

/** the head the next reads take, and the one it gave last */
let headLoad = once(() => readIndexFile<IndexHead>('index.json'))
let headNow: IndexHead | undefined
const head = () =>
  headLoad().then((index) => {
    headNow = index
    return index
  })

/**
 * The site no longer has the folder `index` names: that head came from a cache, from before a
 * release. The next read takes the site's head; what this one already gave stays as it is,
 * each file decoded with its own head.
 */
function staleHead(index: IndexHead) {
  if (headNow !== index) return
  headNow = undefined
  headLoad = once(() => readIndexFile<IndexHead>('index.json', undefined, true))
}

/** the key of a file of `index`'s folder */
const keyOf = (index: IndexHead, file: string) => `${index.rev ?? ''}/${file}`
const files = new Map<string, () => Promise<LibraryEntry[]>>()

/** one file of the index (`<shard>`, `<shard>-2`, `extra-1`…), decoded */
function shardFile(name: string, index: IndexHead): Promise<LibraryEntry[]> {
  let load = files.get(keyOf(index, name))
  if (!load) {
    load = once(async () =>
      (await readIndexFile<IndexRow[]>(`${name}.json`, index)).map((row) => decode(row, index)),
    )
    files.set(keyOf(index, name), load)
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
      sentences.set(entry.name, [names[at]!, row, index])
    }),
  )
  return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** name → its shard file, row and head, for the sentence files */
const sentences = new Map<string, [string, number, IndexHead]>()
const texts = new Map<string, () => Promise<string[]>>()

/**
 * A picture's subject sentence (its tooltip in the library browser): read from the sentence
 * file beside its shard the first time one of that shard is needed. Undefined for a picture
 * the library has not listed yet or one without a sentence.
 */
export async function pictureSentence(name: string): Promise<string | undefined> {
  const at = sentences.get(name)
  if (!at) return undefined
  const [file, row, index] = at
  const key = keyOf(index, file)
  let load = texts.get(key)
  if (!load)
    texts.set(key, (load = once(() => readIndexFile<string[]>(`${file}.text.json`, index))))
  return (await load())[row] || undefined
}

const sentenceMaps = [false, true].map((extra) =>
  once(async () => {
    const list = await allPictures(extra)
    const said = await Promise.all(list.map((e) => pictureSentence(e.name)))
    return new Map(list.flatMap((e, i) => (said[i] ? [[e.name, said[i]] as const] : [])))
  }),
)

/** every picture's subject sentence, by name (a search reads them all; `extra` as `allPictures`) */
const allSentences = (extra: boolean) => sentenceMaps[extra ? 1 : 0]!()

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
  const index = await head()
  const names = await namesFile(lang, index)
  const subjects = new Map(index.subjects.map((id, i) => [id, names.subjects[i]]))
  const styles = new Map(index.styles.map((id, i) => [id, names.styles[i]]))
  return {
    groups: Object.entries(names.groups).map(([id, name]) => ({ id, name })),
    subject: (id) => subjects.get(id),
    style: (id) => styles.get(id),
  }
}

function namesFile(lang: string, index: IndexHead): Promise<IndexNames> {
  const key = keyOf(index, lang)
  let load = nameFiles.get(key)
  if (!load) {
    load = once(() =>
      readIndexFile<IndexNames>(`names.${lang}.json`, index).catch((error: unknown) => {
        if (lang === 'en') throw error
        return namesFile('en', index)
      }),
    )
    nameFiles.set(key, load)
  }
  return load()
}

const keywordFiles = new Map<string, () => Promise<KeywordShard>>()

/** one shard of the keyword token index (`keywords-<n>.json`), read once */
function keywordShard(n: number, index: IndexHead): Promise<KeywordShard> {
  const key = keyOf(index, String(n))
  let load = keywordFiles.get(key)
  if (!load)
    keywordFiles.set(
      key,
      (load = once(() => readIndexFile<KeywordShard>(`keywords-${n}.json`, index))),
    )
  return load()
}

/**
 * A query's positions through the lexicon and what each picture is searched by: its
 * subject's and styles' ids and their names in English and the interface language (with
 * its subject group's), and its keywords, from the keyword shards of the query's tokens only
 * (IMAGES.md §12, Browser index)
 */
async function queryTerms(query: string, lang: string) {
  const files = head().then((index) =>
    Promise.all([index, namesFile('en', index), namesFile(lang, index)] as const),
  )
  const positions = await expand(query, lang)
  const [index, en, own] = await files
  const shards = await Promise.all(
    tokenShards(queryTokens(positions), index.keywordShards ?? 0).map((n) =>
      keywordShard(n, index),
    ),
  )
  return { positions, terms: pictureTerms(index, [en, own], keywordTokens(shards)) }
}

/** a picture's subject group: the part of its subject id before the slash */
const groupOf = (entry: LibraryEntry) => entry.subject?.split('/')[0]

/**
 * Every picture of the library for the image editor's library browser
 * (docs/spec/editors.md, Library pictures; image-editor.md, Image library): filtered by
 * kind, orientation, colour, cut-out and type (IMAGES.md §12, Type filter); with a query, those whose subject, styles,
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
      (!options.cutout || e.cutout) &&
      (!options.type || ofPictureType(options.type, e.form, e.medium)),
  )
  const query = options.query?.trim()
  if (query) {
    const lang = options.lang ?? 'en'
    const { positions, terms } = await queryTerms(query, lang)
    // every position must match something
    list = list
      .map((entry) => ({ entry, ...matchPicture(entry, terms(entry), positions, query) }))
      .filter((hit) => hit.score > 0 && hit.matched === positions.length)
      .sort((a, b) => b.score - a.score || (a.entry.name < b.entry.name ? -1 : 1))
      .map((hit) => hit.entry)
    // the real photos and illustrations first, the style samples after them (libraries.md, 6)
    list = samplesLast(list)
  } else {
    // the rail's groups in order, the most used first (libraries.md, 8)
    list = browseOrder(list, Object.keys((await namesFile('en', await head())).groups))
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

const altFiles = new Map<string, () => Promise<Record<string, string>>>()

/**
 * A library picture's text in `lang`, from the one file that holds it; none when it has none
 * or the file does not load, as a picture never waits for its text in vain.
 */
export async function describePicture(name: string, lang: string): Promise<string | undefined> {
  try {
    const index = await head()
    if (!index.altLangs?.includes(lang)) return undefined
    const file = `alt.${lang}.${lexiconBucket(name, ALT_PARTS)}.json`
    const key = keyOf(index, file)
    if (!altFiles.has(key))
      altFiles.set(
        key,
        once(() => readIndexFile(file, index)),
      )
    return (await altFiles.get(key)!())[name]
  } catch {
    return undefined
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
    // the other kinds and the pictures that are not suggested only for a search with kinds or
    // a type (searchPictures applies them)
    const wide = !!options.kinds || !!options.type
    const all = (await allPictures(wide)).filter(
      (e) => wide || ofKinds(e, options.kinds as PictureKind[] | undefined),
    )
    // a file name (picture_replace checks one) needs no lexicon and no sentences
    const named = all.find((e) => e.name === query.trim())
    const lang = options.lang ?? 'en'
    if (named) {
      const alt = options.lang ? await describePicture(named.name, lang) : undefined
      return searchPictures([named], query, options).map((hit) =>
        alt === undefined ? hit : { ...hit, alt },
      )
    }
    const [{ positions, terms }, sentences] = await Promise.all([
      queryTerms(query, lang),
      allSentences(wide),
    ])
    return searchPictures(
      all.map((e) => ({ ...e, sentence: sentences.get(e.name) })),
      query,
      { ...options, positions, terms },
    )
  },
  browse: browsePictures,
  describe: describePicture,
}
