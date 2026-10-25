// SPDX-License-Identifier: Apache-2.0
/**
 * Merge catalogue scope files (tasks/claude/catalogue/styles-<scope>.json) into
 * data/styles.json (M7, DECISIONS B29): strips `_covers`/`_mapExisting`, writes the ids
 * into the coverage lists, and rewrites data/temperament-scores.tsv from styles.json.
 * Run `bun tools/catalogue-check.ts <file>` first; this refuses files with check errors.
 *
 *   bun tools/catalogue-merge.ts tasks/claude/catalogue/styles-sea.json [more files…]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { ROOT, readJson } from './lib/data'

type Entry = Record<string, unknown> & {
  id: string
  temperament?: Record<string, number>
  _covers?: string | null
  _mapExisting?: string
}
const AXES = [
  'luminance',
  'nature',
  'fidelity',
  'intensity',
  'maturity',
  'boldness',
  'sweetness',
  'era',
]
const FIELDS = [
  'id',
  'family',
  'name',
  'core',
  'tags',
  'temperament',
  'temperamentStatus',
  'prompt',
  'avoid',
  'note',
  'method',
  'regions',
  'breadth',
  'stimulus',
  'batch',
  'copyVoice',
]

const files = process.argv.slice(2)
if (!files.length) {
  console.error('usage: bun tools/catalogue-merge.ts <styles-scope.json>…')
  process.exit(2)
}
for (const f of files) {
  const r = spawnSync('bun', ['tools/catalogue-check.ts', f], { cwd: ROOT, encoding: 'utf8' })
  if (r.status !== 0) {
    console.error(
      `${f}: check failed, not merging\n${r.stdout
        .split('\n')
        .filter((l) => l.startsWith('ERROR'))
        .slice(0, 20)
        .join('\n')}`,
    )
    process.exit(1)
  }
}

const stylesPath = join(ROOT, 'data/styles.json')
const styles = readJson<Entry[]>('data/styles.json')
const known = new Set(styles.map((s) => s.id))
const lists: Record<string, { id: string | null; en: string }[]> = {}
for (const l of ['art-movements', 'literary-movements', 'professions'])
  lists[l] = readJson(`data/coverage/${l}.json`)
const cover = (spec: string, id: string) => {
  const [l, en] = spec.split(/:(.*)/s) as [string, string]
  const item = lists[l]?.find((x) => x.en === en)
  if (!item) throw new Error(`${spec}: not a list item`)
  if (item.id && item.id !== id) console.warn(`${spec}: already ${item.id}, now ${id}`)
  item.id = id
}

let added = 0
for (const f of files) {
  for (const e of JSON.parse(readFileSync(join(ROOT, f), 'utf8')) as Entry[]) {
    if (e._mapExisting) {
      cover(e._mapExisting, e.id)
      continue
    }
    if (known.has(e.id)) throw new Error(`${e.id} already in styles.json`)
    if (e._covers) cover(e._covers, e.id)
    const clean: Entry = { id: e.id }
    for (const k of FIELDS) if (k in e && !(k === 'copyVoice' && !e.copyVoice)) clean[k] = e[k]
    styles.push(clean)
    known.add(e.id)
    added++
  }
}

writeFileSync(stylesPath, JSON.stringify(styles, null, 2) + '\n')
for (const [l, items] of Object.entries(lists))
  writeFileSync(join(ROOT, `data/coverage/${l}.json`), JSON.stringify(items, null, 2) + '\n')

// temperament-scores.tsv: keep the header comments, rewrite the rows from styles.json.
const tsvPath = join(ROOT, 'data/temperament-scores.tsv')
const header = readFileSync(tsvPath, 'utf8')
  .split('\n')
  .filter((l) => l.startsWith('#'))
const rows = styles.map((s) =>
  [s.id, ...AXES.map((a) => String(s.temperament?.[a] ?? 0))].join('\t'),
)
writeFileSync(tsvPath, [...header, ...rows].join('\n') + '\n')

console.log(`merged ${added} styles; styles.json now has ${styles.length}`)
