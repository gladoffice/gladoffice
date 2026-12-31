// SPDX-License-Identifier: MIT
/**
 * Style and look names in every language (docs/spec/template-semantics.md, Styles and
 * looks): each vocabulary's English and Chinese names (`styles/styles.json`,
 * `looks/looks.json`) and, per language, its `i18n/<lang>.json` (`{ "<id>": ["label",
 * "search term", …] }`; English and Chinese files add search terms to the names). Traditional Chinese is generated from Chinese, as everywhere else.
 * The kinds of motion (`motions/motions.json`; Motions there) are read the same way.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { s2twp, toTraditional } from '../../../tools/zh-tw.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const stylesDir = join(here, '..', 'styles')
const looksDir = join(here, '..', 'looks')
const motionsDir = join(here, '..', 'motions')
const readRows = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [])

/** The style vocabulary (stylepick's catalogue): `{ id, group, en, zh }` rows. */
export function readStyles() {
  return readRows(join(stylesDir, 'styles.json'))
}

/**
 * Earlier spellings (spelling → id): of style ids (`styles/aliases.json`) and of look ids
 * (stylepick's `data/look-aliases.json`, when it has one).
 */
export function readAliases() {
  const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})
  return {
    ...read(join(stylesDir, 'aliases.json')),
    ...read(join(here, '..', '..', 'stylepick', 'data', 'look-aliases.json')),
  }
}

/** The look vocabulary (the templates' own): `{ id, group, en, zh }` rows. */
export function readLooks() {
  return readRows(join(looksDir, 'looks.json'))
}

/** The vocabulary of kinds of motion (the templates' own): `{ id, en, zh, definition }` rows. */
export function readMotions() {
  return readRows(join(motionsDir, 'motions.json'))
}

/**
 * stylepick's verdict on the ids the templates used before the split (`data/template-id-map.json`:
 * id → `{ kind: 'look' | 'alias' | 'style', to? }`), or `{}` without it.
 */
export function readIdMap() {
  const file = join(here, '..', '..', 'stylepick', 'data', 'template-id-map.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
}

/**
 * What splits a list of ids into styles and looks (tools/split-looks-core.mjs `splitIds`):
 * stylepick's map with every look of looks/looks.json, and the earlier spellings.
 */
export function splitRules() {
  const map = { ...readIdMap() }
  for (const { id } of readLooks()) map[id] = { kind: 'look' }
  return { map, aliases: readAliases() }
}

/** language → style id → [label, …search terms]; en and zh labels come from the vocabulary */
export function readStyleNames() {
  return namesOf(readStyles(), stylesDir)
}

/** language → look id → [label, …search terms], as readStyleNames */
export function readLookNames() {
  return namesOf(readLooks(), looksDir)
}

/** language → motion id → [label, …search terms], as readStyleNames */
export function readMotionNames() {
  return namesOf(readMotions(), motionsDir)
}

/** language → id → [label, …search terms] of a `{ id, en, zh }` vocabulary with names in `<root>/i18n` */
export function namesOf(styles, root) {
  /** @type {Record<string, Record<string, string[]>>} */
  const names = {}
  const dir = join(root, 'i18n')
  if (existsSync(dir))
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')))
      names[file.replace(/\.json$/, '')] = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  // the vocabulary's English and Chinese names are the labels; the files add search terms
  for (const lang of ['en', 'zh'])
    names[lang] = Object.fromEntries(
      styles.map((s) => [s.id, [...new Set([s[lang], ...(names[lang]?.[s.id] ?? [])])]]),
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
 * The gallery's look and motion labels, one small file per language
 * (`search/looks.<lang>.json`, `{ "<id>": "label" }`), next to the search data. Returns the
 * languages written.
 */
export function writeLookLabels(root) {
  const looks = readLookNames()
  const motions = readMotionNames()
  for (const [lang, table] of Object.entries(looks))
    writeFileSync(
      join(root, 'src', 'search', `looks.${lang}.json`),
      JSON.stringify(
        Object.fromEntries(
          Object.entries({ ...table, ...motions[lang] }).map(([id, [label]]) => [id, label]),
        ),
      ),
    )
  return Object.keys(looks).sort()
}

/**
 * What the template search reads of each style besides its names (template-semantics.md,
 * Styles and looks): stylepick's English keywords of the style and the English words of its
 * tags (`data/keywords/en.json`), one string per style id, for the styles that have any.
 * @returns {Map<string, string>}
 */
export function readStyleWords() {
  const stylepick = join(here, '..', '..', 'stylepick', 'data')
  const keywords = readRows(join(stylepick, 'keywords', 'en.json'))
  const listOf = (entry) =>
    !entry ? [] : Array.isArray(entry) ? entry : [...(entry.tr ?? []), ...(entry.extra ?? [])]
  const out = new Map()
  for (const style of readRows(join(stylepick, 'styles.json'))) {
    const words = [
      ...listOf(keywords.styles?.[style.id]),
      ...(style.tags ?? []).flatMap((tag) => listOf(keywords.tags?.[tag])),
    ]
    if (words.length) out.set(style.id, [...new Set(words)].join('\n'))
  }
  return out
}
