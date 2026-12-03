// SPDX-License-Identifier: Apache-2.0
/**
 * The music library import (docs/spec/music-library.md, Import):
 *
 *   bun scripts/import.ts [--source <dir>] [--add <job>[,<job>…]]
 *
 * Reads the generator's output, keeps the pieces that pass the gate, drops near-duplicates,
 * renames duplicate names, and rewrites the generated files in `library/`: the normalised pieces, the
 * catalogue, the search data and the names files of the current translations. The same
 * input gives the same bytes. Prints what it took, dropped and renamed, counts per style
 * and instrument, and the sizes. With `--add`, only the named jobs' pieces join the library
 * as it stands (Adding jobs); every other piece stays as it is.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { parseMusicFile } from '@gladoffice/music-core'
import type { LibraryLyrics, LibraryPiece } from '../src/catalog'
import { pieceFile } from '../src/catalog'
import { LIBRARY_BUDGETS } from './budgets.mjs'
import {
  addPieces,
  authorName,
  fingerprint,
  gateReason,
  libraryFile,
  nearDuplicates,
  pieceEntry,
  renameDuplicates,
  shardKept,
  sortStyles,
  styleEntry,
  type AddedPiece,
  type PieceMeta,
  type PieceReport,
  type StyleDefinition,
} from './import-core'
import { addClassical } from './classical'
import { readIndex, writeIndex, type IndexSizes } from './library-files'
import { PACKAGE, SOURCES, loadLyricsDeliveries } from './names'

const DEFAULT_SOURCE = SOURCES
const STYLE_FILES = ['styles.json', 'styles-2.json', 'styles-3.json', 'styles-4.json']

const readJson = <T>(path: string): T | undefined =>
  existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : undefined

const kib = (bytes: number) => `${(bytes / 1024).toFixed(1)} KiB`

/** Step 1, the gate, over some jobs of the generator's output (2. the author). */
function readJobs(out: string, jobs: string[], definitions: Map<string, StyleDefinition>) {
  const failing: { id: string; reason: string }[] = []
  const notes: string[] = []
  const passed: AddedPiece[] = []
  const seen = new Set<string>()
  for (const job of jobs) {
    const folder = join(out, job)
    const model = existsSync(join(folder, 'MODEL'))
      ? readFileSync(join(folder, 'MODEL'), 'utf8').trim()
      : ''
    for (const file of readdirSync(folder).sort()) {
      if (!file.endsWith('.meta.json')) continue
      const id = file.slice(0, -'.meta.json'.length)
      const meta = readJson<PieceMeta>(join(folder, file))
      const report = readJson<PieceReport>(join(folder, `${id}.report.json`))
      const scorePath = join(folder, `${id}.gladmusic`)
      const text = existsSync(scorePath) ? readFileSync(scorePath, 'utf8') : undefined
      let result = gateReason(report, meta, text)
      if ('doc' in result && !model) result = { reason: `no MODEL in ${job}` }
      // a few metas name only the group ("game"): the id names the style (game-cozy-01)
      if ('doc' in result && !definitions.has(meta!.style)) {
        const style = id.replace(/-\d+$/, '')
        if (definitions.has(style)) {
          notes.push(`${job}/${id}: style "${meta!.style}" read as "${style}" from the id`)
          meta!.style = style
        } else result = { reason: `unknown style ${meta!.style}` }
      }
      if ('doc' in result && seen.has(meta!.id)) result = { reason: `duplicate id ${meta!.id}` }
      if ('reason' in result) {
        failing.push({ id: `${job}/${id}`, reason: result.reason })
        continue
      }
      seen.add(meta!.id)
      passed.push({
        meta: { ...meta!, id: meta!.id ?? id },
        doc: result.doc,
        author: authorName(model),
      })
    }
  }
  return { failing, notes, passed }
}

function readDefinitions(source: string): Map<string, StyleDefinition> {
  const definitions = new Map<string, StyleDefinition>()
  for (const file of STYLE_FILES)
    for (const style of readJson<StyleDefinition[]>(join(source, file)) ?? [])
      definitions.set(style.id, style)
  return definitions
}

/** `--add`: the named jobs' pieces join the library as it stands (Adding jobs). */
function add(source: string, jobs: string[], lyrics: ReadonlyMap<string, LibraryLyrics>): void {
  const library = join(PACKAGE, 'library')
  for (const job of jobs)
    if (!existsSync(join(source, 'out', job))) throw new Error(`No job ${job} in ${source}/out`)
  const definitions = readDefinitions(source)
  const { failing, notes, passed } = readJobs(join(source, 'out'), jobs, definitions)
  const result = addPieces(
    readIndex(library),
    (id) => parseMusicFile(readFileSync(join(library, pieceFile(id)))),
    passed,
    definitions,
  )
  for (const { id, bytes } of result.files) writeFileSync(join(library, pieceFile(id)), bytes)
  const sizes = writeIndex(result.catalog, result.descriptions, library, lyrics)
  console.log(`Source: ${source}; jobs ${jobs.join(', ')}`)
  console.log(
    `Added ${result.files.length}: ${result.files.map((f) => f.id).join(', ') || 'none'}; dropped ${failing.length} failing, ${result.dropped.length} near-duplicates.`,
  )
  for (const note of notes) console.log(`  note ${note}`)
  for (const entry of failing) console.log(`  failing ${entry.id}: ${entry.reason}`)
  for (const entry of result.dropped)
    console.log(
      `  near-duplicate ${entry.id} of ${entry.like}: melody ${entry.melody.toFixed(2)}, chords ${entry.chords.toFixed(2)}`,
    )
  console.log(
    `Library: ${result.catalog.pieces.length} pieces, ${result.catalog.styles.length} styles; catalog.json ${kib(sizes.catalog.brotli)} Brotli, search.json ${kib(sizes.search.brotli)} Brotli.`,
  )
  reportShards(sizes)
  if (failing.length || overBudget(sizes)) process.exitCode = 1
}

function reportShards(sizes: IndexSizes): void {
  for (const shard of sizes.shards)
    console.log(
      `Shard ${shard.path}: ${shard.pieces} pieces; catalog.json ${kib(shard.catalog.brotli)} Brotli, search.json ${kib(shard.search.brotli)} Brotli.`,
    )
}

/** Whether a catalogue, search data or names file, a shard's too, is over its budget. */
function overBudget(sizes: IndexSizes): boolean {
  return [sizes, ...sizes.shards].some(
    (folder) =>
      folder.catalog.brotli > LIBRARY_BUDGETS.catalog ||
      folder.search.brotli > LIBRARY_BUDGETS.search ||
      folder.names.some((names) => names.brotli > LIBRARY_BUDGETS.names),
  )
}

function main(): void {
  // the lyrics deliveries, checked before anything is removed or written, and written with
  // as checked (Lyrics)
  const lyrics = loadLyricsDeliveries()
  const args = process.argv.slice(2)
  const at = args.indexOf('--source')
  const source = at >= 0 ? args[at + 1]! : DEFAULT_SOURCE
  const out = join(source, 'out')
  const adding = args.indexOf('--add')
  if (adding >= 0) return add(source, args[adding + 1]!.split(','), lyrics)

  const definitions = readDefinitions(source)
  // 1. the gate
  const { failing, notes, passed } = readJobs(out, readdirSync(out).sort(), definitions)

  // 3. near-duplicates within a style
  const dropped = nearDuplicates(
    passed.map(({ meta, doc }) => ({ id: meta.id, style: meta.style, print: fingerprint(doc) })),
  )
  const droppedIds = new Set(dropped.map((entry) => entry.id))
  const kept = passed.filter(({ meta }) => !droppedIds.has(meta.id))

  // the shard's pieces the source does not have stay (Video scores)
  const library = join(PACKAGE, 'library')
  const shard = existsSync(join(library, 'catalog.json'))
    ? shardKept(readIndex(library), new Set(kept.map(({ meta }) => meta.id))).map((entry) => ({
        ...entry,
        bytes: readFileSync(join(library, pieceFile(entry.piece.id))),
      }))
    : []

  // 4. duplicate names
  const renames = renameDuplicates(
    kept.map(({ meta }) => ({ id: meta.id, name: meta.name })),
    shard.map(({ piece }) => piece.name),
  )
  const renamed = new Map(renames.map((entry) => [entry.id, entry.to]))

  // 5. the files
  // Preserve the score dedication beside the generated files.
  rmSync(join(library, 'pieces'), { recursive: true, force: true })
  mkdirSync(join(library, 'pieces'), { recursive: true })
  const authors = [
    ...new Set([...kept.map(({ author }) => author), ...shard.map(({ author }) => author)]),
  ].sort()
  const styles = sortStyles(
    [
      ...new Set([...kept.map(({ meta }) => meta.style), ...shard.map(({ piece }) => piece.style)]),
    ].map((id) => styleEntry(definitions.get(id)!)),
  )
  const pieces: LibraryPiece[] = []
  const descriptions: Record<string, string> = {}
  let pieceBytes = 0
  let pieceGzip = 0
  for (const { meta, doc, author } of kept) {
    const name = renamed.get(meta.id) ?? meta.name.trim()
    const bytes = libraryFile(doc, name, author)
    writeFileSync(join(library, pieceFile(meta.id)), bytes)
    pieceBytes += bytes.length
    pieceGzip += gzipSync(bytes, { level: 9 }).length
    const entry = pieceEntry(
      { ...doc, meta: { ...doc.meta, title: name } },
      meta,
      authors.indexOf(author),
      bytes.length,
    )
    pieces.push(entry)
    descriptions[meta.id] = meta.description.trim()
  }
  const imported = pieces.length
  for (const { piece, author, description, bytes } of shard) {
    writeFileSync(join(library, pieceFile(piece.id)), bytes)
    pieces.push({ ...piece, author: authors.indexOf(author) })
    descriptions[piece.id] = description
  }
  writeIndex({ authors, styles, pieces }, descriptions, library, lyrics)
  // the restored public-domain pieces (Classical pieces)
  const classical = addClassical(undefined, library, undefined, PACKAGE, lyrics)
  const index = readIndex(library)
  const sizes = writeIndex(index.catalog, index.descriptions, library, lyrics)

  // the report
  console.log(`Source: ${source}`)
  console.log(
    `Imported ${imported}; kept ${shard.length} shard pieces; dropped ${failing.length} failing, ${dropped.length} near-duplicates; renamed ${renames.length}.`,
  )
  console.log(`Classical: ${classical.join(', ') || 'none'}`)
  for (const note of notes) console.log(`  note ${note}`)
  for (const entry of failing) console.log(`  failing ${entry.id}: ${entry.reason}`)
  for (const entry of dropped)
    console.log(
      `  near-duplicate ${entry.id} of ${entry.like}: melody ${entry.melody.toFixed(2)}, chords ${entry.chords.toFixed(2)}`,
    )
  for (const entry of renames) console.log(`  renamed ${entry.id}: "${entry.from}" → "${entry.to}"`)
  const count = (values: string[]) => {
    const counts = new Map<string, number>()
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }
  console.log('\nPer style:')
  for (const style of index.catalog.styles)
    console.log(
      `  ${style.id}: ${index.catalog.pieces.filter((piece) => piece.style === style.id).length}`,
    )
  console.log('\nPer instrument (pieces using it):')
  for (const [instrument, n] of count(pieces.flatMap((piece) => piece.instruments)))
    console.log(`  ${instrument}: ${n}`)
  console.log('\nPer author:')
  for (const [author, n] of count(
    index.catalog.pieces.map((piece) => index.catalog.authors[piece.author]!),
  ))
    console.log(`  ${author}: ${n}`)
  const catalogBrotli = sizes.catalog.brotli
  const searchBrotli = sizes.search.brotli
  const namesSizes = sizes.names.map((n) => `${n.lang} ${n.pieces} (${kib(n.brotli)})`)
  console.log(
    `\nSizes: pieces ${(pieceBytes / 1024 / 1024).toFixed(1)} MiB (${(pieceGzip / 1024 / 1024).toFixed(2)} MiB gzip, ${kib(pieceGzip / imported)} each on average); catalog.json ${kib(sizes.catalog.raw)}, ${kib(catalogBrotli)} Brotli (budget ${kib(LIBRARY_BUDGETS.catalog)}); search.json ${kib(sizes.search.raw)}, ${kib(searchBrotli)} Brotli (budget ${kib(LIBRARY_BUDGETS.search)}); names ${namesSizes.join(', ') || 'none yet'}.`,
  )
  reportShards(sizes)
  if (overBudget(sizes)) process.exitCode = 1
}

main()
