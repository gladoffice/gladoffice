#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Full-width sections fill their parent (docs/spec/auto-layout.md, Full-width sections fill):
 * every website and app template's in-flow children of auto-layout columns that are fixed at
 * the design width become `fill` where that cannot change the design-width layout; the rest
 * are listed with a reason. Deterministic; edits only `layout.width` in the JSON text.
 *
 *   node tools/fill-full-width.mjs [id…] [--dry] [--report out.json]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyFullWidth, fullWidthFindings } from './fill-full-width-core.mjs'

const ROOT = join(import.meta.dirname, '..', 'templates')
const args = process.argv.slice(2)
const flag = (k) => {
  const i = args.indexOf(k)
  return i < 0 ? undefined : args.splice(i, k === '--dry' ? 1 : 2).at(-1)
}
const dry = flag('--dry') !== undefined
const reportFile = flag('--report')
const ids = args.length
  ? args.map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
  : readdirSync(ROOT)
      .filter((f) => /^(website|mobile-app)-.*\.json$/.test(f))
      .map((f) => f.slice(0, -5))

const report = []
const tally = { templates: 0, changed: 0, filled: 0, pinned: 0, skipped: {} }
for (const id of ids) {
  const file = join(ROOT, `${id}.json`)
  const text = readFileSync(file, 'utf8')
  const findings = fullWidthFindings(JSON.parse(text))
  if (!findings.length) continue
  tally.templates++
  const fill = findings.filter((f) => f.action === 'fill')
  for (const f of findings) {
    if (f.action === 'skip') tally.skipped[f.reason] = (tally.skipped[f.reason] ?? 0) + 1
    report.push({ template: id, ...f, path: f.path.join('.') })
  }
  tally.filled += fill.length
  tally.pinned += fill.filter((f) => f.pin).length
  if (!fill.length) continue
  tally.changed++
  if (!dry) writeFileSync(file, applyFullWidth(text, fill))
}
if (reportFile) writeFileSync(reportFile, JSON.stringify({ tally, findings: report }, null, 1))
console.log(JSON.stringify(tally, null, 1))
