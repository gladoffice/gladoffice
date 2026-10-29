// SPDX-License-Identifier: Apache-2.0
/** The template style vocabulary (packages/templates/styles/) written from the catalogue. */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { readJson } from './data'

interface CatalogueStyle {
  id: string
  family: string
  name: { en: string; zh: string }
  novelty?: true
}
interface Row {
  id: string
  group: string
  en: string
  zh: string
  byeskills?: true
  /** A novelty or humorous style: never the primary template of an occasion (docs/spec/stylepick.md). */
  novelty?: true
}

const json = (v: unknown) => JSON.stringify(v)
// code-point order, as the committed files are sorted
const byKey = <T>(entries: [string, T][]) =>
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
const objectFile = (entries: [string, string][]) =>
  `{\n${entries.map(([k, v]) => `${json(k)}:${v}`).join(',\n')}\n}\n`

/** Paths relative to packages/templates/styles/ → file contents. */
export function buildVocabulary(root: string): Map<string, string> {
  const catalogue: Row[] = readJson<CatalogueStyle[]>('data/styles.json', root).map((s) => ({
    id: s.id,
    group: s.family,
    en: s.name.en,
    zh: s.name.zh,
    byeskills: true,
    ...(s.novelty ? { novelty: true as const } : {}),
  }))
  const own = readJson<Row[]>('data/gladoffice-styles.json', root)
  const rows = byKey([...catalogue, ...own].map((r) => [r.id, r] as [string, Row])).map(
    ([, r]) => r,
  )
  const files = new Map<string, string>()
  files.set('styles.json', `[\n${rows.map(json).join(',\n')}\n]\n`)
  const aliases = readJson<Record<string, string>>('data/aliases.json', root)
  files.set(
    'aliases.json',
    objectFile(byKey(Object.entries(aliases)).map(([k, v]) => [k, json(v)])),
  )
  for (const file of readdirSync(join(root, 'data/names')).filter((f) => f.endsWith('.json'))) {
    const names = readJson<Record<string, string[]>>(`data/names/${file}`, root)
    const lines = byKey(Object.entries(names)).map(
      ([k, v]) => [k, `[${v.map(json).join(', ')}]`] as [string, string],
    )
    files.set(`i18n/${file}`, objectFile(lines))
  }
  return files
}
