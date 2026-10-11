#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
/**
 * Merge lexicon/<lang>.json (concept → local search terms) into
 * src/search-lexicon.json (concept → terms in every language), which the
 * search engine uses to expand queries. Fails when a language covers < 95 %.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, '..', 'lexicon')
const concepts = JSON.parse(readFileSync(join(dir, 'concepts.json'), 'utf8'))
const merged = Object.fromEntries(concepts.map((c) => [c, new Set()]))
const MIN_COVERAGE = 0.95
let failed = false

for (const file of readdirSync(dir)
  .filter((f) => f.endsWith('.json') && f !== 'concepts.json')
  .sort()) {
  const lang = file.replace(/\.json$/, '')
  const table = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  let covered = 0
  for (const c of concepts) {
    const terms = (table[c] ?? []).map((t) => String(t).toLowerCase().trim()).filter(Boolean)
    // a word spelled as in English ("logo" in German) covers the concept; the search
    // already matches it, so only the other spellings are stored
    if (terms.length) covered++
    for (const t of terms) if (t !== c) merged[c].add(t)
  }
  const ratio = covered / concepts.length
  console.log(`${ratio < MIN_COVERAGE ? '✗' : '✓'} ${lang.padEnd(8)} ${(ratio * 100).toFixed(1)}%`)
  if (ratio < MIN_COVERAGE) failed = true
}

const out = Object.fromEntries(Object.entries(merged).map(([c, set]) => [c, [...set]]))
writeFileSync(join(here, '..', 'src', 'search-lexicon.json'), JSON.stringify(out))
const terms = Object.values(out).reduce((n, l) => n + l.length, 0)
console.log(
  `${failed ? '✗' : '✓'} ${concepts.length} concepts, ${terms} terms → src/search-lexicon.json`,
)
if (failed) process.exit(1)
