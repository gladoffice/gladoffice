// SPDX-License-Identifier: MIT
// Searching the picture library (docs/spec/agent-editors.md, Library pictures; docs/spec/ai.md,
// Outside agents): decoding the browser index's rows and ranking pictures for a query. Pure, no
// DOM and no fetch: the in-app agent runs it on the index the browser loads, the CLI and MCP
// server on the checkout's files.
import type { PictureChoice, PictureHit } from '@gladoffice/artboard'
import { INDEX_FLAGS, type IndexHead, type IndexRow } from '../scripts/picture-records.mjs'
import type { PictureEntry } from './picture-rank'

/** A row of an index shard as the entry it stands for (IMAGES.md §12, Browser index). */
export function decode(row: IndexRow, index: IndexHead): PictureEntry {
  const [name, styles, aspect, side, flags, subject] = row
  const entry: PictureEntry = {
    name,
    styles: styles.map((i) => index.styles[i]!),
    aspect: aspect / 100,
    textSide: index.sides[side] ?? 'none',
    cutout: !!(flags & INDEX_FLAGS.cutout),
    flags: flags & INDEX_FLAGS.cropSquareTight ? ['crop-square-tight'] : [],
    thumb: !!(flags & INDEX_FLAGS.thumb),
  }
  if (subject >= 0) entry.subject = index.subjects[subject]
  return entry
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
export type DescribedEntry = PictureEntry & { sentence?: string }

/**
 * How well a picture matches the query words: its name exactly, a word of its subject
 * (`business/finance`), a word of one of its styles, a word of its subject sentence.
 */
function pictureScore(entry: DescribedEntry, query: string): number {
  if (entry.name === query.trim()) return 100
  const subject = new Set(words(entry.subject ?? ''))
  const styles = new Set(entry.styles.flatMap(words))
  const sentence = new Set(words(entry.sentence ?? ''))
  let score = 0
  for (const word of words(query)) {
    if (subject.has(word)) score += 3
    else if ([...subject].some((s) => s.startsWith(word) && word.length >= 3)) score += 2
    if (styles.has(word)) score += 1
    if (sentence.has(word)) score += 1
  }
  return score
}

/** Pictures matching `query`, best first; a slot's shape breaks ties. */
export function searchPictures(
  entries: Iterable<DescribedEntry>,
  query: string,
  options: { n: number; slot?: { width: number; height: number }; exclude?: string[] },
): PictureHit[] {
  const exclude = new Set(options.exclude ?? [])
  const aspect = options.slot ? options.slot.width / Math.max(1, options.slot.height) : undefined
  const off = (e: PictureEntry) => (aspect ? Math.abs(Math.log(e.aspect / aspect)) : 0)
  return [...entries]
    .filter((e) => !exclude.has(e.name))
    .map((entry) => ({ entry, score: pictureScore(entry, query) }))
    .filter((hit) => hit.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        off(a.entry) - off(b.entry) ||
        a.entry.name.localeCompare(b.entry.name),
    )
    .slice(0, options.n)
    .map(({ entry }) => ({
      ...choice(entry),
      ...(entry.subject ? { subject: entry.subject } : {}),
      styles: entry.styles.slice(0, 3),
    }))
}
