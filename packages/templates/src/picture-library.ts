// SPDX-License-Identifier: MIT
/// <reference types="vite/client" />
// The picture library in the browser (docs/spec/editors.md, Pictures for a style;
// IMAGES.md §12, Browser index): the index's head and the shards a style needs, fetched
// once each beside the template files (dev servers and tests read the package's own), and
// the ranking over them. Loaded on first use, never with the catalogue index.
import type {
  PictureChoice,
  PictureLibrary,
  PictureOptions,
  PictureSlot,
} from '@gladoffice/artboard'
import { INDEX_FLAGS, type IndexHead, type IndexRow } from '../scripts/picture-records.mjs'
import { filesBase, pictureUrl } from './pictures'
import { choosePictures, rankPictures, type PictureEntry, type RankSlot } from './picture-rank'

/** how many similar styles' shards a ranking loads */
const SIMILAR = 24

/** a file of the index: from the template files in a build, from the package otherwise */
async function readIndexFile<T>(file: string): Promise<T> {
  if (import.meta.env.GLADOFFICE_TEMPLATES_URL) {
    const response = await fetch(new URL(`library/${file}`, filesBase()))
    if (!response.ok) throw new Error(`library/${file}: HTTP ${response.status}`)
    return response.json() as Promise<T>
  }
  return (await import('./catalog-bundled')).libraryFile(file) as Promise<T>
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
const shards = new Map<string, () => Promise<PictureEntry[]>>()

function decode(row: IndexRow, index: IndexHead): PictureEntry {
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

function shard(name: string, index: IndexHead): Promise<PictureEntry[]> {
  let load = shards.get(name)
  if (!load) {
    load = once(async () =>
      (await readIndexFile<IndexRow[]>(`${name}.json`)).map((row) => decode(row, index)),
    )
    shards.set(name, load)
  }
  return load()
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

const choice = ({ name, aspect, textSide, thumb }: PictureEntry): PictureChoice => ({
  name,
  aspect,
  textSide,
  thumb,
})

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

/** The picture library over the browser index (`TemplateLibrary.pictures`). */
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
}
