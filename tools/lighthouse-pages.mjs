// SPDX-License-Identifier: Apache-2.0
// The release check "Lighthouse ≥ 95" (docs/spec/quality.md, Release checks; the lighthouse
// job of the Release suite (full), docs/testing/ci.md): Lighthouse on Home and on each
// editor's first open (`/#/new/<type>`), mobile and desktop, for performance,
// accessibility, best practices and SEO, each score the median of --runs runs. Prints a
// Markdown table and, with --out, keeps each JSON report; exits 1 when a median is under 95.
// --perf-report-only (the release suites during Alpha, owner 2026-11-22): performance is
// printed but never fails; accessibility, best practices and SEO still must reach 95. Beta
// drops the flag from .github/workflows/release-suite.yml to restore the performance gate.
// Needs a production preview (`bun run build:web`, then `vite preview`) and Chromium
// (CHROME_PATH, else Playwright's).
// usage: node tools/lighthouse-pages.mjs http://127.0.0.1:4174 [--out dir] [--only home,docs]
//   [--presets mobile,desktop] [--runs 3] [--pages name=/path,...] [--port 9333 (the
//   browser's debugging port)] [--perf-report-only]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homeCardRegistry } from '../apps/web/src/shell-registry.ts'
import { FEATURE_3D, FEATURE_SVG, FEATURE_VIDEO } from '../packages/platform/src/features.ts'

const SHIPPED = { '3d': FEATURE_3D, svg: FEATURE_SVG, video: FEATURE_VIDEO }

/** Home and the first open of each editor the default build ships (its Home card's own link) */
export const PAGES = [
  ['home', '/'],
  ...homeCardRegistry
    .filter((card) => !('feature' in card) || SHIPPED[card.feature])
    .map((card) => [card.id, `/#/new/${card.newTypes[0][0]}`]),
]
export const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo']
export const MINIMUM = 95
/** the categories --perf-report-only prints without failing (Alpha; Beta gates them again) */
export const REPORT_ONLY_IN_ALPHA = ['performance']

/** the categories whose median under 95 fails the check */
export function gated(perfReportOnly) {
  return perfReportOnly ? CATEGORIES.filter((c) => !REPORT_ONLY_IN_ALPHA.includes(c)) : CATEGORIES
}

/** a report's four scores out of 100 and the audits below 1 in the categories under 95 */
export function scores(report) {
  const out = {}
  const failing = []
  for (const name of CATEGORIES) {
    const category = report.categories?.[name]
    const score = typeof category?.score === 'number' ? Math.round(category.score * 100) : null
    out[name] = score
    if (score === null || score >= MINIMUM) continue
    for (const ref of category.auditRefs ?? []) {
      const audit = report.audits?.[ref.id]
      if (ref.weight > 0 && typeof audit?.score === 'number' && audit.score < 1)
        failing.push(`${name}: ${ref.id} (${audit.displayValue ?? audit.score})`)
    }
  }
  return { scores: out, failing }
}

/** the median of the scores a page's runs gave (a run without a score left out), or null */
export function median(values) {
  const known = values.filter((v) => typeof v === 'number').sort((a, b) => a - b)
  if (!known.length) return null
  const mid = known.length >> 1
  return known.length % 2 ? known[mid] : Math.round((known[mid - 1] + known[mid]) / 2)
}

/** each category's median over the runs' scores */
export function medianScores(runs) {
  return Object.fromEntries(CATEGORIES.map((c) => [c, median(runs.map((r) => r[c]))]))
}

/** `page preset category score` of every gated median under the minimum (or missing) */
export function below(rows, categories = CATEGORIES) {
  return rows.flatMap((r) =>
    categories
      .filter((c) => r.scores[c] === null || r.scores[c] < MINIMUM)
      .map((c) => `${r.page} ${r.preset} ${c} ${r.scores[c] ?? '?'}`),
  )
}

/** the --pages list: `name=/path,...` */
export function parsePages(text) {
  return text.split(',').map((entry) => {
    const [name, path] = entry.split('=')
    if (!name || !path?.startsWith('/'))
      throw new Error(`--pages takes name=/path,..., not ${entry}`)
    return [name, path]
  })
}

/** the Markdown table of `rows` ({ page, preset, scores }), with a note on the categories
 * that are reported but not gated */
export function table(rows, categories = CATEGORIES) {
  const head = ['Page', 'Preset', 'Performance', 'Accessibility', 'Best practices', 'SEO']
  const lines = [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`]
  for (const r of rows)
    lines.push(
      `| ${r.page} | ${r.preset} | ${CATEGORIES.map((c) => {
        const s = r.scores[c]
        return s === null ? '?' : s < MINIMUM ? `**${s}**` : String(s)
      }).join(' | ')} |`,
    )
  if (categories.includes('performance')) return lines.join('\n')
  return `${lines.join('\n')}\n\nPerformance is report-only during Alpha (owner, 2026-11-22); Beta restores the 95 gate.`
}

async function main() {
  const args = process.argv.slice(2)
  const base = (args.find((a) => !a.startsWith('--') && /^https?:/.test(a)) ?? '').replace(
    /\/$/,
    '',
  )
  if (!base) throw new Error('usage: node tools/lighthouse-pages.mjs <preview url> [--out dir]')
  const flag = (name) => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : undefined
  }
  const out = flag('--out')
  const only = flag('--only')?.split(',')
  const presets = flag('--presets')?.split(',') ?? ['mobile', 'desktop']
  const runs = Number(flag('--runs') ?? 1)
  const pages = flag('--pages') ? parsePages(flag('--pages')) : PAGES
  const categories = gated(args.includes('--perf-report-only'))
  if (out) mkdirSync(out, { recursive: true })
  const { default: lighthouse, desktopConfig } = await import('lighthouse')
  const { chromium } = await import('@playwright/test')
  const executablePath = process.env.CHROME_PATH ?? chromium.executablePath()
  const port = Number(flag('--port') ?? 9333)
  const rows = []
  for (const [page, path] of pages) {
    if (only && !only.includes(page)) continue
    for (const preset of presets) {
      const measured = []
      for (let n = 1; n <= runs; n++) {
        // a fresh browser each run: no cache, service worker or storage from the last page
        const chrome = await chromium.launch({
          executablePath,
          args: [`--remote-debugging-port=${port}`, '--headless=new', '--no-sandbox'],
        })
        try {
          const result = /** @type {{ lhr: unknown, report: string }} */ (
            await lighthouse(
              base + path,
              { port, onlyCategories: CATEGORIES, output: 'json', logLevel: 'error' },
              preset === 'desktop' ? desktopConfig : undefined,
            )
          )
          const name = runs > 1 ? `${page}-${preset}-${n}` : `${page}-${preset}`
          if (out) writeFileSync(join(out, `${name}.json`), result.report)
          const { scores: s, failing } = scores(result.lhr)
          measured.push(s)
          console.error(`${name}: ${JSON.stringify(s)}`)
          for (const f of failing) console.error(`  ${f}`)
        } finally {
          await chrome.close()
        }
      }
      rows.push({ page, preset, scores: medianScores(measured) })
    }
  }
  console.log(table(rows, categories))
  const failing = below(rows, categories)
  for (const line of failing) console.error(`under ${MINIMUM}: ${line}`)
  if (failing.length) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
