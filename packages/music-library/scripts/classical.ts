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
import {
  checkScore,
  composersText,
  freeLicenseOf,
  parseKey,
  withComposers,
  type MusicDoc,
  type Transcription,
} from '@gladoffice/music-core'
import { requireEditable } from '../../../tools/packs/snapshots.mjs'
import type { LibraryPiece, LibraryStyle } from '../src/catalog'
import { CLASSICAL_PERIODS, classicalStyleId, pieceFile } from '../src/catalog'
import {
  libraryFile,
  pieceEntry,
  readOutsideScore,
  sortStyles,
  versionLyrics,
  type PieceMeta,
} from './import-core'
import { composerNames } from '../src/composers'
import { readRegistry } from './composers'
import { readIndex, writeIndex } from './library-files'
import { PACKAGE, SOURCES } from './names'
import { partNames } from './part-names'
import { labelled } from './tags'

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
  /** a sung source's verses as lyric versions, by language (Classical pieces; Import) */
  lyrics?: string[]
  /** how the notes were verified (Classical pieces, Verification) */
  verification: Verification
  /** the public-domain print an AI read the notes from (AI-transcribed pieces) */
  aiTranscribedFrom?: string
}

export const AI_TRANSCRIBED =
  'AI transcription — two independent readings agree; public-domain print'

/**
 * The print of an AI-transcribed piece, or none; throws unless the meta and its repair record
 * name the same print and the record's tier is 1 or 2 (AI-transcribed pieces, Alpha rule).
 */
export function aiPrint(meta: ClassicalMeta, record: unknown): string | undefined {
  const ai = (record as { aiTranscription?: { print?: string; tier?: number } }).aiTranscription
  if (!meta.aiTranscribedFrom && !ai) return undefined
  const print = meta.aiTranscribedFrom?.trim()
  if (!print || ai?.print !== print)
    throw new Error(`${meta.id}: the meta and the repair record must name the same AI-read print`)
  if (ai.tier !== 1 && ai.tier !== 2)
    throw new Error(`${meta.id}: an AI-transcribed piece is imported only in tier 1 or 2`)
  if (meta.verification !== 'cross-checked' && meta.verification !== 'single-source')
    throw new Error(`${meta.id}: an AI-transcribed piece is cross-checked or single-source`)
  return print
}

export const VERIFICATIONS = ['cross-checked', 'curated', 'settled', 'single-source'] as const
export type Verification = (typeof VERIFICATIONS)[number]

/** Throws when the meta does not say how its notes were verified. */
export function checkVerification(meta: ClassicalMeta): void {
  if (!(VERIFICATIONS as readonly string[]).includes(meta.verification))
    throw new Error(`${meta.id}: verification must be one of ${VERIFICATIONS.join(', ')}`)
}

/** Only the two ready-encoding batches the owner ordered into the library before listening. */
export interface ReadyEncodingReview {
  ownerDecision: '2026-10-26'
  batch: 'top200' | 'top500'
  status: 'pending'
  scoreIssues: ReturnType<typeof checkScore>
  deviations: Transcription['deviations']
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
  const { meta } = doc
  if (!composersText(meta).trim()) problems.push('no composer')
  if (!meta.source) return [...problems, 'no meta.source']
  if (!freeLicenseOf(meta)) problems.push(`licence ${meta.license ?? meta.licenseText ?? 'none'}`)
  for (const other of meta.transcription?.others ?? [])
    if (other.license !== 'CC0' && other.license !== 'public-domain')
      problems.push(`licence ${other.license}`)
  const deviations = meta.transcription?.deviations ?? []
  const recordedDeviations =
    pending && JSON.stringify(deviations) === JSON.stringify(review.deviations)
  deviations.forEach((deviation, i) => {
    if (!deviation.explained?.trim() && !recordedDeviations)
      problems.push(`deviation ${i} unexplained: ${deviation.part ?? ''} ${deviation.what}`)
  })
  return problems
}

/** The classical metas in `classical/`, in id order. */
export function classicalMetas(root = PACKAGE): ClassicalMeta[] {
  const folder = join(root, 'classical')
  if (!existsSync(folder)) return []
  return (
    readdirSync(folder)
      // scores.json is the MusicXML pack's index (MusicXML pack), not a piece
      .filter(
        (file) =>
          file.endsWith('.json') && !file.endsWith('.repairs.json') && file !== 'scores.json',
      )
      .sort()
      .map((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')) as ClassicalMeta)
  )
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

/** Piece id → the languages the library gives words whose source names none: one, or each verse's. */
export function lyricLanguages(library = join(PACKAGE, 'library')): Map<string, string[]> {
  const folder = join(library, 'pieces')
  const languages = new Map<string, string[]>()
  for (const file of existsSync(folder) ? readdirSync(folder) : []) {
    const { lyrics } = JSON.parse(readFileSync(join(folder, file), 'utf8')) as MusicDoc
    const langs = Object.values(lyrics?.versions ?? {}).map((version) => version.lang)
    if (langs.length) languages.set(file.replace('.gladmusic', ''), langs)
  }
  return languages
}

/**
 * Adds every classical piece to `library`, or only the ids in `only` (every other piece,
 * classical or not, keeps its file and entry); throws, writing nothing, when one fails the gate.
 * `languages` is given by a caller that has emptied the pieces' folder.
 */
export function addClassical(
  source = CLASSICAL_SOURCE,
  library = join(PACKAGE, 'library'),
  only?: readonly string[],
  languages = lyricLanguages(library),
): string[] {
  requireEditable(library)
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
    checkVerification(meta)
    if (taken.has(meta.name.trim().toLowerCase()))
      throw new Error(`${meta.id}: the name "${meta.name}" is taken`)
    const recordFile = join(PACKAGE, 'classical', `${meta.id}.repairs.json`)
    if (!existsSync(recordFile)) throw new Error(`${meta.id}: no repair record`)
    const record = JSON.parse(readFileSync(recordFile, 'utf8'))
    const original = readOutsideScore(readFileSync(join(source, meta.from)), meta.lyrics)
    const words = original.lyrics?.versions.und
    const langs = languages.get(meta.id)
    if (words?.lang === 'und' && langs) {
      if (langs.length === 1) words.lang = langs[0]!
      else versionLyrics(original, langs)
    }
    const print = aiPrint(meta, record)
    const doc = renameTracks(
      {
        ...original,
        meta: {
          ...original.meta,
          ...(print ? { description: `${AI_TRANSCRIBED}: ${print}.` } : {}),
          ...(meta.composer ? { authors: withComposers(original.meta, meta.composer) } : {}),
          ...(meta.work
            ? {
                transcription: {
                  ...original.meta.transcription!,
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
    const composer = composersText(doc.meta).trim()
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
    const entry = {
      ...pieceEntry(
        { ...doc, meta: { ...doc.meta, title: name } },
        { ...meta, style: classicalStyleId(meta.style) },
        authorNames.indexOf(composer),
        bytes.length,
      ),
      ...(meta.aiTranscribedFrom ? { aiTranscribedFrom: meta.aiTranscribedFrom.trim() } : {}),
    }
    // what labelling wrote into the index is in no meta file (Tags)
    const before = catalog.pieces.find((piece) => piece.id === meta.id)
    pieces.push(
      before
        ? labelled(entry, {
            id: meta.id,
            tags: before.tags ?? entry.tags ?? [],
            addUses: before.uses,
          })
        : entry,
    )
    kept[meta.id] = meta.description.trim()
  }
  writeIndex({ authors: authorNames, styles, pieces }, kept, library)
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
