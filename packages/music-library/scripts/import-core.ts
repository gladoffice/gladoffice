// SPDX-License-Identifier: Apache-2.0
/**
 * The import's rules (docs/spec/music-library.md, Import), free of file access so tests
 * run them on small scores: the gate, the author, near-duplicates, duplicate names and the
 * facets computed from a score.
 */
import { convertSchema1 } from '../../../tools/gladmusic-schema1'
import { claudeNameProblem, toolNameProblem } from '../../../tools/author-names.mjs'
import {
  DRUM_PRESETS,
  arrange,
  checkScore,
  freeLicenseOf,
  fromSourceRecord,
  parseMusicFile,
  secondsAt,
  serialize,
  withComposers,
  writeMusicText,
  type MusicDoc,
  type SourceRecord,
} from '@gladoffice/music-core'
import type { LibraryCatalog, LibraryPiece, LibraryStyle, StyleGroup } from '../src/catalog'
import { CLASSICAL_PERIODS, SHARDS, STYLE_GROUPS, isShardPiece } from '../src/catalog'
import type { Collection } from '../src/catalog'
import { moodTags, pieceMoods } from '../src/moods'
import { PLACELESS_WORLD_STYLES, STYLE_PLACES, slug } from '../src/places'

/** what the generator wrote beside each piece */
export interface PieceMeta {
  id: string
  name: string
  description: string
  style: string
  moods?: string[]
  uses?: string[]
  /** tags of `src/tags.ts`; the style's are added */
  tags?: string[]
  popularity?: number
  loopable?: boolean
  instruments?: string[]
  /** `video-score`: a soundtrack of the video templates, written into its shard (Video scores) */
  collection?: string
}
export interface PieceReport {
  ok?: boolean
  warnings?: unknown[]
  clippedSamples?: number
  /** Duet's reports keep the render's clipped-sample count here (spec, Duet) */
  level?: { clippedSamples?: number }
}
export interface StyleDefinition {
  id: string
  name: string
  group: string
  region?: string | null
}

/**
 * A score from outside the repository (a delivery, the classical sources, a baseline
 * library): a schema 1 file is converted by tools/gladmusic-schema1.ts first
 * (docs/spec/music-library.md, Duet), the development layout and the old meta of the
 * classical sources are rewritten (Import), then it is read through the strict gate.
 * `lyricLangs` names the development layout's verses as lyric versions (Classical pieces).
 */
export function readOutsideScore(
  input: Uint8Array | string,
  lyricLangs?: readonly string[],
): MusicDoc {
  const text = typeof input === 'string' ? input : new TextDecoder().decode(input)
  const raw: unknown = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
  if (!isRecord(raw) || !isRecord(raw.meta)) return parseMusicFile(convertSchema1(text))
  const meta = currentMeta(raw.meta)
  const development =
    Array.isArray(raw.sections) &&
    raw.sections.some(
      (s) => isRecord(s) && Array.isArray(s.bars) && s.bars.some((b) => isRecord(b?.notes)),
    )
  if (!development) return parseMusicFile(convertSchema1(JSON.stringify({ ...raw, meta })))
  const doc = { ...raw, schema: 2, meta } as unknown as MusicDoc
  if (lyricLangs?.length) versionLyrics(doc, lyricLangs)
  return parseMusicFile(writeMusicText(doc))
}

/** The verses as lyric versions: with one language every verse is in it, else verse n in the nth. */
export function versionLyrics(doc: MusicDoc, langs: readonly string[]): void {
  doc.lyrics = {
    default: langs[0]!,
    versions: Object.fromEntries(langs.map((lang) => [lang, { lang }])),
  }
  for (const section of doc.sections)
    for (const bar of section.bars)
      for (const events of Object.values(bar.notes))
        for (const event of events)
          event.lyric = event.lyric?.map((words) =>
            langs.length === 1
              ? { ...words, version: langs[0]! }
              : { ...words, verse: undefined, version: langs[(words.verse ?? 1) - 1]! },
          )
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** `meta` from before the common metadata: `composer`, and `source` as a record. */
function currentMeta(meta: Record<string, unknown>): Record<string, unknown> {
  const { composer, source, ...rest } = meta
  return {
    ...rest,
    ...(typeof composer === 'string' ? { authors: [{ name: composer, role: 'composer' }] } : {}),
    ...(isRecord(source)
      ? fromSourceRecord(source as unknown as SourceRecord)
      : source === undefined
        ? {}
        : { source }),
  }
}

/** Why a piece cannot be taken, or null when it passes (step 1, Gate). */
export function gateReason(
  report: PieceReport | undefined,
  meta: Partial<PieceMeta> | undefined,
  text: string | undefined,
): { reason: string } | { doc: MusicDoc } {
  if (!report) return { reason: 'no report' }
  if (!report.ok) return { reason: 'report not ok' }
  if (report.warnings?.length) return { reason: `${report.warnings.length} warnings` }
  const clipped = report.clippedSamples ?? report.level?.clippedSamples
  if (clipped !== 0) return { reason: `clipped samples: ${clipped}` }
  if (!meta?.name?.trim()) return { reason: 'no name' }
  if (meta.collection !== undefined && !(meta.collection in SHARDS))
    return { reason: `unknown collection ${meta.collection}` }
  if (text === undefined) return { reason: 'no score' }
  let doc: MusicDoc
  try {
    doc = readOutsideScore(text)
  } catch (error) {
    return { reason: `does not parse: ${error instanceof Error ? error.message : String(error)}` }
  }
  const issues = checkScore(doc)
  if (issues.length) return { reason: `check: ${issues.map((issue) => issue.code).join(', ')}` }
  return { doc }
}

/**
 * "gpt-6.1-sol xhigh" → "GPT 6.1 Sol xhigh", "opus-5.5 medium" → "Claude Opus 5.5 medium", as
 * templates write `author`; a Claude model without its effort is refused
 * (docs/spec/author-names.md).
 */
export function authorName(model: string): string {
  const [id = '', ...effort] = model.trim().split(/\s+/)
  const name = id
    .split('-')
    .filter(Boolean)
    .map((part) =>
      part.toLowerCase() === 'gpt'
        ? 'GPT'
        : /^\d/.test(part)
          ? part
          : part[0]!.toUpperCase() + part.slice(1),
    )
    .join(' ')
    .replace(/^(Fable|Opus|Sonnet|Haiku) /, 'Claude $1 ')
  const author = [name, ...effort].join(' ')
  const problem = claudeNameProblem(author) ?? toolNameProblem(author)
  if (problem) throw new Error(`MODEL "${model.trim()}": ${problem}`)
  return author
}

// ---- near-duplicates (the generator's tools/collect.py) ----

const NOTE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
/** pitch class of a note or chord name ("Bb", "F#m7"), or null */
function pitchClass(name: string): number | null {
  const match = /^([A-G])([#b]?)/.exec(name)
  if (!match) return null
  return (NOTE[match[1]!]! + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0) + 12) % 12
}
const TICKS: Record<number, number> = { 1: 16, 2: 8, 4: 4, 8: 2, 16: 1 }

export interface Fingerprint {
  melody: Set<string>
  chords: Set<string>
  /** no track is marked as the tune and several could be it: the highest was taken */
  guessed: boolean
}

/** the name a score gives the track of its tune */
const TUNE = /^main melody/i

/**
 * Melody: the track marked as the tune, else the notes track with the highest mean pitch
 * (which may be a bell or a guitar above the lead), its notes along the form as
 * (interval, duration in 16ths), 6-grams. Chords: (root relative to the key, quality)
 * along the form, 4-chord windows.
 */
export function fingerprint(doc: MusicDoc): Fingerprint {
  const sections = new Map(doc.sections.map((section) => [section.id, section]))
  const tracks = new Map<string, [number, number][]>()
  const chords: string[] = []
  const tonic = pitchClass(doc.global.key)
  for (const id of doc.form) {
    const section = sections.get(id)
    if (!section) continue
    for (const bar of section.bars) {
      for (const [track, events] of Object.entries(bar.notes))
        for (const event of events) {
          if (event.pitch === null) continue
          const ticks = TICKS[event.dur.base]! * (event.dur.dots ? 1.5 : 1)
          let list = tracks.get(track)
          if (!list) tracks.set(track, (list = []))
          list.push([event.pitch, ticks])
        }
      for (const chord of bar.chords ?? []) {
        const root = pitchClass(chord.symbol)
        if (root === null || tonic === null) continue
        const quality = chord.symbol.replace(/^[A-G][#b]?/, '').split('/')[0]
        chords.push(`${(root - tonic + 12) % 12}${quality}`)
      }
    }
  }
  const mean = (notes: [number, number][]) => notes.reduce((a, [p]) => a + p, 0) / notes.length
  const tune = doc.tracks.find((track) => TUNE.test(track.name) && tracks.has(track.id))
  let melody: [number, number][] = tune ? tracks.get(tune.id)! : []
  if (!tune)
    for (const notes of tracks.values())
      if (!melody.length || mean(notes) > mean(melody)) melody = notes
  const steps = melody.slice(1).map(([pitch, ticks], i) => `${pitch - melody[i]![0]}/${ticks}`)
  const grams = (items: string[], n: number) => {
    const set = new Set<string>()
    for (let i = 0; i + n <= items.length; i++) set.add(items.slice(i, i + n).join(' '))
    return set
  }
  return {
    melody: grams(steps, 6),
    chords: grams(chords, 4),
    guessed: !tune && tracks.size > 1,
  }
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let shared = 0
  for (const item of a) if (b.has(item)) shared++
  return shared / (a.size + b.size - shared)
}

export const MELODY_SIMILAR = 0.15
export const CHORDS_SIMILAR = 0.5

export interface Dropped {
  id: string
  /** the piece it is too close to */
  like: string
  melody: number
  chords: number
  /** only the melodies are alike, and one of them is a guess: listed for a look, not dropped */
  look: boolean
}

/** The first of `others` the piece is too close to (melody ≥ 0.15 or chords ≥ 0.5), a sure one before a guess. */
function tooClose(
  piece: { id: string; print: Fingerprint },
  others: readonly { id: string; print: Fingerprint }[],
): Dropped | undefined {
  let guess: Dropped | undefined
  for (const other of others) {
    const melody = jaccard(piece.print.melody, other.print.melody)
    const chords = jaccard(piece.print.chords, other.print.chords)
    if (melody < MELODY_SIMILAR && chords < CHORDS_SIMILAR) continue
    const look = chords < CHORDS_SIMILAR && (piece.print.guessed || other.print.guessed)
    const match = { id: piece.id, like: other.id, melody, chords, look }
    if (!look) return match
    guess ??= match
  }
  return guess
}

/**
 * Within a style, in id order, a piece too close to one already kept is dropped (melody
 * ≥ 0.15 or chords ≥ 0.5); one marked `look` is listed and kept. `kept` seeds the pieces
 * already kept, per style.
 */
export function nearDuplicates(
  pieces: readonly { id: string; style: string; print: Fingerprint }[],
  kept = new Map<string, { id: string; print: Fingerprint }[]>(),
): Dropped[] {
  const dropped: Dropped[] = []
  for (const piece of [...pieces].sort((a, b) => a.id.localeCompare(b.id))) {
    const same = kept.get(piece.style) ?? []
    const match = tooClose(piece, same)
    if (match) dropped.push(match)
    if (!match || match.look) kept.set(piece.style, [...same, piece])
  }
  return dropped
}

// ---- duplicate names ----

export const RENAME_WORDS = [
  'Reprise',
  'Revisited',
  'Variation',
  'Encore',
  'Echoes',
  'Afterglow',
  'Interlude',
  'Refrain',
] as const

/** a small, stable hash of a string */
function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

const nameKey = (name: string) => name.trim().toLowerCase()

/**
 * Names compared trimmed and ignoring case, in id order: a later piece whose name is taken
 * gets the first free `<name> <word>`, the words tried from a start its id's hash gives.
 * A reserved name is taken from the start.
 */
export function renameDuplicates(
  pieces: readonly { id: string; name: string }[],
  /** names other pieces keep as they are (a full import's kept shard, Video scores) */
  reserved: readonly string[] = [],
): { id: string; from: string; to: string }[] {
  const taken = new Set<string>(reserved.map(nameKey))
  const renames: { id: string; from: string; to: string }[] = []
  const sorted = [...pieces].sort((a, b) => a.id.localeCompare(b.id))
  // every original name is reserved first, so a new title never takes a later piece's
  const originals = new Set(sorted.map((piece) => nameKey(piece.name)))
  for (const piece of sorted) {
    const name = piece.name.trim()
    if (!taken.has(nameKey(name))) {
      taken.add(nameKey(name))
      continue
    }
    const start = hash(piece.id) % RENAME_WORDS.length
    let next: string | undefined
    for (let round = 0; !next; round++)
      for (let i = 0; i < RENAME_WORDS.length && !next; i++) {
        const word = RENAME_WORDS[(start + i) % RENAME_WORDS.length]
        const candidate = round ? `${name} ${word} ${round + 1}` : `${name} ${word}`
        if (!taken.has(nameKey(candidate)) && !originals.has(nameKey(candidate))) next = candidate
      }
    taken.add(nameKey(next))
    renames.push({ id: piece.id, from: name, to: next })
  }
  return renames
}

// ---- facets computed from a score and its meta ----

const USE_ALIASES: Record<string, string> = {
  social: 'social-media',
  product: 'product-demo',
  demo: 'product-demo',
  work: 'study',
}

/** a use as its slug; `social` → `social-media`, `product`/`demo` → `product-demo`, `work` → `study` */
export function normalizeUse(use: string): string {
  const value = slug(use)
  return USE_ALIASES[value] ?? value
}

/** each value once, in order */
const unique = <T>(items: Iterable<T>): T[] => [...new Set(items)]

/** the presets of the score's tracks, in track order; kick, snare and hat are `drums`, last */
export function instrumentsOf(doc: MusicDoc): string[] {
  const presets = doc.tracks.map((track) => track.instrument.preset as string)
  const drums = presets.some((preset) => (DRUM_PRESETS as string[]).includes(preset))
  return [
    ...unique(presets.filter((preset) => !(DRUM_PRESETS as string[]).includes(preset))),
    ...(drums ? ['drums'] : []),
  ]
}

/**
 * the form's length through the score's tempo map (bar tempos, ramps, mid-bar changes,
 * fermatas) and its bars' own meters, without the reverb tail, to 0.1 s
 */
export function secondsOf(doc: MusicDoc): number {
  const arrangement = arrange(doc)
  return Math.round(secondsAt(arrangement, arrangement.totalBeats) * 10) / 10
}

/**
 * The piece's main tempo: the BPM (to a whole number) that holds for the most beats of the
 * form, so a slow introduction does not name a fast movement's tempo; the score's opening
 * tempo for a piece without changes.
 */
export function bpmOf(doc: MusicDoc): number {
  const { tempo, totalBeats } = arrange(doc)
  const beats = new Map<number, number>()
  tempo.forEach((segment, i) => {
    const end = Math.min(tempo[i + 1]?.beat ?? totalBeats, totalBeats)
    const bpm = Math.round(60 / segment.spb)
    if (end > segment.beat) beats.set(bpm, (beats.get(bpm) ?? 0) + end - segment.beat)
  })
  let main = Math.round(doc.global.bpm)
  let most = 0
  for (const [bpm, count] of beats)
    if (count > most + 1e-9) {
      main = bpm
      most = count
    }
  return main
}

/**
 * A score's collection (Classical masterpieces): a source-tagged import whose sources are
 * all CC0 or public domain. Pieces composed in a period style have no `meta.source`.
 */
export function collectionOf(doc: MusicDoc): 'classical' | undefined {
  if (!doc.meta.source) return undefined
  const others = doc.meta.transcription?.others ?? []
  return freeLicenseOf(doc.meta) &&
    others.every((other) => other.license === 'CC0' || other.license === 'public-domain')
    ? 'classical'
    : undefined
}

export function pieceEntry(
  doc: MusicDoc,
  meta: PieceMeta,
  author: number,
  bytes: number,
): LibraryPiece {
  const tags = unique(
    [...(meta.tags ?? []), ...moodTags(meta.moods ?? [])].map((tag) => tag.trim().toLowerCase()),
  )
  return {
    id: meta.id,
    name: doc.meta.title,
    style: meta.style,
    author,
    moods: pieceMoods(meta.moods ?? []),
    uses: unique((meta.uses ?? []).map(normalizeUse).filter(Boolean)),
    ...(tags.length ? { tags } : {}),
    instruments: instrumentsOf(doc),
    loop: meta.loopable === true,
    bpm: bpmOf(doc),
    seconds: secondsOf(doc),
    key: doc.global.key,
    meter: doc.global.timeSig.join('/'),
    bytes,
    ...(collectionOf(doc)
      ? { collection: collectionOf(doc), popularity: meta.popularity ?? 0 }
      : meta.collection
        ? { collection: meta.collection as Collection }
        : {}),
  }
}

/**
 * A full import keeps the shard (Video scores): the shard pieces of `index` whose ids the
 * source's jobs (`ids`) do not have, each with its author's name and description.
 */
export function shardKept(
  index: {
    catalog: Pick<LibraryCatalog, 'authors' | 'pieces'>
    descriptions: Record<string, string>
  },
  ids: ReadonlySet<string>,
): { piece: LibraryPiece; author: string; description: string }[] {
  return index.catalog.pieces
    .filter((piece) => isShardPiece(piece) && !ids.has(piece.id))
    .map((piece) => ({
      piece,
      author: index.catalog.authors[piece.author]!,
      description: index.descriptions[piece.id] ?? '',
    }))
}

/** A piece of a job that passed the gate, with its author's name. */
export interface AddedPiece {
  meta: PieceMeta
  doc: MusicDoc
  author: string
}
type CatalogLists = Pick<LibraryCatalog, 'authors' | 'styles' | 'pieces'>

/**
 * Import's `--add` (Adding jobs): the pieces of some jobs join the library as it stands.
 * Near-duplicates of a library piece of their style (or of an added piece earlier in id
 * order) are dropped; a name another piece has is an error; a piece already in the
 * library under its id is replaced. Every other piece keeps its entry and description.
 */
export function addPieces(
  index: { catalog: CatalogLists; descriptions: Record<string, string> },
  libraryDoc: (id: string) => MusicDoc,
  added: readonly AddedPiece[],
  definitions: ReadonlyMap<string, StyleDefinition>,
): {
  catalog: CatalogLists
  descriptions: Record<string, string>
  files: { id: string; bytes: Uint8Array }[]
  dropped: Dropped[]
} {
  const ids = new Set(added.map(({ meta }) => meta.id))
  const others = index.catalog.pieces.filter((piece) => !ids.has(piece.id))
  const styles = new Set(added.map(({ meta }) => meta.style))
  const kept = new Map<string, { id: string; print: Fingerprint }[]>()
  for (const piece of others)
    if (styles.has(piece.style))
      kept.set(piece.style, [
        ...(kept.get(piece.style) ?? []),
        { id: piece.id, print: fingerprint(libraryDoc(piece.id)) },
      ])
  const dropped = nearDuplicates(
    added.map(({ meta, doc }) => ({ id: meta.id, style: meta.style, print: fingerprint(doc) })),
    kept,
  )
  const gone = new Set(dropped.filter((entry) => !entry.look).map((entry) => entry.id))
  const taking = added
    .filter(({ meta }) => !gone.has(meta.id))
    .sort((a, b) => a.meta.id.localeCompare(b.meta.id))
  const taken = new Set(others.map((piece) => nameKey(piece.name)))
  for (const { meta } of taking) {
    if (taken.has(nameKey(meta.name)))
      throw new Error(`${meta.id}: the name "${meta.name.trim()}" is taken`)
    taken.add(nameKey(meta.name))
  }
  const authors = [
    ...new Set([...index.catalog.authors, ...taking.map(({ author }) => author)]),
  ].sort()
  const pieces: LibraryPiece[] = others.map((piece) => ({
    ...piece,
    author: authors.indexOf(index.catalog.authors[piece.author]!),
  }))
  const descriptions: Record<string, string> = {}
  for (const piece of others) descriptions[piece.id] = index.descriptions[piece.id] ?? ''
  const files: { id: string; bytes: Uint8Array }[] = []
  for (const { meta, doc, author } of taking) {
    const name = meta.name.trim()
    const bytes = libraryFile(doc, name, author)
    files.push({ id: meta.id, bytes })
    pieces.push(
      pieceEntry(
        { ...doc, meta: { ...doc.meta, title: name } },
        meta,
        authors.indexOf(author),
        bytes.length,
      ),
    )
    descriptions[meta.id] = meta.description.trim()
  }
  const known = new Set(index.catalog.styles.map((style) => style.id))
  const newStyles = [...new Set(taking.map(({ meta }) => meta.style))]
    .filter((id) => !known.has(id))
    .map((id) => {
      const definition = definitions.get(id)
      if (!definition) throw new Error(`Style ${id} has no definition`)
      return styleEntry(definition)
    })
  return {
    catalog: { authors, styles: sortStyles([...index.catalog.styles, ...newStyles]), pieces },
    descriptions,
    files,
    dropped,
  }
}

/** The score as the library serves it: its title and composer author set, normalised. */
export function libraryFile(doc: MusicDoc, name: string, author: string): Uint8Array {
  return serialize({
    ...doc,
    meta: { ...doc.meta, title: name, authors: withComposers(doc.meta, author) },
  })
}

/** A style for the catalogue; group and region from its definition, places from `STYLE_PLACES`. */
export function styleEntry(definition: StyleDefinition): LibraryStyle {
  if (!(STYLE_GROUPS as readonly string[]).includes(definition.group))
    throw new Error(`Style ${definition.id}: unknown group ${definition.group}`)
  const group = definition.group as StyleGroup
  const places = [...(STYLE_PLACES[definition.id] ?? [])]
  if (group === 'world' && !places.length && !PLACELESS_WORLD_STYLES.has(definition.id))
    throw new Error(`World style ${definition.id} names no places (src/places.ts)`)
  return {
    id: definition.id,
    name: definition.name,
    group,
    region: group === 'world' && definition.region ? slug(definition.region) : null,
    places,
  }
}

const REGION_ORDER = [
  'east-asia',
  'central-asia',
  'south-asia',
  'southeast-asia',
  'middle-east',
  'europe',
  'africa',
  'latin-america',
  'north-america',
  'oceania',
  'global',
]

/** Styles in display order: by group, then region, then English name. */
export function sortStyles(styles: LibraryStyle[]): LibraryStyle[] {
  const rank = (style: LibraryStyle) => [
    STYLE_GROUPS.indexOf(style.group),
    style.region ? REGION_ORDER.indexOf(style.region) + 1 || REGION_ORDER.length + 1 : 0,
  ]
  return [...styles].sort((a, b) => {
    const [ga, ra] = rank(a)
    const [gb, rb] = rank(b)
    const period = (style: LibraryStyle) =>
      CLASSICAL_PERIODS.indexOf(
        style.id.replace('classical:', '') as (typeof CLASSICAL_PERIODS)[number],
      )
    return (
      ga! - gb! ||
      ra! - rb! ||
      (a.group === 'classical' ? period(a) - period(b) : 0) ||
      a.name.localeCompare(b.name, 'en')
    )
  })
}
