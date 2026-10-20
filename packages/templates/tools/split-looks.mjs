#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Splits the templates' looks out of their styles (docs/spec/template-semantics.md, Styles
 * and looks) with stylepick's `data/template-id-map.json`: writes the look vocabulary
 * (`looks/looks.json`, `looks/i18n/<lang>.json`, names copied from the shared vocabulary in
 * `styles/`; looks already in `looks/` keep theirs) and rewrites every template whose
 * `styles` hold a look or an alias. Run again, it changes nothing.
 *
 *   node tools/split-looks.mjs [--map <template-id-map.json>] [--check]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  lookVocabulary,
  serializeNames,
  serializeRows,
  splitTemplateText,
} from './split-looks-core.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (name) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const check = args.includes('--check')
const readJson = (path, fallback) =>
  existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback

const map = readJson(flag('--map') ?? join(ROOT, '..', 'stylepick', 'data', 'template-id-map.json'))
const aliases = readJson(join(ROOT, 'styles', 'aliases.json'), {})
const i18nOf = (dir) =>
  Object.fromEntries(
    (existsSync(dir) ? readdirSync(dir) : [])
      .filter((f) => f.endsWith('.json'))
      .map((f) => [f.replace(/\.json$/, ''), readJson(join(dir, f))]),
  )

// the looks' names: the shared vocabulary's, under what looks/ already has
const looksDir = join(ROOT, 'looks')
const own = readJson(join(looksDir, 'looks.json'), [])
const ownNames = i18nOf(join(looksDir, 'i18n'))
const shared = lookVocabulary(
  map,
  [...readJson(join(ROOT, 'styles', 'styles.json')), ...own],
  Object.fromEntries(
    Object.entries(i18nOf(join(ROOT, 'styles', 'i18n'))).map(([lang, table]) => [
      lang,
      { ...table, ...ownNames[lang] },
    ]),
  ),
)
const files = new Map([[join(looksDir, 'looks.json'), serializeRows(shared.rows)]])
for (const [lang, table] of Object.entries(shared.names))
  files.set(join(looksDir, 'i18n', `${lang}.json`), serializeNames(table))

const dir = join(ROOT, 'templates')
let changed = 0
const vocabulary = [...files].filter(
  ([path, text]) => !existsSync(path) || readFileSync(path, 'utf8') !== text,
)
for (const name of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  const path = join(dir, name)
  const text = readFileSync(path, 'utf8')
  const out = splitTemplateText(text, map, aliases)
  if (out === text) continue
  changed++
  if (!check) writeFileSync(path, out)
}
if (!check) {
  mkdirSync(join(looksDir, 'i18n'), { recursive: true })
  for (const [path, text] of vocabulary) writeFileSync(path, text)
}
console.log(
  `${check ? 'would change' : 'changed'} ${changed} template(s); ${shared.rows.length} looks, ${vocabulary.length} vocabulary file(s) ${check ? 'out of date' : 'written'}`,
)
if (check && (changed || vocabulary.length)) process.exit(1)
