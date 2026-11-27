// SPDX-License-Identifier: MIT
// Read-only: every website template's first-view entrances as Present and the exported site
// play them on load (docs/spec/motion.md, 6.1; editors/website-app.md, Reveal). For each
// page, the elements with an entrance whose box starts in the first view of a 1440 × 900
// window, and the time until the last of them has finished (its section's start, the
// element's place in it, its steps' delays and durations), slowest first, as TSV.
// usage: bun tools/first-view-entrances.ts [ids...] > out.tsv
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildTimeline, pageContext } from '@gladoffice/artboard/animation/timeline'
import { revealPlan } from '@gladoffice/artboard/animation/reveal'
import type { ArtboardDocument } from '@gladoffice/artboard/types'

const dir = fileURLToPath(new URL('../templates/', import.meta.url))
const asked = process.argv.slice(2)
const files = readdirSync(dir).filter(
  (f) =>
    f.startsWith('website-') &&
    f.endsWith('.json') &&
    (!asked.length || asked.includes(f.slice(0, -5))),
)
const WINDOW = { width: 1440, height: 900 }
const rows: [string, number, number, number, string][] = []
for (const file of files) {
  const doc = JSON.parse(readFileSync(join(dir, file), 'utf8')) as ArtboardDocument
  const view = (WINDOW.height / WINDOW.width) * doc.width
  doc.pages.forEach((page, n) => {
    const plan = revealPlan(page, buildTimeline(page, pageContext(doc, page)), doc.width)
    const first = plan.filter(
      (item) => item.top < view && (item.steps[0]!.kind ?? 'entrance') === 'entrance',
    )
    if (!first.length) return
    let end = 0
    for (const item of first) {
      let start = 0
      for (const step of item.steps) {
        start += step.delay
        end = Math.max(end, item.at + start + step.duration)
      }
    }
    rows.push([doc.id ?? file.slice(0, -5), n + 1, first.length, Math.round(end), page.name ?? ''])
  })
}
rows.sort((a, b) => b[3] - a[3])
console.log(['template', 'page', 'first-view entrances', 'last ends (ms)', 'page name'].join('\t'))
for (const row of rows) console.log(row.join('\t'))
