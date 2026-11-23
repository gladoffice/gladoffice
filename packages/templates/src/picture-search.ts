// SPDX-License-Identifier: MIT
// Searching the picture library (docs/spec/agent-editors.md, Library pictures; docs/spec/ai.md,
// Outside agents): decoding the browser index's rows and ranking pictures for a query. Pure, no
// DOM and no fetch: the in-app agent runs it on the index the browser loads, the CLI and MCP
// server on the checkout's files.
import type { PictureChoice, PictureHit } from '@gladoffice/artboard/model'
import {
  INDEX_FLAGS,
  type ColourName,
  type IndexHead,
  type IndexRow,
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
  /** the lexicon concepts of its subject sentence */
  keywords: string[]
  /** the Suggested lists and restyles may offer it (not `library: false`) */
  suggested: boolean
  /** how many templates use it (the browse order, docs/spec/libraries.md, 8) */
  uses: number
  /** its import day: a position in the index's `days`, newest first; -1 for none */
  day: number
  /** a typical picture (`origin: "typical"`) */
  typical: boolean
}

/** A row of an index shard as the entry it stands for (IMAGES.md §12, Browser index). */
export function decode(row: IndexRow, index: IndexHead): LibraryEntry {
  const [name, styles, aspect, side, flags, subject, kind, colours, keywords, uses, day] = row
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
    keywords: (keywords ?? []).map((i) => index.keywords[i]!),
    suggested: !(flags & INDEX_FLAGS.notSuggested),
    uses: uses ?? 0,
    day: day ?? -1,
    typical: !!(flags & INDEX_FLAGS.typical),
  }
  if (subject >= 0) entry.subject = index.subjects[subject]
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

export const choice = ({ name, aspect, textSide, thumb }: PictureEntry): PictureChoice => ({
  name,
  aspect,
  textSide,
  thumb,
})

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** An index entry with its subject sentence (`library.json`'s `subjectSentence`), where the host has it. */
export type DescribedEntry = PictureEntry & {
  sentence?: string
  kind?: PictureKind
  suggested?: boolean
}

/**
 * How well a picture matches the query words: its name exactly, a word of its subject
 * (`business/finance`), a word of its subject sentence, and, for a picture that is not a
 * picture of a subject, its kind (`texture`). A word of one of its styles counts only where
 * nothing else matched the word, and a picture that needed a style name ranks just below the
 * same score without one: "nature" shows nature photos before the "Nature print" style's
 * pictures (libraries.md, 6).
 */
function pictureScore(entry: DescribedEntry, query: string): number {
  if (entry.name === query.trim()) return 100
  const subject = new Set(words(entry.subject ?? ''))
  const styles = new Set(entry.styles.flatMap(words))
  const sentence = new Set(words(entry.sentence ?? ''))
  const kind = entry.kind && entry.kind !== 'picture' ? entry.kind : undefined
  let score = 0
  let styled = false
  for (const word of words(query)) {
    let found = 0
    if (subject.has(word)) found += 3
    else if ([...subject].some((s) => s.startsWith(word) && word.length >= 3)) found += 2
    if (sentence.has(word)) found += 1
    if (kind && (word === kind || word === `${kind}s`)) found += 1
    if (!found && styles.has(word)) found = 1
    if (styles.has(word)) styled = true
    score += found
  }
  return score ? score * 2 - Number(styled) : 0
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

/** Pictures matching `query`, best first; a slot's shape breaks ties. */
export function searchPictures(
  entries: Iterable<DescribedEntry>,
  query: string,
  options: {
    n: number
    slot?: { width: number; height: number }
    exclude?: string[]
    kinds?: readonly PictureKind[]
  },
): PictureHit[] {
  const exclude = new Set(options.exclude ?? [])
  const aspect = options.slot ? options.slot.width / Math.max(1, options.slot.height) : undefined
  const off = (e: PictureEntry) => (aspect ? Math.abs(Math.log(e.aspect / aspect)) : 0)
  return [...entries]
    .filter((e) => !exclude.has(e.name) && ofKinds(e, options.kinds))
    .map((entry) => ({ entry, score: pictureScore(entry, query) }))
    .filter((hit) => hit.score > 0)
    .sort(
      (a, b) =>
        // the style samples after the real photos and illustrations
        Number(isStyleSample(a.entry.name)) - Number(isStyleSample(b.entry.name)) ||
        b.score - a.score ||
        off(a.entry) - off(b.entry) ||
        a.entry.name.localeCompare(b.entry.name),
    )
    .slice(0, options.n)
    .map(({ entry }) => ({
      ...choice(entry),
      ...(entry.subject ? { subject: entry.subject } : {}),
      styles: entry.styles.slice(0, 3),
      ...(options.kinds ? { kind: entry.kind ?? 'picture' } : {}),
    }))
}
