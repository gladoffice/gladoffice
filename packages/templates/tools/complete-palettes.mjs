#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Appends to each template's `palette` the colours its fills, gradient stops, strokes and
 * text use but the palette does not list (AUTHORING.md, Restylable templates rule 4), in
 * order of first use; nothing else in the file changes. The import runs the same step on
 * new templates (IMPORT.md, palette).
 *
 *   node tools/complete-palettes.mjs [templates/<id>.json…]   (default: every template)
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { completePaletteText } from './delivery/jobs-core.mjs'
import { completedPalette } from './import-delivery-core.mjs'

const TEMPLATES = join(dirname(fileURLToPath(import.meta.url)), '..', 'templates')
const args = process.argv.slice(2)
const files = args.length
  ? args.map((f) => resolve(f))
  : readdirSync(TEMPLATES)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => join(TEMPLATES, f))

let templates = 0
let colours = 0
let largest = { id: '', size: 0 }
for (const file of files) {
  const text = readFileSync(file, 'utf8')
  const before = JSON.parse(text).palette?.length ?? 0
  const out = completePaletteText(text)
  const t = JSON.parse(out ?? text)
  if (t.palette.length > largest.size) largest = { id: t.id, size: t.palette.length }
  if (!out) continue
  writeFileSync(file, out)
  templates++
  colours += t.palette.length - before
  if (completedPalette(t)) throw new Error(`${file}: palette still incomplete`)
}
console.log(
  `${templates} of ${files.length} palette(s) completed, ${colours} colour(s) added; largest palette ${largest.size} colours (${largest.id})`,
)
