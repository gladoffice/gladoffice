// SPDX-License-Identifier: MIT
// Read-only: every website template's first-view entrances as Present and the exported site
// play them on load (docs/spec/motion/camera-and-web.md, 6.1; the validator's
// scripts/first-view-gate.mjs measures them). For each page, the elements with an entrance
// whose box starts in the first view of a 1440 × 900 window, the time until the last of them
// has finished (its section's start, the element's place in it, its steps' delays and
// durations) and the shortest of them, slowest first, as TSV. Loops, hovers and emphasis are
// not entrances and are not counted.
// usage: node tools/first-view-entrances.ts [ids...] > out.tsv   (Node: the gate loads the editor's TypeScript)
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { firstViewEntrances } from '../scripts/first-view-gate.mjs'

const dir = fileURLToPath(new URL('../templates/', import.meta.url))
const asked = process.argv.slice(2)
const files = readdirSync(dir).filter(
  (f) =>
    f.startsWith('website-') &&
    f.endsWith('.json') &&
    (!asked.length || asked.includes(f.slice(0, -5))),
)
const rows: [string, number, number, number, number, string][] = []
for (const file of files) {
  const doc = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  for (const r of firstViewEntrances(doc))
    rows.push([doc.id ?? file.slice(0, -5), r.page, r.count, r.end, r.shortest, r.name])
}
rows.sort((a, b) => b[3] - a[3])
console.log(
  ['template', 'page', 'first-view entrances', 'last ends (ms)', 'shortest (ms)', 'page name'].join(
    '\t',
  ),
)
for (const row of rows) console.log(row.join('\t'))
