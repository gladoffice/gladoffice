// SPDX-License-Identifier: MIT
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import { requireEditable } from '../../../tools/packs/snapshots.mjs'
import { lexiconBucket } from '../../artboard/src/search/lexicon-shards.mjs'
import { SHELF_CATEGORIES, SHELF_LANGS, SHELF_POOL, SHELF_VIDEO, shelfPool } from './shelf-core.mjs'
import { CATALOGUE_NAME_LANGS } from './translations-core.mjs'
import { decodeSummary, encodeShelf, encodeSummary } from './summary-core.mjs'
import { readStyleWords } from './style-names.mjs'

/**
 * docs/spec/quality.md (Budgets): ceilings in bytes (gzip files as served, JSON at Brotli 11). The
 * browser fetches each file separately and counts it per category. No ceiling covers every
 * category (All templates is their sum). `summary` is `index.json` and `shelf.json`
 * together.
 */
export const CATALOGUE_BUDGETS = {
  catalogue: 500 * 1024,
  search: 1024 * 1024,
  shard: 128 * 1024,
  summary: 250 * 1024,
}

/**
 * The ceiling of one file below the template files by its path (`catalog/<category>.json`
 * and its names files, `search/<category>.json|idx|cjk`, the per-language `search/lexicon.<lang>.<n>.json`,
 * `search/looks.<lang>.json` and `search/uses.<lang>.json`), or undefined for any other file.
 * @param {string} path
 * @returns {number | undefined}
 */
export function categoryFileBudget(path) {
  if (/^catalog\/[a-z-]+(\.[a-zA-Z-]+)?\.json$/.test(path)) return CATALOGUE_BUDGETS.catalogue
  if (/^search\/(lexicon\.[a-zA-Z-]+\.\d+|(?:looks|uses)\.[a-zA-Z-]+)\.json$/.test(path))
    return CATALOGUE_BUDGETS.shard
  if (/^search\/[a-z-]+\.(json|tags\.json|idx|cjk)$/.test(path)) return CATALOGUE_BUDGETS.search
  return undefined
}

/** @param {Record<string, string[]>} shard */
function shardBytes(shard) {
  const data = Buffer.from(JSON.stringify(shard))
  return brotliCompressSync(data, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
    },
  }).length
}

/**
 * Stable term hashes, with more buckets whenever growth exceeds the unchanged ceiling.
 * A concept can span buckets; each bucket holds only its own terms.
 * @param {Record<string, string[]>} lexicon
 * @returns {Record<string, string[]>[]}
 */
export function splitLexicon(lexicon) {
  for (const [concept, terms] of Object.entries(lexicon))
    for (const term of terms) {
      const entry = { [concept]: [term] }
      if (
        Buffer.byteLength(JSON.stringify(entry)) >= CATALOGUE_BUDGETS.shard &&
        shardBytes(entry) >= CATALOGUE_BUDGETS.shard
      )
        throw new Error(`Lexicon term for ${concept} exceeds 128 KiB Brotli; trim it`)
    }
  for (let count = 1; ; count *= 2) {
    const shards = Array.from({ length: count }, () => ({}))
    for (const [concept, terms] of Object.entries(lexicon))
      for (const term of terms) (shards[lexiconBucket(term, count)][concept] ??= []).push(term)
    if (shards.every((shard) => shardBytes(shard) < CATALOGUE_BUDGETS.shard)) return shards
  }
}

/**
 * Build tools and the CLI read category metadata without a monolithic catalogue, in the
 * catalogue's order (`index.json`: newest first), so a rebuild from it keeps that order.
 */
export function readCatalog(root) {
  const order = new Map(
    decodeSummary(JSON.parse(readFileSync(join(root, 'src/index.json'), 'utf8'))).map((m, i) => [
      m.id,
      i,
    ]),
  )
  return (
    readdirSync(join(root, 'src/catalog'))
      // `<category>.json` only: `<category>.<lang>.json` holds names (writeCatalog)
      .filter((file) => /^[a-z-]+\.json$/.test(file))
      .sort()
      .flatMap((file) => JSON.parse(readFileSync(join(root, 'src/catalog', file), 'utf8')))
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  )
}

/**
 * The names files `writeCatalog` wrote, read back: language → template id → name, for
 * CATALOGUE_NAME_LANGS. Builds that rewrite the catalogue from `readCatalog`
 * (build-lexicon.mjs) pass them on, so the shelf keeps its translated names.
 * @param {string} root
 * @returns {Record<string, Record<string, string>>}
 */
export function readNames(root) {
  /** @type {Record<string, Record<string, string>>} */
  const names = Object.fromEntries(CATALOGUE_NAME_LANGS.map((lang) => [lang, {}]))
  for (const file of readdirSync(join(root, 'src/catalog'))) {
    const lang = /^[a-z-]+\.([a-zA-Z-]+)\.json$/.exec(file)?.[1]
    if (lang && names[lang])
      Object.assign(names[lang], JSON.parse(readFileSync(join(root, 'src/catalog', file), 'utf8')))
  }
  return names
}

/**
 * `names` (optional): language → template id → name, for CATALOGUE_NAME_LANGS. Each
 * category gets `catalog/<category>.<lang>.json`; Home's shelf candidates carry the
 * names they need in their `i18n`, since Home reads no category file.
 */
export function writeCatalog(root, metas, extras, lexicon, names) {
  const write = (file, value) => writeFileSync(join(root, 'src', file), JSON.stringify(value))
  requireEditable(join(root, 'src/catalog'))
  mkdirSync(join(root, 'src/catalog'), { recursive: true })
  mkdirSync(join(root, 'src/search'), { recursive: true })
  // what the browser orders by without a category file (template-semantics.md,
  // Importance and the library's order), in columns (architecture.md, Summary format)
  write('index.json', encodeSummary(metas))
  /** template id → the interface languages whose Home pool holds it */
  const shelf = new Map()
  const curated = Object.values(
    JSON.parse(readFileSync(join(root, 'src/featured.json'), 'utf8')),
  ).flat()
  // the words of the styles (template-semantics.md, Styles and looks), once per category
  const words = readStyleWords()
  const usedWords = {}
  const categories = new Set(metas.map((m) => m.category))
  for (const category of categories) {
    const index = metas.filter((m) => m.category === category)
    write(`catalog/${category}.json`, index)
    for (const [lang, table] of Object.entries(names ?? {})) {
      const own = Object.fromEntries(
        index.flatMap((m) => (table[m.id] ? [[m.id, table[m.id]]] : [])),
      )
      if (Object.keys(own).length) write(`catalog/${category}.${lang}.json`, own)
    }
    const data = Object.fromEntries(index.map((m) => [m.id, extras[m.id]]))
    const styleWords = Object.fromEntries(
      [...new Set(index.flatMap((m) => m.styles ?? []))]
        .sort()
        .flatMap((id) => (words.has(id) ? [[id, words.get(id)]] : [])),
    )
    Object.assign(usedWords, styleWords)
    write(`search/${category}.json`, { extras: data, styleWords })
    // Home's strip: every interface language's pool (shelf-core.mjs); Home never
    // loads category files.
    if (!SHELF_CATEGORIES.includes(category)) continue
    for (const lang of SHELF_LANGS)
      for (const meta of shelfPool(index, lang, SHELF_POOL, curated)) {
        if (!shelf.has(meta.id)) shelf.set(meta.id, new Set())
        shelf.get(meta.id).add(lang)
      }
  }
  // the strip's fixed video example, in every language (shell.md, Home strip)
  if (metas.some((m) => m.id === SHELF_VIDEO)) shelf.set(SHELF_VIDEO, new Set(SHELF_LANGS))
  // The lexicon, numbered hash buckets per language for every category,
  // keeps only concepts whose English words all occur in the catalogue or in the picture
  // library's keywords (assets/library.json; the picture search shares these files): a
  // concept nothing can match (a style nobody uses yet) only costs bytes. The tags of the
  // other libraries (lexicon/sources/library-concepts.json) always stay: their items match them.
  const libraryTagsFile = join(root, 'lexicon', 'sources', 'library-concepts.json')
  const libraryTags = new Set(
    existsSync(libraryTagsFile) ? JSON.parse(readFileSync(libraryTagsFile, 'utf8')) : [],
  )
  const library = join(root, 'assets', 'library.json')
  const pictureWords = existsSync(library)
    ? Object.values(JSON.parse(readFileSync(library, 'utf8')).pictures).map((p) => p.keywords)
    : []
  const text = JSON.stringify([metas, extras, usedWords, pictureWords])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  const known = new Map()
  const matches = (concept) => {
    if (!known.has(concept))
      known.set(
        concept,
        libraryTags.has(concept) || concept.split(/[\s-]+/).every((word) => text.includes(word)),
      )
    return known.get(concept)
  }
  for (const file of readdirSync(join(root, 'src/search')))
    if (/^lexicon(\..+)?\.json$/.test(file)) rmSync(join(root, 'src/search', file))
  const counts = {}
  for (const [lang, table] of Object.entries(lexicon)) {
    const shards = splitLexicon(
      Object.fromEntries(Object.entries(table).filter(([concept]) => matches(concept))),
    )
    shards.forEach((shard, n) => write(`search/lexicon.${lang}.${n}.json`, shard))
    counts[lang] = shards.length
  }
  writeFileSync(join(root, 'src/lexicon-shards.json'), `${JSON.stringify(counts, null, 2)}\n`)
  write(
    'shelf.json',
    encodeShelf(
      metas.filter((m) => shelf.has(m.id)).map((m) => shelfCard(m, shelf.get(m.id), names)),
      metas,
    ),
  )
}

/**
 * What a Home card and its preview read of a template (shell.md, Home › Templates ›
 * Home strip): no tags, styles, looks or descriptions, two palette colours, and names only in
 * the interface languages whose pool holds it.
 */
export function shelfCard(meta, langs, names) {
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
