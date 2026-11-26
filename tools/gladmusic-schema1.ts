// SPDX-License-Identifier: Apache-2.0
/**
 * The one-off converter from `.gladmusic` schema 1 to schema 2 (docs/spec/music/format-ops.md,
 * File format › Schema 2). Schema 1 kept, per section, a `bars` list of bar strings and
 * per-track lists parallel to it (`notes`, `barPatterns`); schema 2 holds one bar object
 * per bar. The strings themselves are the same grammar, so the conversion only moves them.
 * The app reads no schema 1: this tool converted the repository's files once and converts
 * outside deliveries (the music library's import runs it on a schema 1 piece).
 *
 *   bun tools/gladmusic-schema1.ts <file or folder>…   rewrites schema 1 files in place
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseMusicFile, serializeText } from '@gladoffice/music-core'

type Json = Record<string, unknown>
const isRecord = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const SECTION_KEYS = new Set([
  'id',
  'name',
  'bars',
  'notes',
  'barPatterns',
  'patterns',
  'mix',
  'cutTails',
  'extensions',
])

/** A schema 1 section as a schema 2 one: the same strings, one bar object per bar. */
function section(raw: unknown, s: number, order: string[]): Json {
  const at = `sections[${s}]`
  if (!isRecord(raw) || !Array.isArray(raw.bars)) throw new Error(`${at}: not a schema 1 section`)
  for (const key of Object.keys(raw))
    if (!SECTION_KEYS.has(key)) throw new Error(`${at}.${key}: unknown field`)
  const bars = raw.bars as unknown[]
  const lists: Record<string, unknown[]> = {}
  for (const field of ['notes', 'barPatterns'] as const) {
    const per = raw[field] ?? {}
    if (!isRecord(per)) throw new Error(`${at}.${field}: expected an object`)
    for (const [id, list] of Object.entries(per)) {
      if (!Array.isArray(list) || list.length !== bars.length)
        throw new Error(`${at}.${field}.${id}: expected ${bars.length} entries, one per bar`)
      if (lists[id]) throw new Error(`${at}.${field}.${id}: the track is in notes and barPatterns`)
      lists[id] = list
    }
  }
  const ids = [
    ...order.filter((id) => lists[id]),
    ...Object.keys(lists).filter((id) => !order.includes(id)),
  ]
  const out: Json = { id: raw.id, name: raw.name }
  for (const key of ['patterns', 'mix', 'cutTails'] as const)
    if (raw[key] !== undefined) out[key] = raw[key]
  out.bars = bars.map((bar, b) => {
    const value: Json = {}
    for (const id of ids) if (lists[id]![b] !== null) value[id] = lists[id]![b]
    value.bar = bar
    return value
  })
  if (raw.extensions !== undefined) out.extensions = raw.extensions
  return out
}

/** A schema 1 file's JSON as schema 2's (the layout aside); a schema 2 file as it is. */
function schema2Json(text: string): Json {
  const raw: unknown = JSON.parse(text.replace(/^\uFEFF/, ''))
  if (!isRecord(raw) || raw.format !== 'gladmusic') throw new Error('not a .gladmusic file')
  if (raw.schema === 2) return raw
  if (raw.schema !== 1) throw new Error(`schema ${JSON.stringify(raw.schema)}: not 1 or 2`)
  if (!Array.isArray(raw.tracks) || !Array.isArray(raw.sections))
    throw new Error('tracks and sections must be arrays')
  const order = raw.tracks.map((t) => String((t as Json).id))
  if (order.includes('bar'))
    throw new Error(
      'a track named "bar": rename it first (schema 2 keeps "bar" for the bar string)',
    )
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [
      key,
      key === 'schema'
        ? 2
        : key === 'sections'
          ? (value as unknown[]).map((s, i) => section(s, i, order))
          : value,
    ]),
  )
}

/** A schema 1 (or 2) file's text as GladOffice writes schema 2, through the strict gate. */
export function convertSchema1(text: string): string {
  return serializeText(parseMusicFile(JSON.stringify(schema2Json(text))))
}

function files(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path]
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(path, entry.name))
      : entry.name.endsWith('.gladmusic')
        ? [join(path, entry.name)]
        : [],
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = process.argv.slice(2)
  if (!paths.length) {
    console.error('usage: bun tools/gladmusic-schema1.ts <file or folder>…')
    process.exit(2)
  }
  let converted = 0
  for (const file of paths.flatMap(files)) {
    const text = readFileSync(file, 'utf8')
    const next = convertSchema1(text)
    if (next === text) continue
    writeFileSync(file, next)
    converted++
  }
  console.log(`${converted} file(s) converted to schema 2`)
}
