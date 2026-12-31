#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
/**
 * Merge lexicon/<lang>.json (concept → local search terms) into
 * category search resources (concept → terms in every language), which the
 * search engine uses to expand queries. Fails when a language covers < 95 %.
 * Traditional Chinese (zh-Hant) is generated from zh.json with tools/zh-tw.mjs.
 * Every style and every look of the vocabularies is a concept too, its English name
 * lowercased, with the names of styles/i18n and looks/i18n (scripts/style-names.mjs);
 * their English search terms beyond the name make an `en` language. Every occasion is one as
 * well (occasions/occasions.json and occasions/i18n), with the date of a fixed-date occasion
 * as every language writes it (scripts/occasion-names.mjs). Every use case is one too
 * (uses/uses.json and uses/i18n, scripts/use-names.mjs). A style's or look's aliases (its
 * earlier ids) are English terms of its concept. lexicon/en.json holds the English synonyms
 * of concepts (concept → English words that stand for it: "humor" for "funny"); it needs no
 * coverage and its keys need not be in concepts.json (a style's or look's name is a concept too).
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { s2twp, toTraditional } from '../../../tools/zh-tw.mjs'
import {
  readAliases,
  readLookNames,
  readMotionNames,
  readMotions,
  readLooks,
  readStyleNames,
  readStyles,
} from './style-names.mjs'
import { occasionDateTerms, readOccasionNames, readOccasions } from './occasion-names.mjs'
import { readUseNames, readUses, writeUseLabels } from './use-names.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, '..', 'lexicon')
const concepts = JSON.parse(readFileSync(join(dir, 'concepts.json'), 'utf8'))
/**
 * language → concept → that language's search terms for it. Languages are the UI's
 * codes (`zh-TW` for the generated Traditional Chinese). writeCatalog splits these
 * into numbered hash buckets within the per-file budget (docs/spec/quality.md).
 */
export function buildLexicon() {
  const MIN_COVERAGE = 0.95
  let failed = false
  const out = {}

  const tables = Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith('.json') && f !== 'concepts.json')
      .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(join(dir, f), 'utf8'))]),
  )
  // both spellings: with the UI overrides (template) and plain OpenCC (monogram)
  tables['zh-TW'] = Object.fromEntries(
    Object.entries(tables.zh).map(([c, terms]) => [
      c,
      [...new Set(terms.flatMap((t) => [toTraditional(String(t)), s2twp(String(t))]))],
    ]),
  )
  const add = (lang, concept, terms) => {
    const shard = (out[lang] ??= {})
    for (const t of terms) {
      // a word spelled as in English ("logo" in German) covers the concept; the search
      // already matches it, so only the other spellings are stored
      if (t === concept) continue
      const list = (shard[concept] ??= [])
      if (!list.includes(t)) list.push(t)
    }
  }
  const clean = (terms) => (terms ?? []).map((t) => String(t).toLowerCase().trim()).filter(Boolean)

  for (const [lang, table] of Object.entries(tables).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (lang === 'en') {
      for (const [concept, terms] of Object.entries(table)) add(lang, concept, clean(terms))
      console.log(`✓ en       ${Object.keys(table).length} concepts with English synonyms`)
      continue
    }
    let covered = 0
    for (const c of concepts) {
      const terms = clean(table[c])
      if (terms.length) covered++
      add(lang, c, terms)
    }
    const ratio = covered / concepts.length
    console.log(
      `${ratio < MIN_COVERAGE ? '✗' : '✓'} ${lang.padEnd(8)} ${(ratio * 100).toFixed(1)}%`,
    )
    if (ratio < MIN_COVERAGE) failed = true
  }

  for (const [kind, rows, names] of [
    ['styles', readStyles(), readStyleNames()],
    ['looks', readLooks(), readLookNames()],
    ['motions', readMotions(), readMotionNames()],
    ['occasions', readOccasions(), readOccasionNames()],
    ['uses', readUses(), readUseNames()],
  ]) {
    if (!rows.length) continue
    for (const [lang, table] of Object.entries(names)) {
      if (lang === 'en') {
        // English terms beyond the name (the name is the concept); only some have any
        for (const row of rows) add(lang, row.en.toLowerCase(), clean(table[row.id]))
        continue
      }
      let covered = 0
      for (const row of rows) {
        const terms = clean(table[row.id])
        if (terms.length) covered++
        add(lang, row.en.toLowerCase(), terms)
      }
      const ratio = covered / rows.length
      console.log(
        `${ratio < MIN_COVERAGE ? '✗' : '✓'} ${lang.padEnd(8)} ${(ratio * 100).toFixed(1)}% of ${kind}`,
      )
      if (ratio < MIN_COVERAGE) failed = true
    }
  }

  // a style's or look's earlier ids are English terms of it (template-semantics.md, Styles and
  // looks): "acrylic painting" finds the style it became
  const english = new Map([...readStyles(), ...readLooks()].map((row) => [row.id, row.en]))
  for (const [alias, id] of Object.entries(readAliases()))
    if (english.has(id)) add('en', english.get(id).toLowerCase(), [alias.replace(/-/g, ' ')])

  // the dates of fixed-date occasions in every language of the lexicon: the UI language's
  // shard always loads, so `12-25` is found whatever the UI language
  for (const lang of new Set([...Object.keys(out), 'en']))
    for (const row of readOccasions())
      if (row.date) add(lang, row.en.toLowerCase(), occasionDateTerms(row.date, lang))

  if (failed) throw new Error('Search lexicon coverage is below 95%')
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { readCatalog, readNames, writeCatalog } = await import('./catalog-files.mjs')
  const root = join(here, '..')
  const metas = readCatalog(root)
  const extras = Object.assign(
    {},
    ...[...new Set(metas.map((m) => m.category))].map(
      (category) =>
        JSON.parse(readFileSync(join(root, 'src/search', `${category}.json`), 'utf8')).extras,
    ),
  )
  writeCatalog(root, metas, extras, buildLexicon(), readNames(root))
  const { writeLookLabels } = await import('./style-names.mjs')
  writeLookLabels(root)
  writeUseLabels(root)
}
