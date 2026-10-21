// SPDX-License-Identifier: MIT
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SHELF_CATEGORIES, SHELF_LANGS, SHELF_POOL, shelfPool } from './shelf-core.mjs'

/**
 * docs/spec/quality.md (Budgets): Brotli (quality 11) ceilings, in bytes, of the files the
 * browser fetches, each file alone and counted per category; no ceiling covers every
 * category (All templates is their sum). `summary` is `index.json` and `shelf.json`
 * together.
 */
export const CATALOGUE_BUDGETS = {
  catalogue: 256 * 1024,
  search: 1024 * 1024,
  shard: 128 * 1024,
  summary: 250 * 1024,
}

/**
 * The ceiling of one file below the template files by its path (`catalog/<category>.json`
 * and its names files, `search/<category>.json`, the per-language `search/lexicon.<lang>.json`
 * and `search/looks.<lang>.json`), or undefined for any other file.
 * @param {string} path
 * @returns {number | undefined}
 */
export function categoryFileBudget(path) {
  if (/^catalog\/[a-z-]+(\.[a-zA-Z-]+)?\.json$/.test(path)) return CATALOGUE_BUDGETS.catalogue
  if (/^search\/(lexicon|looks)\.[a-zA-Z-]+\.json$/.test(path)) return CATALOGUE_BUDGETS.shard
  if (/^search\/[a-z-]+\.json$/.test(path)) return CATALOGUE_BUDGETS.search
  return undefined
}

/** Build tools and the CLI read category metadata without a monolithic catalogue. */
export function readCatalog(root) {
  return (
    readdirSync(join(root, 'src/catalog'))
      // `<category>.json` only: `<category>.<lang>.json` holds names (writeCatalog)
      .filter((file) => /^[a-z-]+\.json$/.test(file))
      .sort()
      .flatMap((file) => JSON.parse(readFileSync(join(root, 'src/catalog', file), 'utf8')))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
  )
}

/**
 * `names` (optional): language → template id → name, for CATALOGUE_NAME_LANGS. Each
 * category gets `catalog/<category>.<lang>.json`; Home's shelf candidates carry the
 * names they need in their `i18n`, since Home reads no category file.
 */
export function writeCatalog(root, metas, extras, lexicon, names) {
  const write = (file, value) => writeFileSync(join(root, 'src', file), JSON.stringify(value))
  mkdirSync(join(root, 'src/catalog'), { recursive: true })
  mkdirSync(join(root, 'src/search'), { recursive: true })
  write(
    'index.json',
    metas.map(({ id, category, tr }) => ({ id, category, ...(tr ? { tr } : {}) })),
  )
  /** template id → the interface languages whose Home pool holds it */
  const shelf = new Map()
  const curated = Object.values(
    JSON.parse(readFileSync(join(root, 'src/featured.json'), 'utf8')),
  ).flat()
  for (const category of new Set(metas.map((m) => m.category))) {
    const index = metas.filter((m) => m.category === category)
    write(`catalog/${category}.json`, index)
    for (const [lang, table] of Object.entries(names ?? {})) {
      const own = Object.fromEntries(
        index.flatMap((m) => (table[m.id] ? [[m.id, table[m.id]]] : [])),
      )
      if (Object.keys(own).length) write(`catalog/${category}.${lang}.json`, own)
    }
    const data = Object.fromEntries(index.map((m) => [m.id, extras[m.id]]))
    write(`search/${category}.json`, { extras: data })
    // Home's strip: every interface language's pool (shelf-core.mjs); Home never
    // loads category files.
    if (!SHELF_CATEGORIES.includes(category)) continue
    for (const lang of SHELF_LANGS)
      for (const meta of shelfPool(index, lang, SHELF_POOL, curated)) {
        if (!shelf.has(meta.id)) shelf.set(meta.id, new Set())
        shelf.get(meta.id).add(lang)
      }
  }
  // The lexicon, one shard per language for every category (`search/lexicon.<lang>.json`),
  // keeps only concepts whose English words all occur in the catalogue: a concept no
  // template can match (a style nobody uses yet) only costs bytes.
  const text = JSON.stringify([metas, extras])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  const known = new Map()
  const matches = (concept) => {
    if (!known.has(concept))
      known.set(
        concept,
        concept.split(/[\s-]+/).every((word) => text.includes(word)),
      )
    return known.get(concept)
  }
  for (const file of readdirSync(join(root, 'src/search')))
    if (/^lexicon(\..+)?\.json$/.test(file)) rmSync(join(root, 'src/search', file))
  for (const [lang, shard] of Object.entries(lexicon))
    write(
      `search/lexicon.${lang}.json`,
      Object.fromEntries(Object.entries(shard).filter(([concept]) => matches(concept))),
    )
  write('lexicon-langs.json', Object.keys(lexicon).sort())
  write(
    'shelf.json',
    metas.filter((m) => shelf.has(m.id)).map((m) => shelfCard(m, shelf.get(m.id), names)),
  )
}

/**
 * What a Home card and its preview read of a template (shell.md, Home › Templates ›
 * Home strip): no tags, styles, looks or descriptions, two palette colours, and names only in
 * the interface languages whose pool holds it.
 */
function shelfCard(meta, langs, names) {
  const card = {
    id: meta.id,
    name: meta.name,
    category: meta.category,
    width: meta.width,
    height: meta.height,
    palette: meta.palette.slice(0, 2),
  }
  // a missing scroll, photos or images reads as false or 0
  for (const key of ['author', 'lang', 'pageCount', 'scroll', 'photos', 'images', 'tr'])
    if (meta[key] !== undefined && meta[key] !== false && meta[key] !== 0) card[key] = meta[key]
  const i18n = {}
  for (const lang of langs) {
    const name = names?.[lang]?.[meta.id] ?? meta.i18n?.[lang]?.name
    if (lang !== 'en' && name) i18n[lang] = { name }
  }
  if (Object.keys(i18n).length) card.i18n = i18n
  return card
}
