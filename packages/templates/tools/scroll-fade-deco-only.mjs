#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Scroll fade on decoration only (docs/spec/motion.md, 9.34, owner decision 2026-11-03):
 * removes `scroll-fade` from every template element that is not decorative and reports the
 * fades removed and kept by element kind (tools/scroll-fade-deco-only-core.mjs).
 *
 *   node tools/scroll-fade-deco-only.mjs [id…] [--write]
 * Without ids: every template. Without --write it only reports.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scrollFadeDecoOnly } from './scroll-fade-deco-only-core.mjs'

const args = process.argv.slice(2)
const write = args.includes('--write')
const DIR = join(import.meta.dirname, '..', 'templates')
const ids = args.filter((a) => !a.startsWith('--')).map((a) => a.replace(/\.json$/, ''))
const files = ids.length
  ? ids.map((id) => `${id}.json`)
  : readdirSync(DIR).filter((f) => f.endsWith('.json'))

const removed = {}
const kept = {}
const add = (into, from) => {
  for (const [k, n] of Object.entries(from)) into[k] = (into[k] ?? 0) + n
}
let changed = 0
for (const f of files) {
  const path = join(DIR, f)
  const text = readFileSync(path, 'utf8')
  if (!text.includes('"scroll-fade"')) continue
  const r = scrollFadeDecoOnly(text)
  add(removed, r.removed)
  add(kept, r.kept)
  if (r.text === text) continue
  changed++
  if (write) writeFileSync(path, r.text)
}
const table = (o) =>
  Object.entries(o)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `  ${String(n).padStart(5)}  ${k}`)
    .join('\n')
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0)
console.log(`removed ${sum(removed)}:\n${table(removed)}`)
console.log(`kept ${sum(kept)}:\n${table(kept)}`)
console.log(`${changed} template(s) ${write ? 'changed' : 'would change (dry run; --write)'}`)
