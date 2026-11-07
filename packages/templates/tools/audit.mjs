#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
/**
 * Warn about quality issues the validator cannot see (font weights, subsets,
 * Simplified i18n.zh, Arabic tracking, deck length, duplicate names, artwork…).
 *   node tools/audit.mjs [slug…] [--strict]     (no slugs = whole catalog)
 * --strict exits 1 when anything is reported.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { auditTemplate } from './audit-core.mjs'

const TEMPLATES_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const args = process.argv.slice(2)
const strict = args.includes('--strict')
const { families } = JSON.parse(
  readFileSync(join(TEMPLATES_ROOT, '..', 'fonts', 'hosted', 'manifest.json'), 'utf8'),
)
// self-hosted families: their weights, the weight ranges of their variable faces, scripts
const facesOf = (slug) => {
  try {
    const file = join(TEMPLATES_ROOT, '..', 'fonts', 'hosted', slug, 'faces.json')
    return JSON.parse(readFileSync(file, 'utf8')).faces ?? []
  } catch {
    return []
  }
}
const fonts = new Map(
  Object.entries(families).map(([f, m]) => [
    f,
    {
      w: m.weights,
      r: facesOf(m.slug)
        .map((face) => face.weight)
        .filter((w) => Array.isArray(w) && w[0] < w[1]),
      s: new Set(m.subsets),
      i: false,
    },
  ]),
)

const dir = join(TEMPLATES_ROOT, 'templates')
const all = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
const names = new Map()
for (const t of all) {
  const k = String(t.name).toLowerCase()
  names.set(k, [...(names.get(k) ?? []), t.id])
}

const wanted = args
  .filter((a) => !a.startsWith('--'))
  .map((a) =>
    a
      .split('/')
      .pop()
      .replace(/\.json$/, ''),
  )
const byId = new Map(all.map((t) => [t.id, t]))
for (const slug of wanted)
  if (!byId.has(slug)) {
    console.error(`unknown template "${slug}"`)
    process.exit(2)
  }
const targets = wanted.length ? wanted.map((s) => byId.get(s)) : all

let count = 0
let templates = 0
for (const t of targets) {
  const warnings = auditTemplate(t, { fonts, names })
  if (!warnings.length) continue
  templates++
  count += warnings.length
  console.log(`\n${t.id}`)
  for (const w of warnings)
    console.log(`  ⚠ ${w.rule.padEnd(15)} ${w.where.padEnd(14)} ${w.detail}`)
}
console.log(count ? `\n⚠ ${count} warning(s) in ${templates} template(s)` : '✓ clean')
if (strict && count) process.exit(1)
