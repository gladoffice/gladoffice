// SPDX-License-Identifier: MIT
// Migrates website and app templates to auto layout (docs/spec/auto-layout.md, Converter):
// each template is converted in the artboard harness, where texts are measured as drawn.
// A template whose conversion leaves reading text in scaled art, or moves its desktop more
// than --max-drift px, is left as it is and listed for a hand pass.
//
// usage: node tools/to-auto-layout.mjs [--write] [--category website|mobile-app|all]
//        [--only slug,slug] [--max-drift 16] [--report tools/auto-layout.json]
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { TEMPLATES_ROOT, withRenderPage } from './lib/browser.mjs'

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : fallback
}
const write = args.includes('--write')
const category = flag('--category', 'all')
const only = flag('--only', '')
const maxDrift = Number(flag('--max-drift', '16'))
const report = flag('--report', join(TEMPLATES_ROOT, 'tools', 'auto-layout.json'))
const DIR = join(TEMPLATES_ROOT, 'templates')

const wanted = (t) =>
  (category === 'all' ? ['website', 'mobile-app'] : [category]).includes(t.category) &&
  !t.pages.some((p) => p.autoLayout)
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .filter((f) => !only || only.split(',').includes(f.replace(/\.json$/, '')))

const rows = []
await withRenderPage(async (page) => {
  for (const f of files) {
    const t = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
    if (!wanted(t)) continue
    const kind = t.category === 'mobile-app' ? 'app' : 'site'
    const rtl = ['ar', 'he', 'fa', 'ur'].includes(t.lang)
    let out
    try {
      out = await page.evaluate(([t, o]) => window.__convertSite(t, o), [t, { rtl, kind }])
    } catch (e) {
      rows.push({
        id: t.id,
        migrated: false,
        reason: `failed: ${String(/** @type {Error} */ (e).message).slice(0, 160)}`,
      })
      continue
    }
    const stuck = out.report.reduce((a, r) => a + r.stuck, 0)
    const drift = Math.max(...out.report.map((r) => r.drift))
    const reason = stuck
      ? `${stuck} reading texts in scaled art`
      : drift > maxDrift
        ? `desktop moved ${drift} px`
        : ''
    rows.push({
      id: t.id,
      migrated: !reason && write,
      ...(reason ? { reason } : {}),
      drift,
      stuck,
      // what moved most and what stayed in art, per page, for the hand pass
      pages: out.report
        .filter((r) => r.drift > maxDrift || r.stuck)
        .map((r) => ({ page: r.page, moved: r.moved, stuck: r.stuckIds })),
    })
    if (reason || !write) continue
    // the converted pages; everything else of the template as it was
    const next = {
      ...t,
      pages: out.doc.pages.map((p, i) => ({ ...p, height: p.height ?? t.pages[i].height })),
    }
    writeFileSync(join(DIR, f), `${JSON.stringify(next, null, 2)}\n`)
  }
})

mkdirSync(dirname(report), { recursive: true })
writeFileSync(report, `${JSON.stringify(rows, null, 1)}\n`)
const done = rows.filter((r) => !r.reason).length
console.log(
  `${rows.length} templates: ${done} convert cleanly${write ? ' (written)' : ''}, ${rows.length - done} for a hand pass (${report})`,
)
