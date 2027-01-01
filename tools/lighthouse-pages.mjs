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
//   browser's debugging port)] [--perf-report-only] [--lcp]
// --lcp (the Lighthouse LCP check before a formal release, owner 2026-11-26; docs/RELEASE.md,
// tools/release-lcp-check.mjs): also prints each page's median LCP, TBT and CLS as docs/perf.md's
// table and exits 1 when a mobile median LCP is over LCP_TARGET (3.0 s in Alpha).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homeCardRegistry } from '../apps/web/src/shell-registry.ts'
import { FEATURE_3D, FEATURE_SVG, FEATURE_VIDEO } from '../packages/platform/src/features.ts'
import { MEASURED_DAY } from '../packages/templates/scripts/shelf-core.mjs'

const SHIPPED = { '3d': FEATURE_3D, svg: FEATURE_SVG, video: FEATURE_VIDEO }

/** Home and the first open of each editor the default build ships (its Home card's own link) */
export const PAGES = [
  ['home', '/'],
  ...homeCardRegistry
    .filter((card) => !('feature' in card) || SHIPPED[card.feature])
    .map((card) => [card.id, `/#/new/${card.newTypes[0][0]}`]),
]

/** runs in the page before its scripts: the clock starts at `day` (ms) and goes on from there, as
 * Home's template strip changes daily (docs/spec/shell.md, Home strip) */
export function startOn(day) {
  const Real = Date
  const shift = day - Real.now()
  globalThis.Date = /** @type {DateConstructor} */ (
    class extends Real {
      constructor(/** @type {any[]} */ ...args) {
        super(.../** @type {[number]} */ (args.length ? args : [Real.now() + shift]))
      }
      static now() {
        return Real.now() + shift
      }
    }
  )
}

export const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo']
export const MINIMUM = 95
/** the LCP check's target: the median mobile LCP of every page, in seconds (owner, 2026-11-26).
 * 3.0 s for Alpha (owner, 2026-12-14): Lighthouse's simulated LCP counts the initial scripts that
 * end before the first paint (docs/perf.md, Heading in the HTML) */
export const LCP_TARGET = 3.0
/** the categories --perf-report-only prints without failing (Alpha; Beta gates them again) */
export const REPORT_ONLY_IN_ALPHA = ['performance']

/** the categories whose median under 95 fails the check */
export function gated(perfReportOnly) {
  return perfReportOnly ? CATEGORIES.filter((c) => !REPORT_ONLY_IN_ALPHA.includes(c)) : CATEGORIES
}

/** a report's four scores out of 100 and the audits below 1 in the categories under 95 */
export function scores(report) {
  const out = {}
  const failing = report.runtimeError
    ? [`the page did not load: ${report.runtimeError.message}`]
    : []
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

/** the median of the values a page's runs gave (a run without one left out), or null; `round`
 * is applied to the mean of the two middle values of an even count (whole scores by default) */
export function median(values, round = Math.round) {
  const known = values.filter((v) => typeof v === 'number').sort((a, b) => a - b)
  if (!known.length) return null
  const mid = known.length >> 1
  return known.length % 2 ? known[mid] : round((known[mid - 1] + known[mid]) / 2)
}

/** a report's LCP in seconds, TBT in milliseconds and CLS (null when the audit is missing) */
export function metrics(report) {
  const value = (id) => report.audits?.[id]?.numericValue ?? null
  const lcp = value('largest-contentful-paint')
  return {
    lcp: lcp === null ? null : lcp / 1000,
    tbt: value('total-blocking-time'),
    cls: value('cumulative-layout-shift'),
  }
}

/** each metric's median over the runs, not rounded */
export function medianMetrics(runs) {
  const exact = (x) => x
  return Object.fromEntries(
    ['lcp', 'tbt', 'cls'].map((m) => [
      m,
      median(
        runs.map((r) => r[m]),
        exact,
      ),
    ]),
  )
}

/** a mobile LCP over the target, as the table shows it (two decimals) */
const over = (lcp, target) => lcp === null || Math.round(lcp * 100) / 100 > target

/** `page lcp` of every page whose median mobile LCP is over `target` seconds (or missing) */
export function overTarget(rows, target = LCP_TARGET) {
  return rows
    .filter((r) => r.preset === 'mobile' && over(r.metrics.lcp, target))
    .map((r) => `${r.page} ${r.metrics.lcp === null ? '?' : r.metrics.lcp.toFixed(2)}`)
}

/** docs/perf.md's table of a Lighthouse LCP check: a row per page, both presets, a mobile LCP
 * over the target in bold; `-` for a preset that was not measured */
export function lcpTable(rows, target = LCP_TARGET) {
  const head = [
    'Page',
    'Mobile LCP (s)',
    'Mobile TBT (ms)',
    'CLS (mobile)',
    'Mobile score',
    'Desktop LCP (s)',
    'Desktop score',
  ]
  const lines = [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`]
  const pages = [...new Set(rows.map((r) => r.page))]
  const seconds = (m) => (m.lcp === null ? '?' : m.lcp.toFixed(2))
  const score = (r) => r.scores.performance ?? '?'
  for (const page of pages) {
    const mobile = rows.find((r) => r.page === page && r.preset === 'mobile')
    const desktop = rows.find((r) => r.page === page && r.preset === 'desktop')
    const lcp =
      mobile &&
      (over(mobile.metrics.lcp, target)
        ? `**${seconds(mobile.metrics)}**`
        : seconds(mobile.metrics))
    const cells = mobile
      ? [
          lcp,
          mobile.metrics.tbt === null ? '?' : Math.round(mobile.metrics.tbt),
          mobile.metrics.cls === null ? '?' : mobile.metrics.cls.toFixed(3),
          score(mobile),
        ]
      : ['-', '-', '-', '-']
    cells.push(...(desktop ? [seconds(desktop.metrics), score(desktop)] : ['-', '-']))
    lines.push(`| ${page} | ${cells.join(' | ')} |`)
  }
  return lines.join('\n')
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
  const lcpCheck = args.includes('--lcp')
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
      const timed = []
      for (let n = 1; n <= runs; n++) {
        // a fresh browser each run: no cache, service worker or storage from the last page. Its
        // own context, so that the init script reaches the tab Lighthouse opens
        const chrome = await chromium.launchPersistentContext('', {
          executablePath,
          viewport: null,
          args: [`--remote-debugging-port=${port}`, '--headless=new', '--no-sandbox'],
        })
        try {
          await chrome.addInitScript(startOn, Date.parse(MEASURED_DAY))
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
          const m = metrics(result.lhr)
          timed.push(m)
          console.error(`${name}: ${JSON.stringify(s)}${lcpCheck ? ` ${JSON.stringify(m)}` : ''}`)
          for (const f of failing) console.error(`  ${f}`)
        } finally {
          await chrome.close()
        }
      }
      rows.push({ page, preset, scores: medianScores(measured), metrics: medianMetrics(timed) })
    }
  }
  console.log(table(rows, categories))
  const failing = below(rows, categories)
  for (const line of failing) console.error(`under ${MINIMUM}: ${line}`)
  if (failing.length) process.exitCode = 1
  if (lcpCheck) {
    console.log(`\n${lcpTable(rows)}`)
    const slow = overTarget(rows)
    if (slow.length) process.exitCode = 1
    for (const line of slow) console.error(`mobile LCP over ${LCP_TARGET.toFixed(1)} s: ${line}`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
