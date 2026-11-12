// SPDX-License-Identifier: Apache-2.0
// Summarises a Trusted Types collection run (docs/spec/architecture.md, Trusted Types, step 2):
// the JSON lines the preview wrote to GLADOFFICE_TT_REPORT, counted by sink and source file.
//
//   node tools/tt-report-summary.mjs <report.jsonl> [dist/.vite/manifest.json]
import { existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/**
 * The sink of a report: the sample's prefix before `|` (`Element innerHTML`,
 * `DOMParser parseFromString`, `Worker constructor`, …), or for a policy the browser
 * refused, `policy <name>`.
 */
export function sinkOf(report) {
  const sample = String(report.sample ?? '')
  if (report.directive === 'trusted-types') return `policy ${sample}`
  const bar = sample.indexOf('|')
  return bar < 0 ? sample || String(report.blocked ?? '?') : sample.slice(0, bar)
}

/** The built file's name (`assets/docs-AbC123.js`) and, when the manifest has it, its source. */
export function sourceOf(report, sources = new Map()) {
  if (!report.source) return '(inline or unknown)'
  let path = String(report.source)
  try {
    path = new URL(path).pathname.replace(/^\//, '')
  } catch {
    /* already a path */
  }
  const from = sources.get(path)
  return from ? `${path} (${from})` : path
}

/** Built file → source module, from Vite's manifest. */
export function manifestSources(manifest) {
  const sources = new Map()
  for (const [key, entry] of Object.entries(manifest ?? {}))
    if (entry?.file) sources.set(entry.file, entry.src ?? key)
  return sources
}

/** Rows of sink, source and count, most frequent first. */
export function summarise(lines, sources) {
  const counts = new Map()
  for (const line of lines) {
    if (!line.trim()) continue
    let report
    try {
      report = JSON.parse(line)
    } catch {
      continue
    }
    const key = `${sinkOf(report)}\t${sourceOf(report, sources)}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts]
    .map(([key, count]) => {
      const [sink, source] = key.split('\t')
      return { sink, source, count }
    })
    .sort(
      (a, b) =>
        b.count - a.count || a.sink.localeCompare(b.sink) || a.source.localeCompare(b.source),
    )
}

/** A plain-text table of the rows. */
export function table(rows) {
  const head = { sink: 'Sink', source: 'Source', count: 'Count' }
  const width = (k) => Math.max(...[head, ...rows].map((r) => String(r[k]).length))
  const [s, f] = [width('sink'), width('source')]
  const line = (r) => `${String(r.sink).padEnd(s)}  ${String(r.source).padEnd(f)}  ${r.count}`
  const total = rows.reduce((sum, r) => sum + r.count, 0)
  return [line(head), ...rows.map(line), `${total} reports`].join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [file, manifest = 'dist/.vite/manifest.json'] = process.argv.slice(2)
  if (!file) {
    console.error('Usage: node tools/tt-report-summary.mjs <report.jsonl> [manifest.json]')
    process.exit(2)
  }
  const sources = existsSync(manifest)
    ? manifestSources(JSON.parse(readFileSync(manifest, 'utf8')))
    : new Map()
  console.log(table(summarise(readFileSync(file, 'utf8').split('\n'), sources)))
}
