// SPDX-License-Identifier: MIT
// The columnar format of the catalogue summary (`src/index.json`) and the Home shelf
// candidates (`src/shelf.json`) (docs/spec/architecture.md, Templates › Summary format),
// written by the catalogue build (catalog-files.mjs) and read by the shell (src/index.ts),
// the CLI, the style site, the build checks and the tests. Plain JavaScript without Node
// imports, so the browser bundle can load it too.

/** the summary's fields whose values repeat, stored once in a table */
const SUMMARY_TABLES = ['category', 'tr', 'occasions']
/** the shelf's fields whose values repeat, stored once in a table */
const SHELF_TABLES = ['width', 'height', 'author', 'lang']
/** a shelf column of a card's name in one language: `i18n.<lang>` */
const I18N = 'i18n.'

/**
 * Rows as columns: field → one value per row (null where the row has none), or, for a
 * field of `tables`, `{ v, i }`: its distinct values once and one index into them per row.
 * @param {Record<string, unknown>[]} rows
 * @param {string[]} tables
 * @returns {Record<string, unknown[] | { v: unknown[], i: number[] }>}
 */
function encodeColumns(rows, tables) {
  /** @type {Record<string, unknown[] | { v: unknown[], i: number[] }>} */
  const out = {}
  for (const key of new Set(rows.flatMap(Object.keys))) {
    const column = rows.map((row) => row[key] ?? null)
    if (!tables.includes(key)) {
      out[key] = column
      continue
    }
    const at = new Map()
    const v = []
    const i = column.map((value) => {
      const k = JSON.stringify(value)
      if (!at.has(k)) at.set(k, v.push(value) - 1)
      return at.get(k)
    })
    out[key] = { v, i }
  }
  return out
}

/**
 * The rows of `encodeColumns`; a field that is null in a row is left out of it.
 * @param {Record<string, unknown[] | { v: unknown[], i: number[] }>} columns
 * @returns {Record<string, unknown>[]}
 */
function decodeColumns(columns) {
  const keys = Object.keys(columns)
  const lists = keys.map((key) => columns[key])
  const length = Math.max(0, ...lists.map((c) => (Array.isArray(c) ? c : c.i).length))
  const rows = []
  // plain loops: Home's start decodes the whole catalogue here, once and not yet optimised
  for (let n = 0; n < length; n++) {
    /** @type {Record<string, unknown>} */
    const row = {}
    for (let k = 0; k < keys.length; k++) {
      const c = lists[k]
      const value = Array.isArray(c) ? c[n] : c.v[c.i[n]]
      if (value != null) row[keys[k]] = value
    }
    rows.push(row)
  }
  return rows
}

/**
 * The summary file of the catalogue's metadata, in its order (newest first): id, category,
 * text translations, occasions and importance (template-semantics.md, Importance and the
 * library's order).
 * @param {{ id: string, category: string, tr?: string[], occasions?: string[], importance?: number }[]} metas
 */
export function encodeSummary(metas) {
  return encodeColumns(
    metas.map(({ id, category, tr, occasions, importance }) => ({
      id,
      category,
      tr,
      occasions,
      importance,
    })),
    SUMMARY_TABLES,
  )
}

/**
 * The summary's entries, in the catalogue's order.
 * @param {ReturnType<typeof encodeSummary>} file
 */
export function decodeSummary(file) {
  return decodeColumns(file)
}

/**
 * The shelf file of Home's cards (catalog-files.mjs, shelfCard): each card's place in the
 * summary, ascending and stored as the step from the previous one (`at`), instead of its
 * id, category and translations, which the summary holds; its names per language in
 * `i18n.<lang>` columns.
 * @param {{ id: string, category?: string, tr?: string[], i18n?: Record<string, { name: string }> }[]} cards
 * @param {{ id: string }[]} summary the catalogue's entries (`decodeSummary`)
 */
export function encodeShelf(cards, summary) {
  const place = new Map(summary.map((m, n) => [m.id, n]))
  const rows = cards
    .map(({ id, category: _category, tr: _tr, i18n, ...card }) => {
      const at = place.get(id)
      if (at === undefined) throw new Error(`Shelf card ${id} is not in the summary`)
      const names = Object.entries(i18n ?? {}).map(([lang, e]) => [I18N + lang, e.name])
      return { at, ...card, ...Object.fromEntries(names) }
    })
    .sort((a, b) => a.at - b.at)
  rows.forEach((row, n, all) => (row.step = n ? row.at - all[n - 1].at : row.at))
  return encodeColumns(
    rows.map(({ at: _at, step, ...row }) => ({ at: step, ...row })),
    SHELF_TABLES,
  )
}

/**
 * Home's cards, by id (shelf-core.mjs: Home's pools go by file name), with the id,
 * category and translations of each from the summary.
 * @param {ReturnType<typeof encodeShelf>} file
 * @param {{ id: string, category: string, tr?: string[] }[]} summary the catalogue's entries
 */
export function decodeShelf(file, summary) {
  let at = 0
  return decodeColumns(file)
    .map(({ at: step, ...row }) => {
      at += /** @type {number} */ (step)
      const { id, category, tr } = summary[at]
      /** @type {Record<string, unknown>} */
      const card = { id, category, ...(tr ? { tr } : {}) }
      /** @type {Record<string, { name: string }>} */
      const i18n = {}
      for (const [key, value] of Object.entries(row))
        if (key.startsWith(I18N)) i18n[key.slice(I18N.length)] = { name: String(value) }
        else card[key] = value
      if (Object.keys(i18n).length) card.i18n = i18n
      return card
    })
    .sort((a, b) => {
      const [x, y] = [String(a.id), String(b.id)]
      return x < y ? -1 : x > y ? 1 : 0
    })
}
