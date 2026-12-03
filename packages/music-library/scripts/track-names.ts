// SPDX-License-Identifier: Apache-2.0
/**
 * bun scripts/track-names.ts [--write]
 * Renames the library's tracks whose name mentions an instrument their preset is not
 * (docs/spec/music-library.md, Track names after re-orchestration). Without --write it
 * prints the renames only; with --write it changes the names in the piece files (nothing
 * else in them), the catalogue's byte sizes and writes TRACK-NAMES.md.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseMusicFile, type MusicDoc } from '@gladoffice/music-core'
import { nameTracksByInstrument, type Rename } from './instrument-names'
import { readIndex, writeIndex } from './library-files'
import { PACKAGE, loadLyricsDeliveries } from './names'

/** The file's text with only the renamed tracks' names replaced. */
export function renameInFile(text: string, renames: Rename[]): string {
  let out = text
  for (const rename of renames) {
    const at = new RegExp(
      `("id": ${escape(JSON.stringify(rename.track))},\\s*"name": )${escape(JSON.stringify(rename.from))}`,
    )
    if (!at.test(out)) throw new Error(`track ${rename.track} "${rename.from}" not found`)
    out = out.replace(at, (_, head: string) => head + JSON.stringify(rename.to))
  }
  return out
}
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The record of a pass: every rename with its piece, old and new name and why. */
function renamesReport(pieces: { id: string; renames: Rename[] }[]): string {
  const cell = (text: string) => text.replace(/\|/g, '\\|')
  const rows = pieces.flatMap(({ id, renames }) =>
    renames.map(
      (r) =>
        `| ${id} | ${r.track} | ${cell(r.from)} | ${cell(r.to)} | ${r.preset} | ${cell(r.words.join(', '))} |`,
    ),
  )
  return [
    '<!-- SPDX-License-Identifier: Apache-2.0 -->',
    '',
    '# Music library track names after re-orchestration',
    '',
    'Renamed 2026-11-02 (owner decision of the same day) with `bun scripts/track-names.ts --write`;',
    'rules in docs/spec/music-library.md → Track names after re-orchestration. A track whose name',
    'mentions an instrument or sound its preset is not gets a short name the editor translates.',
    'Only names changed: notes, instruments and mix are as they were. A name marked as an',
    'approximation ("sitar-like") and a regional instrument the registry lacks played by its',
    'stand-in (a bodhrán on a cajón, a bouzouki on a mandolin) fit and keep their names, and so',
    'do named parts ("Kushaura —", "Kendang pulse / kick"), rhythm patterns ("Son clave"), claps',
    '("Palm clap", "Handclap snare") and another track named as context ("Fiddle beside the whistle").',
    '',
    `${rows.length} tracks renamed in ${pieces.length} pieces.`,
    '',
    '| Piece | Track | Old name | New name | Preset | Words the preset does not play |',
    '| ----- | ----- | -------- | -------- | ------ | ------------------------------ |',
    ...rows,
    '',
  ].join('\n')
}

/** The pieces the generator wrote: every piece but the classical imports. */
export function generatedPieces(library = join(PACKAGE, 'library')) {
  return readdirSync(join(library, 'pieces'))
    .filter((file) => file.endsWith('.gladmusic') && !file.startsWith('classical-'))
    .map((file) => file.slice(0, -'.gladmusic'.length))
    .sort()
}

if (import.meta.main) {
  const library = join(PACKAGE, 'library')
  const write = process.argv.includes('--write')
  // the lyrics deliveries are checked before any score is written (Lyrics)
  const lyrics = write ? loadLyricsDeliveries() : undefined
  const index = readIndex(library)
  const changed: { id: string; renames: Rename[]; doc: MusicDoc }[] = []
  for (const id of generatedPieces(library)) {
    const file = join(library, 'pieces', `${id}.gladmusic`)
    const text = readFileSync(file, 'utf8')
    const { doc, renames } = nameTracksByInstrument(parseMusicFile(text))
    if (!renames.length) continue
    changed.push({ id, renames, doc })
    for (const r of renames) console.log(`${id}/${r.track}: ${r.from} → ${r.to} (${r.preset})`)
    if (!write) continue
    const renamed = renameInFile(text, renames)
    if (JSON.stringify(parseMusicFile(renamed)) !== JSON.stringify(doc))
      throw new Error(`${id}: the renamed file is not the renamed score`)
    writeFileSync(file, renamed)
    index.catalog.pieces.find((piece) => piece.id === id)!.bytes = Buffer.byteLength(renamed)
  }
  const tracks = changed.reduce((n, piece) => n + piece.renames.length, 0)
  console.log(`${tracks} tracks in ${changed.length} pieces.`)
  // a second pass renames nothing and keeps the record of the first
  if (write && changed.length) {
    writeIndex(index.catalog, index.descriptions, library, lyrics)
    writeFileSync(join(PACKAGE, 'TRACK-NAMES.md'), renamesReport(changed))
  }
}
