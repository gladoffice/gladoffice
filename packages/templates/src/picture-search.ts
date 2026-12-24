// SPDX-License-Identifier: MIT
// Searching the image library (docs/spec/agent-editors.md, Library pictures; docs/spec/ai.md,
// Outside agents): decoding the browser index's rows and ranking pictures for a query. Pure, no
// DOM and no fetch: the in-app agent runs it on the index the browser loads, the CLI and MCP
// server on the checkout's files.
import type { PictureChoice, PictureHit } from '@gladoffice/artboard/model'
import type { Slot } from '@gladoffice/artboard/search/expand'
import { foldDiacritics, lexiconBucket } from '@gladoffice/artboard/search/lexicon-shards.mjs'
import {
  INDEX_FLAGS,
  ofPictureType,
  type PictureForm,
  type ColourName,
  type IndexHead,
  type IndexNames,
  type IndexRow,
  type KeywordShard,
  type PictureMedium,
} from '../scripts/picture-records.mjs'
import { STYLE_PICTURE_NAME_RE } from '../scripts/picture-library.mjs'
import type { PictureEntry } from './picture-rank'

/**
 * A style's sample picture (IMAGES.md, Style pictures: `<style>--<theme>.webp`). Every list of
 * pictures shows the real photos and illustrations first and these after them
 * (docs/spec/libraries.md, 6).
 */
export const isStyleSample = (name: string): boolean => STYLE_PICTURE_NAME_RE.test(name)

/** `list` with the style samples after the other pictures, each part in its own order */
export const samplesLast = <T extends { name: string }>(list: readonly T[]): T[] => [
  ...list.filter((entry) => !isStyleSample(entry.name)),
  ...list.filter((entry) => isStyleSample(entry.name)),
]

/** What a library picture is (IMAGES.md §12). */
export type PictureKind = NonNullable<PictureHit['kind']>

/** An entry of the browser index with what the library browser filters and searches by. */
export interface LibraryEntry extends PictureEntry {
  kind: PictureKind
  colours: ColourName[]
  /**
   * its keywords (the lexicon concepts of its sentence, a typical picture's tags) as
   * positions in the keyword list, whose token shards only a search reads (`pictureTerms`)
   */
  keywordIds: number[]
  /** the Suggested lists and restyles may offer it (not `library: false`) */
  suggested: boolean
  /** how many templates use it (the browse order, docs/spec/libraries.md, 8) */
  uses: number
  /** its import day: a position in the index's `days`, newest first; -1 for none */
  day: number
  /** a typical picture (`origin: "typical"`) */
  typical: boolean
  /** how it is rendered (IMAGES.md §12), absent when unknown */
  medium?: PictureMedium
  /** what it is, from the manifest's kind (a graphic has none) */
  form?: PictureForm
  /** drawn nearest-neighbour at any size (a pixel picture, IMAGES.md §11c), absent otherwise */
  pixelated?: true
}

const FORMS: readonly PictureForm[] = ['photo', 'illustration', 'texture']

/** A row of an index shard as the entry it stands for (IMAGES.md §12, Browser index). */
export function decode(row: IndexRow, index: IndexHead): LibraryEntry {
  const [name, styles, aspect, side, flags, subject, kind, colours, keywords, uses, day, medium] =
    row
  const entry: LibraryEntry = {
    name,
    styles: styles.map((i) => index.styles[i]!),
    aspect: aspect / 100,
    textSide: index.sides[side] ?? 'none',
    cutout: !!(flags & INDEX_FLAGS.cutout),
    flags: flags & INDEX_FLAGS.cropSquareTight ? ['crop-square-tight'] : [],
    thumb: !!(flags & INDEX_FLAGS.thumb),
    kind: index.kinds?.[kind] ?? 'picture',
    colours: (index.colours ?? []).filter((_, bit) => (colours ?? 0) & (1 << bit)),
    keywordIds: keywords ?? [],
    suggested: !(flags & INDEX_FLAGS.notSuggested),
    uses: uses ?? 0,
    day: day ?? -1,
    typical: !!(flags & INDEX_FLAGS.typical),
  }
  if (subject >= 0) entry.subject = index.subjects[subject]
  const form = FORMS.find((f) => flags & INDEX_FLAGS[f])
  if (form) entry.form = form
  if (flags & INDEX_FLAGS.pixelated) entry.pixelated = true
  const made = medium !== undefined && medium >= 0 ? index.mediums?.[medium] : undefined
  if (made) entry.medium = made
  return entry
}

/**
 * `list` in the browse order (docs/spec/libraries.md, 8): the subject groups in `rail`'s order
 * (a picture of no listed group after them), then the most used, a typical picture first, the
 * newest import day first, and the name; the style samples after the other pictures.
 */
export function browseOrder<
  T extends Pick<LibraryEntry, 'name' | 'subject' | 'uses' | 'day' | 'typical'>,
>(list: readonly T[], rail: readonly string[]): T[] {
  const group = (entry: T) => {
    const at = rail.indexOf(entry.subject?.split('/')[0] ?? '')
    return at < 0 ? rail.length : at
  }
  const age = (entry: T) => (entry.day < 0 ? Infinity : entry.day)
  return samplesLast(
    [...list].sort(
      (a, b) =>
        group(a) - group(b) ||
        b.uses - a.uses ||
        Number(b.typical) - Number(a.typical) ||
        age(a) - age(b) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    ),
  )
}

/** The picture a hit hands out; a pixel picture says it is drawn nearest-neighbour. */
export const choice = ({
  name,
  aspect,
  textSide,
  thumb,
  pixelated,
}: PictureEntry & { pixelated?: true }): PictureChoice => ({
  name,
  aspect,
  textSide,
  thumb,
  ...(pixelated ? { pixelated } : {}),
})

/** a text folded as the lexicon folds it */
const lower = (text: string) => foldDiacritics(text.toLowerCase())
const words = (text: string) =>
  lower(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
/** a plural's singular: textures → texture */
const single = (word: string) => (word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word)

/**
 * An index entry with what a search may also know of it: its subject sentence
 * (`library.json`'s `subjectSentence`, the sentence files), its kind, colours and keywords.
 */
export type DescribedEntry = PictureEntry & {
  sentence?: string
  kind?: PictureKind
  suggested?: boolean
  colours?: readonly ColourName[]
  /** its keywords, or their positions in `keywords` of `pictureTerms` */
  keywords?: readonly string[]
  keywordIds?: readonly number[]
  medium?: PictureMedium
  form?: PictureForm
}

/** What one picture is searched by (IMAGES.md §12, Searching). */
export interface PictureTerms {
  /** its subject id's words and its subject and group names' */
  subject: Set<string>
  subjectText: string
  sentence: Set<string>
  /** its styles' id words and names' */
  styles: Set<string>
  styleText: string
  /** its keywords (lexicon concepts and a typical picture's tags) and their words */
  keywords: Set<string>
}

/**
 * The terms of each picture, built once per picture: the subject and style ids, with the
 * names of `names` (`names.<lang>.json` files of the index) where given; an entry's
 * `keywordIds` stand for the tokens `tokens` lists for them (`keywordTokens`: those of the
 * keyword shards a search read).
 */
export function pictureTerms(
  index?: Pick<IndexHead, 'subjects' | 'styles'>,
  names: readonly IndexNames[] = [],
  tokens: ReadonlyMap<number, readonly string[]> = new Map(),
): (entry: DescribedEntry) => PictureTerms {
  const text = (list: string[]) => list.filter(Boolean).map(lower).join(' | ')
  const named = (ids: readonly string[], of: (names: IndexNames, i: number) => string[]) =>
    new Map(
      ids.map((id, i) => {
        const list = [id, ...names.flatMap((file) => of(file, i))].filter(Boolean)
        return [id, { words: new Set(list.flatMap(words)), text: text(list) }]
      }),
    )
  const subjectOf = named(index?.subjects ?? [], (file, i) => {
    const group = index!.subjects[i]!.split('/')[0]!
    return [file.subjects[i]!, file.groups[group]!]
  })
  const styleOf = named(index?.styles ?? [], (file, i) => [file.styles[i]!])
  const own = (id: string) => ({ words: new Set(words(id)), text: lower(id) })
  const cache = new Map<string, PictureTerms>()
  return (entry) => {
    let found = cache.get(entry.name)
    if (!found) {
      const subject = entry.subject
        ? (subjectOf.get(entry.subject) ?? own(entry.subject))
        : undefined
      const styles = entry.styles.map((id) => styleOf.get(id) ?? own(id))
      found = {
        subject: subject?.words ?? new Set(),
        subjectText: subject?.text ?? '',
        sentence: new Set(words(entry.sentence ?? '')),
        styles: new Set(styles.flatMap((s) => [...s.words])),
        styleText: styles.map((s) => s.text).join(' | '),
        keywords: new Set(
          entry.keywords
            ? entry.keywords.flatMap((k) => [lower(k), ...lower(k).split(' ')])
            : (entry.keywordIds ?? []).flatMap((i) => tokens.get(i) ?? []),
        ),
      }
      cache.set(entry.name, found)
    }
    return found
  }
}

/** A query position: the typed text and the English concepts it stands for (`Slot`, expand.ts). */
export type QueryPosition = Pick<Slot, 'concepts'>

/**
 * The keyword tokens a search looks up (IMAGES.md §12, Browser index): the folded concepts of
 * its positions and their singulars, each once.
 */
export function queryTokens(positions: readonly QueryPosition[]): string[] {
  const terms = positions.flatMap((p) => p.concepts.map(lower))
  return [...new Set(terms.flatMap((term) => [term, single(term)]))]
}

/** The keyword shards (`keywords-<n>.json`) that hold `tokens`, of `count`. */
export const tokenShards = (tokens: readonly string[], count: number): number[] =>
  count ? [...new Set(tokens.map((token) => lexiconBucket(token, count)))] : []

/** Keyword position → the tokens that stand for it, in the shards read. */
export function keywordTokens(shards: Iterable<KeywordShard>): Map<number, string[]> {
  const out = new Map<number, string[]>()
  for (const shard of shards)
    for (const [token, at] of Object.entries(shard)) {
      let id = 0
      for (const step of typeof at === 'number' ? [at] : at) {
        id += step
        const list = out.get(id)
        if (list) list.push(token)
        else out.set(id, [token])
      }
    }
  return out
}

/** a query's words as positions of their own, for a search without the lexicon */
const plainPositions = (query: string): QueryPosition[] =>
  words(query).map((word) => ({ concepts: [word] }))

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/

/** how well one concept of a position matches a picture; whether only a style name did */
function termScore(entry: DescribedEntry, find: PictureTerms, raw: string) {
  const term = lower(raw)
  // a phrase, a hyphenated word or CJK text is looked for in the names
  const phrase = /[^\p{L}\p{N}]/u.test(term) || CJK.test(term)
  let score = 0
  if (find.subject.has(term) || (phrase && find.subjectText.includes(term))) score += 3
  else if (term.length >= 3 && [...find.subject].some((s) => s.startsWith(term))) score += 2
  if (find.keywords.has(term) || find.keywords.has(single(term))) score += 2
  if (find.sentence.has(term)) score += 1
  if (entry.colours?.includes(term === 'gray' ? 'grey' : (term as ColourName))) score += 1
  const kind = entry.kind && entry.kind !== 'picture' ? entry.kind : undefined
  // a kind named by the term or by one word of a phrase ("paper texture")
  if (kind && words(term).some((word) => kind === word || kind === single(word))) score += 1
  const style = find.styles.has(term) || (phrase && find.styleText.includes(term))
  return { score: score || (style ? 1 : 0), style }
}

/**
 * How well a picture matches the query's positions (IMAGES.md §12, Searching): per
 * position its best concept, by subject 3 (a word starting a subject word 2), keyword 2,
 * a word of its sentence 1, a colour name or its kind 1 each, and a style name 1 only where
 * nothing else matched; `matched` counts the positions that matched. A picture that matched a
 * style name ranks just below the same score without one, so "nature" shows nature photos
 * before the "Nature print" style's pictures (libraries.md, 6). Its file name matches every
 * position, first.
 */
export function matchPicture(
  entry: DescribedEntry,
  find: PictureTerms,
  positions: readonly QueryPosition[],
  query = '',
): { score: number; matched: number } {
  if (query && entry.name === query.trim()) return { score: 1000, matched: positions.length }
  let total = 0
  let matched = 0
  let styled = false
  for (const position of positions) {
    let best = 0
    for (const concept of position.concepts) {
      const { score, style } = termScore(entry, find, concept)
      if (style) styled = true
      best = Math.max(best, score)
    }
    if (best) matched++
    total += best
  }
  return { score: total ? total * 2 - Number(styled) : 0, matched }
}

/**
 * Whether a search over `kinds` takes the entry (docs/spec/editors.md, Library pictures):
 * without kinds, the suggested pictures of a subject, as before; with them, every picture
 * of those kinds.
 */
export function ofKinds(entry: DescribedEntry, kinds?: readonly PictureKind[]): boolean {
  if (!kinds) return entry.suggested !== false && (entry.kind ?? 'picture') === 'picture'
  return kinds.includes(entry.kind ?? 'picture')
}

/**
 * Pictures matching `query`, best first (`picture_search`, the CLI's `design pictures`):
 * those any position matches, more positions and a higher score first; a slot's shape breaks
 * ties. `positions` are the query's lexicon positions (its plain words without them), `terms`
 * what each picture is searched by (its ids without it); `type`, a choice of the Type filter,
 * keeps only the pictures of that type (IMAGES.md §12), of any kind unless `kinds` are given.
 */
export function searchPictures(
  entries: Iterable<DescribedEntry>,
  query: string,
  options: {
    n: number
    slot?: { width: number; height: number }
    exclude?: string[]
    kinds?: readonly PictureKind[]
    type?: string
    positions?: readonly QueryPosition[]
    terms?: (entry: DescribedEntry) => PictureTerms
  },
): PictureHit[] {
  const exclude = new Set(options.exclude ?? [])
  const aspect = options.slot ? options.slot.width / Math.max(1, options.slot.height) : undefined
  const off = (e: PictureEntry) => (aspect ? Math.abs(Math.log(e.aspect / aspect)) : 0)
  const positions = options.positions ?? plainPositions(query)
  const terms = options.terms ?? pictureTerms()
  return [...entries]
    .filter(
      (e) =>
        !exclude.has(e.name) &&
        (options.type
          ? ofPictureType(options.type, e.form, e.medium) &&
            (!options.kinds || ofKinds(e, options.kinds))
          : ofKinds(e, options.kinds)),
    )
    .map((entry) => ({ entry, ...matchPicture(entry, terms(entry), positions, query) }))
    .filter((hit) => hit.score > 0)
    .sort(
      (a, b) =>
        // the style samples after the real photos and illustrations
        Number(isStyleSample(a.entry.name)) - Number(isStyleSample(b.entry.name)) ||
        b.matched - a.matched ||
        b.score - a.score ||
        off(a.entry) - off(b.entry) ||
        a.entry.name.localeCompare(b.entry.name, 'en'),
    )
    .slice(0, options.n)
    .map(({ entry }) => ({
      ...choice(entry),
      ...(entry.subject ? { subject: entry.subject } : {}),
      styles: entry.styles.slice(0, 3),
      ...(options.kinds ? { kind: entry.kind ?? 'picture' } : {}),
    }))
}
