#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * A text never covers the text above it (docs/spec/auto-layout.md, No negative text gaps).
 * Each website and app template with a text pulled up into the text above it (a negative top
 * margin in an auto-layout column) is drawn in the artboard harness at its design width with
 * its real fonts; where the two texts' ink meets, the lower text's top margin becomes the one
 * that puts the designer's own ink gap between them (tools/no-negative-text-gap-core.mjs).
 * Only `layout.margin.t` changes (on the desktop, and at a breakpoint that carried the old
 * value); run tools/settle-geometry.mjs on the changed templates afterwards. With --write the
 * pairs left as they are go into scripts/text-gaps-measured.json, which the validator reads.
 *
 *   node tools/no-negative-text-gap.mjs [id…] [--write] [--report out.jsonl]
 * Without ids: every website and app template with such a margin. Without --write it only reports.
 */
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT, withRenderPage } from './lib/browser.mjs'
import { setAt } from './lib/json-text-edit.mjs'
import { fixEdits, gapPlan, pairKey, textPairs } from './no-negative-text-gap-core.mjs'

const args = process.argv.slice(2)
const flag = (k) => {
  const i = args.indexOf(k)
  return i >= 0 && !!args.splice(i, 1)
}
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const write = flag('--write')
const report = opt('--report')
const DIR = join(TEMPLATES_ROOT, 'templates')
/** the pulled-up pairs measured apart, per template (the validator reads it) */
const RECORD = join(TEMPLATES_ROOT, 'scripts', 'text-gaps-measured.json')
const record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : {}

const ids = args.length
  ? args.map((a) => a.replace(/\.json$/, ''))
  : readdirSync(DIR)
      .filter((f) => /^(website|mobile-app)-.*\.json$/.test(f))
      .map((f) => f.replace(/\.json$/, ''))

let fixed = 0
let kept = 0
let files = 0
await withRenderPage(async (page) => {
  await page.setViewportSize({ width: 1600, height: 1000 })
  for (const id of ids) {
    const file = join(DIR, `${id}.json`)
    const text = readFileSync(file, 'utf8')
    const t = JSON.parse(text)
    const pairs = textPairs(t)
    if (!pairs.some((p) => p.margin < 0)) {
      delete record[id]
      continue
    }
    // every page with a pair, for its own pulled-up texts and its designed gaps
    const inks = {}
    for (const pi of new Set(pairs.map((p) => p.page))) {
      const drawn = await page.evaluate(
        async ({ tpl, pi }) => {
          await window.__renderPage(tpl, pi)
          return window.__inkBoxes()
        },
        { tpl: t, pi },
      )
      inks[pi] = Object.fromEntries(Object.entries(drawn).map(([k, v]) => [k, v.lines]))
    }
    const plan = gapPlan(t, inks)
    const keys = plan.kept.map((k) => pairKey(t, k.pair)).sort()
    if (keys.length) record[id] = keys
    else delete record[id]
    kept += plan.kept.length
    fixed += plan.fixes.length
    if (plan.fixes.length) {
      files++
      if (write) {
        let out = text
        for (const f of plan.fixes)
          for (const [path, value] of fixEdits(f)) out = setAt(out, path, value)
        writeFileSync(file, out)
      }
    }
    const row = {
      id,
      fixes: plan.fixes.map((f) => ({
        page: f.pair.page,
        prev: f.pair.prev.id,
        id: f.pair.el.id,
        inkGap: f.inkGap,
        target: f.target,
        from: f.from,
        to: f.to,
        source: f.source,
      })),
      kept: plan.kept.map((k) => ({
        page: k.pair.page,
        prev: k.pair.prev.id,
        id: k.pair.el.id,
        margin: k.pair.margin,
        inkGap: k.inkGap,
        why: k.why,
      })),
    }
    if (report) appendFileSync(report, `${JSON.stringify(row)}\n`)
    if (row.fixes.length)
      console.log(
        JSON.stringify(row.fixes.map((f) => [id, f.prev, f.id, f.inkGap, f.from, f.to, f.source])),
      )
  }
})
if (write)
  writeFileSync(
    RECORD,
    `${JSON.stringify(Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b))), null, 2)}\n`,
  )
console.error(
  `${fixed} texts ${write ? 'fixed' : 'to fix'} in ${files} templates; ${kept} negative margins left (ink apart, side by side, a shadow or a backdrop glyph)`,
)
