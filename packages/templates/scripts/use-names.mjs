// SPDX-License-Identifier: MIT
/**
 * The use vocabulary (docs/spec/template-semantics.md, Uses): what a template is made for
 * (`uses/uses.json`, `{ id, group, en, zh, definition }` rows), the names and search terms of
 * its use cases per language (`uses/i18n/<lang>.json`, as for looks and occasions), and the
 * names of its 14 groups, stylepick's style `uses` (`data/taxonomy.json`).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { namesOf } from './style-names.mjs'
import { toTraditional } from '../../../tools/zh-tw.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const usesDir = join(here, '..', 'uses')
const taxonomyFile = join(here, '..', '..', 'stylepick', 'data', 'taxonomy.json')

/** `{ id, group, en, zh, definition }` rows */
export function readUses(dir = usesDir) {
  const file = join(dir, 'uses.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
}

/** language → use id → [name, …search terms]; en and zh names come from the vocabulary */
export function readUseNames(dir = usesDir) {
  return namesOf(readUses(dir), dir)
}

/**
 * The groups in the taxonomy's order: `{ id, name: { <lang>: name } }`, Traditional Chinese
 * generated from Chinese.
 */
export function readUseGroups(file = taxonomyFile) {
  const rows = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).uses : []
  return rows.map(({ id, name }) => ({
    id,
    name: name.zh
      ? { ...name, 'zh-TW': toTraditional(name.zh, 'packages/stylepick/data') }
      : { ...name },
  }))
}

/**
 * The gallery's use names, one small file per language (`search/uses.<lang>.json`,
 * `{ groups: { <group>: name }, uses: { <id>: [name, group] } }`), next to the search data;
 * a name a language lacks is left out (the gallery falls back to English). Returns the
 * languages written.
 */
export function writeUseLabels(
  root,
  rows = readUses(),
  names = readUseNames(),
  groups = readUseGroups(),
) {
  const group = new Map(rows.map((row) => [row.id, row.group]))
  const langs = [...new Set([...Object.keys(names), 'en'])].sort()
  for (const lang of langs) {
    const table = names[lang] ?? {}
    const file = {
      groups: Object.fromEntries(
        groups.flatMap((g) => (g.name[lang] ? [[g.id, g.name[lang]]] : [])),
      ),
      uses: Object.fromEntries(
        rows.flatMap((row) =>
          table[row.id]?.[0] ? [[row.id, [table[row.id][0], group.get(row.id)]]] : [],
        ),
      ),
    }
    writeFileSync(join(root, 'src', 'search', `uses.${lang}.json`), JSON.stringify(file))
  }
  return langs
}
