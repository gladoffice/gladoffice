// SPDX-License-Identifier: Apache-2.0
/**
 * Library pieces composed again (docs/spec/music-library.md, Pieces composed again): new
 * scores take the place of library pieces under the same ids.
 *
 *   bun scripts/recompose.ts <folder> --author "<name>" --replaces "<name>" [--write]
 *
 * The folder holds `<id>.gladmusic` and `<id>.report.json` of each piece. Checks each piece,
 * then runs `import --add`'s step on the library in memory. Without `--write` it writes
 * nothing. With it, the pieces that pass replace the old ones.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PRESETS, arrange, parseMusicFile, secondsAt, type MusicDoc } from '@gladoffice/music-core'
import { claudeNameProblem, toolNameProblem } from '../../../tools/author-names.mjs'
import { requireEditable } from '../../../tools/packs/snapshots.mjs'
import { pieceFile, type LibraryCatalog, type LibraryPiece } from '../src/catalog'
import {
  addPieces,
  gateReason,
  pieceEntry,
  type AddedPiece,
  type PieceMeta,
  type PieceReport,
} from './import-core'
import { nameTracksByInstrument } from './instrument-names'
import { overBudget, readIndex, withTags, writeIndex } from './library-files'
import { PACKAGE } from './names'
import { playabilityFailure, trackPitches } from './reorchestration'

export interface Library {
  catalog: LibraryCatalog
  descriptions: Record<string, string>
  doc: (id: string) => MusicDoc
}
export interface Song {
  id: string
  score: string
  report: string
}
export interface Authors {
  /** who composed the new scores */
  author: string
  /** whose pieces they may take the place of (their own too: a corrected score may come again) */
  replaces: string
}
interface Verdict {
  id: string
  problems: string[]
  notes: string[]
}

/** The import's meta of a piece: its catalogue entry as it is, so every field stays. */
function metaOf(entry: LibraryPiece, description: string): PieceMeta {
  return {
    id: entry.id,
    name: entry.name,
    description,
    style: entry.style,
    moods: entry.moods,
    uses: entry.uses,
    tags: entry.tags,
    loopable: entry.loop,
    collection: entry.collection,
  }
}

function trackProblems(doc: MusicDoc): string[] {
  const arranged = arrange(doc)
  return doc.tracks.flatMap((track) => {
    const preset = track.instrument.preset
    const failure = playabilityFailure(doc, track.id, preset, arranged)
    const [lo, hi] = PRESETS[preset].range
    const outside = trackPitches(doc, track.id, arranged).filter((p) => p < lo || p > hi)
    return [
      ...(failure ? [`${track.id}/${preset}: ${failure}`] : []),
      ...(outside.length
        ? [`${track.id}/${preset}: ${outside.length} pitches outside ${lo}..${hi}`]
        : []),
    ]
  })
}

/** Where the new score leaves the old one's timing: the film is cut to every bar start. */
function gridProblems(old: MusicDoc, now: MusicDoc): string[] {
  const grid = (doc: MusicDoc) => {
    const arranged = arrange(doc)
    return {
      end: secondsAt(arranged, arranged.totalBeats),
      bars: arranged.bars.map((bar) => ({
        meter: bar.timeSig.join('/'),
        beats: bar.beats,
        sectionStart: bar.bar === 1,
        at: secondsAt(arranged, bar.start),
      })),
    }
  }
  const [a, b] = [grid(old), grid(now)]
  if (a.bars.length !== b.bars.length) return [`${b.bars.length} bars, not ${a.bars.length}`]
  const at = a.bars.findIndex((bar, i) => {
    const other = b.bars[i]!
    return (
      bar.meter !== other.meter ||
      bar.beats !== other.beats ||
      bar.sectionStart !== other.sectionStart ||
      Math.abs(bar.at - other.at) > 0.001
    )
  })
  if (at >= 0)
    return [
      `bar ${at + 1} is ${JSON.stringify(b.bars[at])}, not ${JSON.stringify(a.bars[at])} (the film's cuts move)`,
    ]
  if (Math.abs(a.end - b.end) > 0.001) return [`ends at ${b.end} s, not ${a.end} s`]
  return []
}

/** The catalogue fields a new score may not change: all but these, and the length and main tempo by over 5 %. */
function entryProblems(old: LibraryPiece, now: LibraryPiece): string[] {
  const [a, b] = [withTags(old), withTags(now)] as unknown as Record<string, unknown>[]
  const problems = [...new Set([...Object.keys(a!), ...Object.keys(b!)])]
    .filter((key) => !['author', 'bytes', 'instruments', 'seconds', 'bpm'].includes(key))
    .filter((key) => JSON.stringify(a![key]) !== JSON.stringify(b![key]))
    .map((key) => `${key} ${JSON.stringify(b![key])}, not ${JSON.stringify(a![key])}`)
  for (const key of ['seconds', 'bpm'] as const)
    if (Math.abs(now[key] - old[key]) > old[key] * 0.05)
      problems.push(`${key} ${now[key]}, over 5 % from ${old[key]}`)
  return problems
}

export function checkSong(
  { id, score, report }: Song,
  library: Library,
  { author, replaces }: Authors,
): Verdict & { added?: AddedPiece } {
  const refuse = (...problems: string[]) => ({ id, problems, notes: [] })
  const entry = library.catalog.pieces.find((piece) => piece.id === id)
  if (!entry) return refuse('not a piece of the library')
  const current = library.catalog.authors[entry.author]!
  if (current !== replaces && current !== author) return refuse(`by ${current}, not ${replaces}`)
  const meta = metaOf(entry, library.descriptions[id] ?? '')
  let parsed: PieceReport
  try {
    parsed = JSON.parse(report)
  } catch (error) {
    return refuse(`report: ${error instanceof Error ? error.message : String(error)}`)
  }
  const gate = gateReason(parsed, meta, score)
  if ('reason' in gate) return refuse(gate.reason)
  const problems: string[] = []
  // no outside source, licence, transcription or lyrics
  const { title, authors, description, keywords: _, ...extra } = gate.doc.meta
  if (Object.keys(extra).length) problems.push(`meta holds ${Object.keys(extra).join(', ')}`)
  if (JSON.stringify(authors) !== JSON.stringify([{ name: author, role: 'composer' }]))
    problems.push(`authors ${JSON.stringify(authors)}, not only ${author}`)
  if (title !== entry.name) problems.push(`title "${title}", not "${entry.name}"`)
  if (description !== undefined && description.trim() !== meta.description.trim())
    problems.push(`description "${description}", not the library's`)
  const lyrics =
    gate.doc.lyrics ||
    gate.doc.sections.some((s) =>
      s.bars.some((b) => Object.values(b.notes).some((events) => events.some((e) => e.lyric))),
    )
  if (lyrics) problems.push('has lyrics')
  const { doc, renames } = nameTracksByInstrument({ ...gate.doc, meta: { title, authors } })
  problems.push(...trackProblems(doc))
  const now = pieceEntry(doc, meta, entry.author, entry.bytes)
  problems.push(...entryProblems(entry, now))
  const stated = /(\d+) (?:BPM|beats per minute)/.exec(meta.description)?.[1]
  if (stated && Number(stated) !== now.bpm)
    problems.push(`${now.bpm} BPM, the description says ${stated}`)
  if (entry.collection === 'video-score') {
    const old = library.doc(id)
    problems.push(...gridProblems(old, doc))
    if (JSON.stringify(doc.master) !== JSON.stringify(old.master))
      problems.push('the master block is not the old one')
  }
  const notes = renames.map((r) => `track ${r.track} "${r.from}" renamed "${r.to}" (${r.preset})`)
  if (problems.length) return { id, problems, notes }
  return { id, added: { meta, doc, author }, problems, notes }
}

/** Every song's verdict, and `--add`'s result with the songs that pass. */
export function checkSongs(
  songs: readonly Song[],
  library: Library,
  authors: Authors,
): { pieces: Verdict[]; result: ReturnType<typeof addPieces> } {
  const checked = songs.map((song) => checkSong(song, library, authors))
  const result = addPieces(
    library,
    library.doc,
    checked.flatMap(({ added }) => added ?? []),
    new Map(),
  )
  for (const { id, like, melody, chords, look } of result.dropped) {
    const piece = checked.find((entry) => entry.id === id)!
    const text = `near-duplicate of ${like}: melody ${melody.toFixed(2)}, chords ${chords.toFixed(2)}`
    if (look) piece.notes.push(`${text}, but no track is marked as the tune: look at both`)
    else piece.problems.push(text)
  }
  return { pieces: checked.map(({ id, problems, notes }) => ({ id, problems, notes })), result }
}

export function readLibrary(folder = join(PACKAGE, 'library')): Library {
  return {
    ...readIndex(folder),
    doc: (id) => parseMusicFile(readFileSync(join(folder, pieceFile(id)))),
  }
}

function main(): void {
  const args = process.argv.slice(2)
  const option = (name: string) => {
    const at = args.indexOf(name)
    return at >= 0 ? args.splice(at, 2)[1] : undefined
  }
  const [author, replaces] = [option('--author'), option('--replaces')]
  const write = args.includes('--write')
  const source = args.find((arg) => !arg.startsWith('--'))
  if (!source || !author || !replaces)
    throw new Error(
      'usage: bun scripts/recompose.ts <folder> --author "<name>" --replaces "<name>" [--write]',
    )
  const problem = claudeNameProblem(author) ?? toolNameProblem(author)
  if (problem) throw new Error(problem)
  const folder = join(PACKAGE, 'library')
  if (write) requireEditable(folder)
  const read = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : 'null')
  const songs = readdirSync(source)
    .filter((file) => file.endsWith('.gladmusic'))
    .sort()
    .map((file) => file.slice(0, -'.gladmusic'.length))
    .map((id) => ({
      id,
      score: read(join(source, `${id}.gladmusic`)),
      report: read(join(source, `${id}.report.json`)),
    }))
  const { pieces, result } = checkSongs(songs, readLibrary(folder), { author, replaces })
  for (const { id, problems, notes } of pieces) {
    if (problems.length) console.log(`FAIL ${id}: ${problems.join('; ')}`)
    for (const note of notes) console.log(`note ${id}: ${note}`)
  }
  const failed = pieces.filter(({ problems }) => problems.length).length
  console.log(`${result.files.length} of ${pieces.length} pieces ready, ${failed} refused`)
  if (failed) process.exitCode = 1
  if (!write) return console.log('Dry run: nothing written; --write imports them.')
  for (const { id, bytes } of result.files) writeFileSync(join(folder, pieceFile(id)), bytes)
  if (overBudget(writeIndex(result.catalog, result.descriptions, folder))) {
    console.log('A library file is over its budget.')
    process.exitCode = 1
  }
  const left = result.catalog.pieces.filter(
    (piece) => result.catalog.authors[piece.author] === replaces,
  )
  console.log(`Imported ${result.files.length}; ${left.length} pieces by ${replaces} are left.`)
}

if (import.meta.main) main()
