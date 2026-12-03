// SPDX-License-Identifier: Apache-2.0
/**
 * Classical pieces (docs/spec/music-library.md, Classical pieces):
 *
 *   bun scripts/classical.ts [--source <dir>] [--only <id>[,<id>…]]
 *
 * Adds the public-domain pieces listed in `classical/<id>.json` to `library/`: each
 * score is read from `<source>/<from>`, gated (parses, checks, names its sources, every
 * deviation explained), normalised with its title and composer, and its entry replaces
 * the piece's old one in the catalogue and search text. Every other piece stays as it is.
 * The import runs this at its end.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkScore, parseKey, type MusicDoc } from '@gladoffice/music-core'
import type { LibraryLyrics, LibraryPiece, LibraryStyle } from '../src/catalog'
import { CLASSICAL_PERIODS, classicalStyleId, pieceFile } from '../src/catalog'
import {
  libraryFile,
  pieceEntry,
  readOutsideScore,
  sortStyles,
  type PieceMeta,
} from './import-core'
import { composerNames } from '../src/composers'
import { readRegistry } from './composers'
import { readIndex, writeIndex } from './library-files'
import { PACKAGE, SOURCES, loadLyricsDeliveries } from './names'
import { partNames } from './part-names'

export const CLASSICAL_SOURCE = join(SOURCES, 'classical')

/** `classical/<id>.json`: the library meta and where the finished score is */
export interface ClassicalMeta extends PieceMeta {
  work?: string
  composer?: string
  /**
   * the encoding's source note (scoring, selection, edition), kept beside the listener's
   * description (Classical pieces, Descriptions)
   */
  sourceNote?: string
  /** the `.gladmusic` path under the classical source folder */
  from: string
  /**
   * track id → the name the library shows where the source's name says nothing of the part
   * (presentation only; Classical pieces, Track names), or a name chosen on purpose that the
   * part-name rules never rewrite (the Canon's "Piano (Violin I)"); every other track is
   * named by `partNames`
   */
  trackNames?: Record<string, string>
  /** section id → the name the library shows (presentation only, as `trackNames`) */
  sectionNames?: Record<string, string>
  /**
   * the opening key where the source encoding names its signature without the mode, or
   * lost the signature (Classical pieces, Key); the notes stay as they are
   */
  key?: string
}

/** Only the two ready-encoding batches the owner ordered into the library before listening. */
export interface ReadyEncodingReview {
  ownerDecision: '2026-10-26'
  batch: 'top200' | 'top500'
  status: 'pending'
  scoreIssues: ReturnType<typeof checkScore>
  deviations: NonNullable<MusicDoc['meta']['source']>['deviations']
}

/**
 * A presentation change the repair record lists: a track or section shown under another
 * name, or the opening key's name (`field: "key"`, with why).
 */
interface Presentation {
  track?: string
  section?: string
  field?: string
  from: string | null
  to: string
  why?: string
}

/**
 * The score with its tracks named by their parts (`partNames`), `trackNames`, `sectionNames`
 * and `key` applied; each of the last three must be in the record's `presentation` with
 * the source's old name (and a key with why), so the record shows it is not a note change.
 */
export function renameTracks(doc: MusicDoc, meta: ClassicalMeta, record: unknown): MusicDoc {
  const listed = (record as { presentation?: Presentation[] }).presentation ?? []
  const check = (kind: 'track' | 'section', id: string, from: string | undefined, to: string) => {
    if (from === undefined) throw new Error(`${meta.id}: ${kind}Names names no ${kind} ${id}`)
    if (!listed.some((e) => e[kind] === id && e.from === from && e.to === to))
      throw new Error(`${meta.id}: the record's presentation does not list ${kind} ${id} → "${to}"`)
  }
  for (const [id, name] of Object.entries(meta.trackNames ?? {}))
    check('track', id, doc.tracks.find((t) => t.id === id)?.name, name)
  for (const [id, name] of Object.entries(meta.sectionNames ?? {}))
    check('section', id, doc.sections.find((s) => s.id === id)?.name, name)
  if (meta.key !== undefined) {
    if (!parseKey(meta.key)) throw new Error(`${meta.id}: unknown key "${meta.key}"`)
    if (
      !listed.some(
        (e) => e.field === 'key' && e.from === doc.global.key && e.to === meta.key && e.why?.trim(),
      )
    )
      throw new Error(
        `${meta.id}: the record's presentation does not list key ${doc.global.key} → "${meta.key}" with why`,
      )
  }
  // a trackNames override is chosen on purpose: the part-name rules never rewrite it
  const parts = partNames(
    doc.tracks.map((track) => {
      const fixed = meta.trackNames?.[track.id]
      return fixed !== undefined
        ? { name: fixed, preset: track.instrument.preset, fixed: true }
        : { name: track.name, preset: track.instrument.preset }
    }),
  )
  return {
    ...doc,
    ...(meta.key !== undefined ? { global: { ...doc.global, key: meta.key } } : {}),
    tracks: doc.tracks.map((track, i) => ({ ...track, name: parts[i]! })),
    sections: doc.sections.map((section) =>
      meta.sectionNames?.[section.id]
        ? { ...section, name: meta.sectionNames[section.id]! }
        : section,
    ),
  }
}

/** Why a classical score cannot ship, or none (Classical pieces, Gate). */
export function classicalProblems(doc: MusicDoc, review?: ReadyEncodingReview): string[] {
  const pending =
    review?.ownerDecision === '2026-10-26' &&
    review.status === 'pending' &&
    ['top200', 'top500'].includes(review.batch)
  const issues = checkScore(doc)
  const problems =
    pending && JSON.stringify(issues) === JSON.stringify(review.scoreIssues)
      ? []
      : issues.map((issue) => `check: ${issue.code}`)
  const source = doc.meta.source
  if (!doc.meta.composer?.trim()) problems.push('no composer')
  if (!source) return [...problems, 'no meta.source']
  for (const license of [source.license, ...(source.others ?? []).map((o) => o.license)])
    if (license !== 'CC0' && license !== 'public-domain') problems.push(`licence ${license}`)
  const recordedDeviations =
    pending && JSON.stringify(source.deviations) === JSON.stringify(review.deviations)
  source.deviations.forEach((deviation, i) => {
    if (!deviation.explained?.trim() && !recordedDeviations)
      problems.push(`deviation ${i} unexplained: ${deviation.part ?? ''} ${deviation.what}`)
  })
  return problems
}

/** The classical metas in `classical/`, in id order. */
export function classicalMetas(root = PACKAGE): ClassicalMeta[] {
  const folder = join(root, 'classical')
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter((file) => file.endsWith('.json') && !file.endsWith('.repairs.json'))
    .sort()
    .map((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')) as ClassicalMeta)
}

/** Period styles belong exclusively to Classical masterpieces, in historical order. */
export function classicalStyles(styles: LibraryStyle[], metas: ClassicalMeta[]): LibraryStyle[] {
  const originals = styles.filter((style) => style.group !== 'classical')
  const names = [
    'Baroque (c. 1600–1750)',
    'Classical era (c. 1750–1820)',
    'Romantic (c. 1820–1910)',
    'Early 20th century',
    'Folk and traditional',
  ]
  for (const meta of metas)
    if (!(CLASSICAL_PERIODS as readonly string[]).includes(meta.style))
      throw new Error(`Unknown classical period style ${meta.style}`)
  const periods = CLASSICAL_PERIODS.map((period, i) => {
    return {
      name: names[i]!,
      id: classicalStyleId(period),
      group: 'classical' as const,
      region: null,
      places: [],
    }
  })
  return sortStyles([...originals, ...periods])
}

/**
 * Adds every classical piece to `library`, or only the ids in `only` (every other piece,
 * classical or not, keeps its file and entry); throws, writing nothing, when one fails the gate.
 */
export function addClassical(
  source = CLASSICAL_SOURCE,
  library = join(PACKAGE, 'library'),
  only?: readonly string[],
  translations = PACKAGE,
  // the lyrics deliveries, checked before any score is written; the full import passes the
  // ones it checked first (Lyrics)
  lyrics: ReadonlyMap<string, LibraryLyrics> = loadLyricsDeliveries(translations),
): string[] {
  const all = classicalMetas()
  const metas = only ? all.filter((meta) => only.includes(meta.id)) : all
  const missing = only?.filter((id) => !metas.some((meta) => meta.id === id)) ?? []
  if (missing.length) throw new Error(`No classical meta for ${missing.join(', ')}`)
  const { catalog, descriptions } = readIndex(library)
  const ids = new Set(metas.map((meta) => meta.id))
  const others = catalog.pieces.filter((piece) => !ids.has(piece.id))
  const taken = new Set(others.map((piece) => piece.name.trim().toLowerCase()))
  const styles = classicalStyles(catalog.styles, metas)
  const ready: { meta: ClassicalMeta; doc: MusicDoc; composer: string }[] = []
  const registry = composerNames(readRegistry())
  for (const meta of metas) {
    if (
      typeof meta.popularity !== 'number' ||
      !Number.isInteger(meta.popularity) ||
      meta.popularity < 0 ||
      meta.popularity > 100
    )
      throw new Error(`${meta.id}: popularity must be an integer from 0 to 100`)
    if (!meta.id.startsWith('classical-')) throw new Error(`${meta.id}: ids start with classical-`)
    if (taken.has(meta.name.trim().toLowerCase()))
      throw new Error(`${meta.id}: the name "${meta.name}" is taken`)
    const recordFile = join(PACKAGE, 'classical', `${meta.id}.repairs.json`)
    if (!existsSync(recordFile)) throw new Error(`${meta.id}: no repair record`)
    const record = JSON.parse(readFileSync(recordFile, 'utf8'))
    const original = readOutsideScore(readFileSync(join(source, meta.from)))
    const doc = renameTracks(
      {
        ...original,
        meta: {
          ...original.meta,
          ...(meta.composer ? { composer: meta.composer } : {}),
          ...(meta.work
            ? {
                source: {
                  ...original.meta.source!,
                  record: `https://github.com/gladoffice/gladoffice/blob/main/packages/music-library/classical/${meta.id}.repairs.json`,
                },
              }
            : {}),
        },
      },
      meta,
      record,
    )
    const problems = classicalProblems(doc, record.review)
    if (problems.length) throw new Error(`${meta.id}: ${problems.join('; ')}`)
    const composer = doc.meta.composer!.trim()
    if (registry.get(composer)?.composer.name !== composer)
      throw new Error(`${meta.id}: the composer "${composer}" is not a registry name (composers/)`)
    ready.push({ meta, doc, composer })
    taken.add(meta.name.trim().toLowerCase())
  }
  const authorNames = [
    ...new Set([
      ...others.map((piece) => catalog.authors[piece.author]!),
      ...ready.map((entry) => entry.composer),
    ]),
  ].sort()
  const pieces: LibraryPiece[] = others.map((piece) => ({
    ...piece,
    author: authorNames.indexOf(catalog.authors[piece.author]!),
  }))
  const kept: Record<string, string> = {}
  for (const piece of others) kept[piece.id] = descriptions[piece.id] ?? ''
  for (const { meta, doc, composer } of ready) {
    const name = meta.name.trim()
    const bytes = libraryFile(doc, name, composer)
    writeFileSync(join(library, pieceFile(meta.id)), bytes)
    pieces.push(
      pieceEntry(
        { ...doc, meta: { ...doc.meta, title: name } },
        { ...meta, style: classicalStyleId(meta.style) },
        authorNames.indexOf(composer),
        bytes.length,
      ),
    )
    kept[meta.id] = meta.description.trim()
  }
  writeIndex({ authors: authorNames, styles, pieces }, kept, library, lyrics)
  return ready.map(({ meta }) => meta.id)
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--source')
  const onlyAt = args.indexOf('--only')
  const added = addClassical(
    at >= 0 ? args[at + 1]! : CLASSICAL_SOURCE,
    undefined,
    onlyAt >= 0 ? args[onlyAt + 1]!.split(',') : undefined,
  )
  console.log(`Classical pieces: ${added.join(', ') || 'none'}`)
}
