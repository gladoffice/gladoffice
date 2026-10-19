#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
/**
 * Merge lexicon/<lang>.json (concept → local search terms) into
 * category search resources (concept → terms in every language), which the
 * search engine uses to expand queries. Fails when a language covers < 95 %.
 * Traditional Chinese (zh-Hant) is generated from zh.json with tools/zh-tw.mjs.
 * Every style of the vocabulary is a concept too, its English name lowercased, with the
 * names of styles/i18n (scripts/style-names.mjs).
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { s2twp, toTraditional } from '../../../tools/zh-tw.mjs'
import { readStyleNames, readStyles } from './style-names.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, '..', 'lexicon')
const concepts = JSON.parse(readFileSync(join(dir, 'concepts.json'), 'utf8'))
export function buildLexicon() {
  const merged = Object.fromEntries(concepts.map((c) => [c, new Set()]))
  const MIN_COVERAGE = 0.95
  let failed = false

  const tables = Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith('.json') && f !== 'concepts.json')
      .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(join(dir, f), 'utf8'))]),
  )
  // both spellings: with the UI overrides (template) and plain OpenCC (monogram)
  tables['zh-Hant'] = Object.fromEntries(
    Object.entries(tables.zh).map(([c, terms]) => [
      c,
      [...new Set(terms.flatMap((t) => [toTraditional(String(t)), s2twp(String(t))]))],
    ]),
  )

  for (const [lang, table] of Object.entries(tables).sort(([a], [b]) => (a < b ? -1 : 1))) {
    let covered = 0
    for (const c of concepts) {
      const terms = (table[c] ?? []).map((t) => String(t).toLowerCase().trim()).filter(Boolean)
      // a word spelled as in English ("logo" in German) covers the concept; the search
      // already matches it, so only the other spellings are stored
      if (terms.length) covered++
      for (const t of terms) if (t !== c) merged[c].add(t)
    }
    const ratio = covered / concepts.length
    console.log(
      `${ratio < MIN_COVERAGE ? '✗' : '✓'} ${lang.padEnd(8)} ${(ratio * 100).toFixed(1)}%`,
    )
    if (ratio < MIN_COVERAGE) failed = true
  }

  const styles = readStyles()
  for (const [lang, table] of Object.entries(readStyleNames())) {
    if (lang === 'en') continue
    let covered = 0
    for (const style of styles) {
      const concept = style.en.toLowerCase()
      const set = (merged[concept] ??= new Set())
      const terms = (table[style.id] ?? []).map((t) => String(t).toLowerCase().trim())
      if (terms.length) covered++
      for (const t of terms) if (t && t !== concept) set.add(t)
    }
    const ratio = covered / styles.length
    console.log(
      `${ratio < MIN_COVERAGE ? '✗' : '✓'} ${lang.padEnd(8)} ${(ratio * 100).toFixed(1)}% of styles`,
    )
    if (ratio < MIN_COVERAGE) failed = true
  }

  const out = Object.fromEntries(Object.entries(merged).map(([c, set]) => [c, [...set]]))
  if (failed) throw new Error('Search lexicon coverage is below 95%')
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { readCatalog, writeCatalog } = await import('./catalog-files.mjs')
  const root = join(here, '..')
  const metas = readCatalog(root)
  const extras = Object.assign(
    {},
    ...[...new Set(metas.map((m) => m.category))].map(
      (category) =>
        JSON.parse(readFileSync(join(root, 'src/search', `${category}.json`), 'utf8')).extras,
    ),
  )
  writeCatalog(root, metas, extras, buildLexicon())
  const { writeStyleLabels } = await import('./style-names.mjs')
  writeStyleLabels(root)
}
