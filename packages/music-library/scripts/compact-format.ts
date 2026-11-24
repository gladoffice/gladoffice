// SPDX-License-Identifier: Apache-2.0
/**
 * bun scripts/compact-format.ts [--write]
 * Converts every `.gladmusic` the repository tracks from the JSON of one object per event
 * that development used to the compact format (docs/spec/music/format-ops.md, File format).
 * The development JSON is the score model itself, so it is read with JSON.parse; empty
 * containers are dropped as the writer drops them, and each piece must read back from its
 * new text deep-equal and pass the strict gate. With --write it also sets the catalogue's
 * byte sizes; without it, it only checks and counts.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseMusicFile, writeMusicText, type MusicDoc } from '@gladoffice/music-core'
import { readIndex, writeIndex } from './library-files'
import { PACKAGE } from './names'

const write = process.argv.includes('--write')
const root = join(PACKAGE, '..', '..')
const files = execFileSync('git', ['ls-files', '*.gladmusic'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)

const empty = (value: unknown) =>
  value !== null &&
  typeof value === 'object' &&
  (Array.isArray(value) ? value.length === 0 : Object.keys(value).length === 0)

/** The development JSON as the compact format keeps it. */
export function fromDevelopmentJson(raw: MusicDoc): MusicDoc {
  const doc = structuredClone(raw)
  doc.schema = 1
  for (const section of doc.sections) {
    if (empty(section.patterns)) delete section.patterns
    if (empty(section.mix)) delete section.mix
    for (const bar of section.bars) {
      if (empty(bar.chords)) delete bar.chords
      if (empty(bar.patterns)) delete bar.patterns
      for (const events of Object.values(bar.notes))
        for (const event of events) {
          if (empty(event.slur)) delete event.slur
          for (const lyric of event.lyric ?? []) if (lyric.verse === 1) delete lyric.verse
        }
    }
  }
  return doc
}

/** JSON with sorted keys, so two scores compare by content. */
const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  )

let before = 0
let after = 0
let converted = 0
for (const file of files) {
  const path = join(root, file)
  const old = readFileSync(path, 'utf8')
  const raw = JSON.parse(old) as MusicDoc
  if (raw.schema === 1 && typeof raw.sections[0]?.bars[0] === 'string') continue
  const doc = fromDevelopmentJson(raw)
  const text = writeMusicText(doc)
  const back = parseMusicFile(text)
  if (stable(back) !== stable(doc)) throw new Error(`${file}: the compact text does not read back`)
  if (writeMusicText(back) !== text) throw new Error(`${file}: writing is not stable`)
  before += Buffer.byteLength(old)
  after += Buffer.byteLength(text)
  converted++
  if (write) writeFileSync(path, text)
}
console.log(
  `${converted} of ${files.length} files ${write ? 'converted' : 'checked'}: ${before} → ${after} bytes`,
)
if (write) {
  const library = join(PACKAGE, 'library')
  const index = readIndex(library)
  for (const piece of index.catalog.pieces)
    piece.bytes = statSync(join(library, 'pieces', `${piece.id}.gladmusic`)).size
  writeIndex(index.catalog, index.descriptions, library)
}
