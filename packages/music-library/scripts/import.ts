// SPDX-License-Identifier: Apache-2.0
/**
 * The music library import (docs/spec/music-library.md, Import):
 *
 *   bun scripts/import.ts [--source <dir>]
 *
 * Reads the generator's output, keeps the pieces that pass the gate, drops near-duplicates,
 * renames duplicate names, and rewrites the generated files in `library/`: the normalised pieces, the
 * catalogue, the search data and the names files of the current translations. The same
 * input gives the same bytes. Prints what it took, dropped and renamed, counts per style
 * and instrument, and the sizes.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { MusicDoc } from '@gladoffice/music-core'
import type { LibraryPiece } from '../src/catalog'
import { pieceFile } from '../src/catalog'
import { LIBRARY_BUDGETS } from './budgets.mjs'
import {
  authorName,
  fingerprint,
  gateReason,
  libraryFile,
  nearDuplicates,
  pieceEntry,
  renameDuplicates,
  sortStyles,
  styleEntry,
  type PieceMeta,
  type PieceReport,
  type StyleDefinition,
} from './import-core'
import { addClassical } from './classical'
import { readIndex, writeIndex } from './library-files'
import { PACKAGE } from './names'

const DEFAULT_SOURCE = '../music-library'
const STYLE_FILES = ['styles.json', 'styles-2.json', 'styles-3.json']

const readJson = <T>(path: string): T | undefined =>
  existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : undefined

const kib = (bytes: number) => `${(bytes / 1024).toFixed(1)} KiB`

function main(): void {
  const args = process.argv.slice(2)
  const at = args.indexOf('--source')
  const source = at >= 0 ? args[at + 1]! : DEFAULT_SOURCE
  const out = join(source, 'out')

  const definitions = new Map<string, StyleDefinition>()
  for (const file of STYLE_FILES)
    for (const style of readJson<StyleDefinition[]>(join(source, file)) ?? [])
      definitions.set(style.id, style)

  // 1. the gate
  const failing: { id: string; reason: string }[] = []
  const notes: string[] = []
  const passed: { meta: PieceMeta; doc: MusicDoc; author: string }[] = []
  const seen = new Set<string>()
  for (const job of readdirSync(out).sort()) {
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

  // 3. near-duplicates within a style
  const dropped = nearDuplicates(
    passed.map(({ meta, doc }) => ({ id: meta.id, style: meta.style, print: fingerprint(doc) })),
  )
  const droppedIds = new Set(dropped.map((entry) => entry.id))
  const kept = passed.filter(({ meta }) => !droppedIds.has(meta.id))

  // 4. duplicate names
  const renames = renameDuplicates(kept.map(({ meta }) => ({ id: meta.id, name: meta.name })))
  const renamed = new Map(renames.map((entry) => [entry.id, entry.to]))

  // 5. the files
  const library = join(PACKAGE, 'library')
  // Preserve the score dedication beside the generated files.
  rmSync(join(library, 'pieces'), { recursive: true, force: true })
  mkdirSync(join(library, 'pieces'), { recursive: true })
  const authors = [...new Set(kept.map(({ author }) => author))].sort()
  const styles = sortStyles(
    [...new Set(kept.map(({ meta }) => meta.style))].map((id) => styleEntry(definitions.get(id)!)),
  )
  const styleOrder = new Map(styles.map((style, i) => [style.id, i]))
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
  pieces.sort(
    (a, b) =>
      styleOrder.get(a.style)! - styleOrder.get(b.style)! ||
      a.name.localeCompare(b.name, 'en') ||
      a.id.localeCompare(b.id),
  )

  writeIndex({ authors, styles, pieces }, descriptions, library)
  // the restored public-domain pieces (Classical pieces)
  const classical = addClassical()
  const index = readIndex(library)
  const sizes = writeIndex(index.catalog, index.descriptions, library)

  // the report
  console.log(`Source: ${source}`)
  console.log(
    `Imported ${pieces.length}; dropped ${failing.length} failing, ${dropped.length} near-duplicates; renamed ${renames.length}.`,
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
  for (const style of styles)
    console.log(`  ${style.id}: ${pieces.filter((piece) => piece.style === style.id).length}`)
  console.log('\nPer instrument (pieces using it):')
  for (const [instrument, n] of count(pieces.flatMap((piece) => piece.instruments)))
    console.log(`  ${instrument}: ${n}`)
  console.log('\nPer author:')
  for (const [author, n] of count(pieces.map((piece) => authors[piece.author]!)))
    console.log(`  ${author}: ${n}`)
  const catalogBrotli = sizes.catalog.brotli
  const searchBrotli = sizes.search.brotli
  const namesSizes = sizes.names.map((n) => `${n.lang} ${n.pieces} (${kib(n.brotli)})`)
  console.log(
    `\nSizes: pieces ${(pieceBytes / 1024 / 1024).toFixed(1)} MiB (${(pieceGzip / 1024 / 1024).toFixed(2)} MiB gzip, ${kib(pieceGzip / pieces.length)} each on average); catalog.json ${kib(sizes.catalog.raw)}, ${kib(catalogBrotli)} Brotli (budget ${kib(LIBRARY_BUDGETS.catalog)}); search.json ${kib(sizes.search.raw)}, ${kib(searchBrotli)} Brotli (budget ${kib(LIBRARY_BUDGETS.search)}); names ${namesSizes.join(', ') || 'none yet'}.`,
  )
  if (catalogBrotli > LIBRARY_BUDGETS.catalog || searchBrotli > LIBRARY_BUDGETS.search)
    process.exitCode = 1
}

main()
