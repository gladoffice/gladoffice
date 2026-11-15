// SPDX-License-Identifier: Apache-2.0
// The release check "Lighthouse ≥ 95" (docs/spec/quality.md, Release checks): Lighthouse on
// Home and on each editor's first open (`/#/new/<type>`), mobile and desktop, for
// performance, accessibility, best practices and SEO. Prints a Markdown table and, with
// --out, keeps each JSON report. Needs a production preview (`bun run build:web`, then
// `vite preview`) and Chromium (CHROME_PATH, else Playwright's).
// usage: node tools/lighthouse-pages.mjs http://127.0.0.1:4174 [--out dir] [--only home,docs]
//   [--presets mobile,desktop] [--port 9333 (the browser's debugging port)]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PAGES = [
  ['home', '/'],
  ['docs', '/#/new/doc'],
  ['sheets', '/#/new/sheet'],
  ['slides', '/#/new/slides'],
  ['pdf', '/#/new/pdf'],
  ['design', '/#/new/design'],
  ['website', '/#/new/site'],
  ['code', '/#/new/text'],
  ['music', '/#/new/music'],
]
export const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo']
export const MINIMUM = 95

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

/** the Markdown table of `rows` ({ page, preset, scores }) */
export function table(rows) {
  const head = ['Page', 'Preset', 'Performance', 'Accessibility', 'Best practices', 'SEO']
  const lines = [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`]
  for (const r of rows)
    lines.push(
      `| ${r.page} | ${r.preset} | ${CATEGORIES.map((c) => {
        const s = r.scores[c]
        return s === null ? '?' : s < MINIMUM ? `**${s}**` : String(s)
      }).join(' | ')} |`,
    )
  return lines.join('\n')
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
  if (out) mkdirSync(out, { recursive: true })
  const { default: lighthouse, desktopConfig } = await import('lighthouse')
  const { chromium } = await import('@playwright/test')
  const executablePath = process.env.CHROME_PATH ?? chromium.executablePath()
  const port = Number(flag('--port') ?? 9333)
  const rows = []
  for (const [page, path] of PAGES) {
    if (only && !only.includes(page)) continue
    for (const preset of presets) {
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
        const report = result.lhr
        if (out) writeFileSync(join(out, `${page}-${preset}.json`), result.report)
        const { scores: s, failing } = scores(report)
        rows.push({ page, preset, scores: s })
        console.error(`${page} ${preset}: ${JSON.stringify(s)}`)
        for (const f of failing) console.error(`  ${f}`)
      } finally {
        await chrome.close()
      }
    }
  }
  console.log(table(rows))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
