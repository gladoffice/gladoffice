// SPDX-License-Identifier: MIT
/**
 * Style names in every language (docs/spec/template-semantics.md, Styles): the
 * vocabulary's English and Chinese names (`styles/styles.json`) and, per language,
 * `styles/i18n/<lang>.json` (`{ "<id>": ["label", "search term", …] }`). Traditional
 * Chinese is generated from Chinese, as everywhere else.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { s2twp, toTraditional } from '../../../tools/zh-tw.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const stylesDir = join(here, '..', 'styles')

/** The style vocabulary: `{ id, group, en, zh }` rows. */
export function readStyles() {
  return JSON.parse(readFileSync(join(stylesDir, 'styles.json'), 'utf8'))
}

/** language → style id → [label, …search terms]; en and zh come from the vocabulary */
export function readStyleNames() {
  const styles = readStyles()
  const names = {
    en: Object.fromEntries(styles.map((s) => [s.id, [s.en]])),
  }
  const dir = join(stylesDir, 'i18n')
  if (existsSync(dir))
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')))
      names[file.replace(/\.json$/, '')] = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  // the vocabulary's Chinese name is the label; the file adds search terms
  names.zh = Object.fromEntries(
    styles.map((s) => [s.id, [...new Set([s.zh, ...(names.zh?.[s.id] ?? [])])]]),
  )
  // the interface's spelling first (the label), plain OpenCC as a search term too
  names['zh-TW'] = Object.fromEntries(
    Object.entries(names.zh).map(([id, terms]) => [
      id,
      [...new Set(terms.flatMap((t) => [toTraditional(t, 'packages/templates/styles'), s2twp(t)]))],
    ]),
  )
  return names
}

/**
 * The style menu's labels, one small file per language (`search/styles.<lang>.json`,
 * `{ "<id>": "label" }`), next to the search data. Returns the languages written.
 */
export function writeStyleLabels(root, names = readStyleNames()) {
  for (const [lang, table] of Object.entries(names))
    writeFileSync(
      join(root, 'src', 'search', `styles.${lang}.json`),
      JSON.stringify(Object.fromEntries(Object.entries(table).map(([id, [label]]) => [id, label]))),
    )
  return Object.keys(names).sort()
}
