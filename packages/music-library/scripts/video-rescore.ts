// SPDX-License-Identifier: Apache-2.0
/**
 * Dot's MUS4 deliveries (docs/spec/music-library.md, Video scores composed again): the video
 * scores of GPT 6.2 Astra xhigh composed again by GPT 6.3 Astra max, one zip per batch.
 *
 *   bun scripts/video-rescore.ts <delivery zip | its .zip.part-01> [--hold <id,…>] [--write]
 *
 * Checks the zip and each piece, then runs `import --add`'s step on the library in memory.
 * Without `--write` it writes nothing. With it, the pieces that pass replace the old ones and
 * leave the playability allowlist of the tests.
 */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { PRESETS, arrange, parseMusicFile, secondsAt, type MusicDoc } from '@gladoffice/music-core'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import { pieceFile, type LibraryCatalog, type LibraryPiece } from '../src/catalog'
import {
  addPieces,
  authorName,
  gateReason,
  type AddedPiece,
  type PieceMeta,
  type PieceReport,
} from './import-core'
import { nameTracksByInstrument } from './instrument-names'
import { overBudget, readIndex, withTags, writeIndex } from './library-files'
import { PACKAGE } from './names'
import { playabilityFailure, trackPitches } from './reorchestration'

export const AUTHOR = 'GPT 6.3 Astra max'
const MODEL = 'gpt-6.3-astra max'
const REPLACED = 'GPT 6.2 Astra xhigh'
/** composed again by Gemini 4 Neon xhigh (owner request, 2026-12-16): never replaced by MUS4 */
export const NEON = new Set(
  ['020', '030', '039', '064', '102', '115', '153', '168'].map((n) => `video-score-${n}`),
)
const NAME = /^gladoffice-dot-MUS4-lane[1-6]-b\d{3}(?:-r\d+)?-delivery-\d{8}$/
const ALLOWLIST = join(PACKAGE, 'tests', 'unplayable-video-scores.json')

export interface Library {
  catalog: LibraryCatalog
  descriptions: Record<string, string>
  doc: (id: string) => MusicDoc
}
interface Verdict {
  id: string
  problems: string[]
  notes: string[]
}
interface Checked {
  problems: string[]
  pieces: Verdict[]
  result?: ReturnType<typeof addPieces>
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
// TextDecoder drops a leading byte-order mark, as the import's own reader does
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

function batchProblems(name: string, files: Record<string, Uint8Array>) {
  const problems: string[] = []
  if (!NAME.test(name))
    problems.push(`${name} is not gladoffice-dot-MUS4-lane<N>-b<NNN>[-r<k>]-delivery-<date>`)
  const names = Object.keys(files).filter((file) => !file.endsWith('/'))
  const ids = [...new Set(names.filter((f) => f !== 'SHA256SUMS').map((f) => f.split('/')[0]!))]
  // Dot's batches carry no WAV (MUS4 prompt, section 8) and nothing of the package
  const expected = ids.flatMap((id) =>
    [`${id}.gladmusic`, `${id}.report.json`, 'REPORT.md'].map((file) => `${id}/${file}`),
  )
  const extra = names.filter((file) => file !== 'SHA256SUMS' && !expected.includes(file))
  const missing = expected.filter((file) => !names.includes(file))
  if (extra.length) problems.push(`files that do not belong in a delivery: ${extra.join(', ')}`)
  if (missing.length) problems.push(`missing: ${missing.join(', ')}`)
  const sums = files.SHA256SUMS
  if (!sums) problems.push('no SHA256SUMS')
  else {
    const listed = new Map(
      text(sums)
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line) => {
          const [hash = '', path = ''] = line.trim().split(/\s+\*?(?:\.\/)?/)
          return [path, hash.toLowerCase()] as const
        }),
    )
    const named = names.filter((file) => file !== 'SHA256SUMS')
    if ([...listed.keys()].sort().join('\n') !== named.sort().join('\n'))
      problems.push('SHA256SUMS does not list exactly the files of the zip')
    for (const file of named)
      if (listed.has(file) && listed.get(file) !== sha256(files[file]!))
        problems.push(`${file}: its SHA-256 is not the one SHA256SUMS lists`)
  }
  return { ids: ids.sort(), problems }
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
    instruments: entry.instruments,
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

function checkPiece(
  id: string,
  files: Record<string, Uint8Array>,
  library: Library,
): { added?: AddedPiece; problems: string[]; notes: string[] } {
  const refuse = (...problems: string[]) => ({ problems, notes: [] })
  const entry = library.catalog.pieces.find((piece) => piece.id === id)
  if (entry?.collection !== 'video-score') return refuse('not a video score of the library')
  if (NEON.has(id)) return refuse('composed by Gemini 4 Neon xhigh: never replaced by MUS4')
  const current = library.catalog.authors[entry.author]
  // a piece already replaced may come again (a -r2 batch)
  if (current !== REPLACED && current !== AUTHOR) return refuse(`by ${current}, not ${REPLACED}`)
  const score = text(files[`${id}/${id}.gladmusic`]!)
  let raw: { meta?: Record<string, unknown> }
  let report: PieceReport
  try {
    raw = JSON.parse(score)
    report = JSON.parse(text(files[`${id}/${id}.report.json`]!))
  } catch (error) {
    return refuse(`does not parse: ${error instanceof Error ? error.message : String(error)}`)
  }
  const problems: string[] = []
  // only the title and the author: no outside source, licence, transcription or lyrics
  const extra = Object.keys(raw.meta ?? {}).filter((key) => key !== 'title' && key !== 'authors')
  if (extra.length) problems.push(`meta holds ${extra.join(', ')}: only title and authors`)
  const authors = raw.meta?.authors as Record<string, unknown>[] | undefined
  const [author] = authors ?? []
  if (
    authors?.length !== 1 ||
    author?.name !== AUTHOR ||
    author.role !== 'composer' ||
    Object.keys(author).length !== 2
  )
    problems.push(`authors ${JSON.stringify(authors)}, not only ${AUTHOR}`)
  if (raw.meta?.title !== entry.name)
    problems.push(`title "${raw.meta?.title}", not "${entry.name}"`)
  const meta = metaOf(entry, library.descriptions[id] ?? '')
  const gate = gateReason(report, meta, score)
  if ('reason' in gate) return refuse(...problems, gate.reason)
  const lyrics =
    gate.doc.lyrics ||
    gate.doc.sections.some((s) =>
      s.bars.some((b) => Object.values(b.notes).some((events) => events.some((e) => e.lyric))),
    )
  if (lyrics) problems.push('has lyrics')
  const { doc, renames } = nameTracksByInstrument(gate.doc)
  problems.push(...trackProblems(doc))
  const old = library.doc(id)
  problems.push(...gridProblems(old, doc))
  if (JSON.stringify(doc.master) !== JSON.stringify(old.master))
    problems.push('the master block is not the old one')
  const notes = renames.map((r) => `track ${r.track} "${r.from}" renamed "${r.to}" (${r.preset})`)
  if (problems.length) return { problems, notes }
  return { added: { meta, doc, author: authorName(MODEL) }, problems, notes }
}

/** an entry with its author's name, not its index (a new author moves the later indices), and no byte size */
const named = (catalog: Pick<LibraryCatalog, 'authors'>, piece: LibraryPiece) => {
  const entry: Record<string, unknown> = {
    ...withTags(piece),
    author: catalog.authors[piece.author],
  }
  delete entry.bytes
  return entry
}
const differingKeys = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]),
  )

/**
 * A piece the near-duplicate step drops, or whose catalogue entry would change, is refused and
 * `addPieces` runs again without it, so the result holds only pieces that pass together.
 * `hold`: pieces left out on the owner's word (redone elsewhere), not refused.
 */
export function checkDelivery(
  name: string,
  files: Record<string, Uint8Array>,
  library: Library,
  hold: ReadonlySet<string> = new Set(),
): Checked {
  const batch = batchProblems(name, files)
  if (batch.problems.length) return { problems: batch.problems, pieces: [] }
  const pieces = batch.ids.map((id) =>
    hold.has(id)
      ? { id, problems: [], notes: ['held back'], added: undefined }
      : { id, ...checkPiece(id, files, library) },
  )
  const index = { catalog: library.catalog, descriptions: library.descriptions }
  const before = new Map(library.catalog.pieces.map((p) => [p.id, named(library.catalog, p)]))
  for (;;) {
    const taking = pieces.filter((piece) => piece.added && !piece.problems.length)
    if (!taking.length) break
    const result = addPieces(
      index,
      library.doc,
      taking.map((piece) => piece.added!),
      new Map(),
    )
    let refused = false
    for (const piece of taking) {
      const dropped = result.dropped.find((entry) => entry.id === piece.id)
      if (dropped)
        piece.problems.push(
          `near-duplicate of ${dropped.like}: melody ${dropped.melody.toFixed(2)}, chords ${dropped.chords.toFixed(2)}`,
        )
      const entry = result.catalog.pieces.find((p) => p.id === piece.id)
      if (entry) {
        const changed = differingKeys(named(result.catalog, entry), {
          ...before.get(piece.id)!,
          author: AUTHOR,
        })
        if (changed.length)
          piece.problems.push(`its catalogue entry changes: ${changed.join(', ')}`)
        if (result.descriptions[piece.id] !== library.descriptions[piece.id])
          piece.problems.push('its description changes')
      }
      refused ||= piece.problems.length > 0
    }
    if (refused) continue
    const ids = new Set(taking.map((piece) => piece.id))
    const others = result.catalog.pieces.filter(
      (p) =>
        !ids.has(p.id) &&
        JSON.stringify(named(result.catalog, p)) !== JSON.stringify(before.get(p.id)),
    )
    const problems = others.length
      ? [`other catalogue entries change: ${others.map((p) => p.id).join(', ')}`]
      : []
    return { problems, pieces: verdicts(pieces), ...(problems.length ? {} : { result }) }
  }
  return { problems: [], pieces: verdicts(pieces) }
}

const verdicts = (pieces: (Verdict & { added?: AddedPiece })[]): Verdict[] =>
  pieces.map(({ id, problems, notes }) => ({ id, problems, notes }))

export function shrinkAllowlist(
  list: Record<string, Record<string, string>>,
  replaced: Iterable<string>,
): Record<string, Record<string, string>> {
  const gone = new Set(replaced)
  return Object.fromEntries(Object.entries(list).filter(([id]) => !gone.has(id)))
}

/** The zip's bytes; a delivery over 200 MiB comes as `<name>.zip.part-01`, `-02`, … */
function readZip(path: string): { name: string; bytes: Uint8Array } {
  const part = basename(path).match(/^(.*)\.zip\.part-\d+$/)
  if (!part) return { name: basename(path, '.zip'), bytes: readFileSync(path) }
  const parts = readdirSync(dirname(path))
    .filter((file) => file.startsWith(`${part[1]}.zip.part-`))
    .sort()
  return {
    name: part[1]!,
    bytes: Buffer.concat(parts.map((file) => readFileSync(join(dirname(path), file)))),
  }
}

function main(): void {
  const args = process.argv.slice(2)
  const write = args.includes('--write')
  const holding = args.indexOf('--hold')
  const hold = new Set(holding >= 0 ? args[holding + 1]!.split(',') : [])
  const path = args.find((arg, i) => !arg.startsWith('--') && (holding < 0 || i !== holding + 1))
  if (!path)
    throw new Error('usage: bun scripts/video-rescore.ts <delivery zip> [--hold <id,…>] [--write]')
  const zip = readZip(path)
  const folder = join(PACKAGE, 'library')
  const library: Library = {
    ...readIndex(folder),
    doc: (id) => parseMusicFile(readFileSync(join(folder, pieceFile(id)))),
  }
  const checked = checkDelivery(zip.name, unzipCapped(zip.bytes), library, hold)
  for (const problem of checked.problems) console.log(`FAIL ${zip.name}: ${problem}`)
  for (const piece of checked.pieces) {
    const status = piece.problems.length ? 'FAIL' : hold.has(piece.id) ? 'HELD' : 'OK  '
    console.log(
      `${status} ${piece.id}${piece.problems.length ? `: ${piece.problems.join('; ')}` : ''}`,
    )
    for (const note of piece.notes) console.log(`     note ${note}`)
  }
  const ready = checked.result?.files.map((file) => file.id) ?? []
  const failed = checked.problems.length + checked.pieces.filter((p) => p.problems.length).length
  console.log(`${zip.name}: ${ready.length} of ${checked.pieces.length} pieces ready to import`)
  if (!write || !checked.result) {
    console.log(write ? 'Nothing written.' : 'Dry run: nothing written; --write imports them.')
  } else {
    for (const { id, bytes } of checked.result.files)
      writeFileSync(join(folder, pieceFile(id)), bytes)
    const sizes = writeIndex(checked.result.catalog, checked.result.descriptions, folder)
    const list = shrinkAllowlist(JSON.parse(readFileSync(ALLOWLIST, 'utf8')), ready)
    writeFileSync(ALLOWLIST, `${JSON.stringify(list, null, 2)}\n`)
    console.log(`Imported ${ready.join(', ')}; ${Object.keys(list).length} left on the allowlist.`)
    if (overBudget(sizes)) {
      console.log('A library file is over its budget.')
      process.exitCode = 1
    }
  }
  if (failed) process.exitCode = 1
}

if (import.meta.main) main()
