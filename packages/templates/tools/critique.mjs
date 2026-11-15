#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Run the in-app design critic (`design_check`, docs/spec/agent-editors.md, Design critic)
 * over templates in a real browser: Pretext with the template's fonts and the pixels behind
 * text on pictures, as the app checks a design.
 *   node tools/critique.mjs <slug…> | --sample N  [--overlay dir] [--json file]
 * Prints the issue counts per check and severity and the noisiest templates.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT, inlineAssetsForRender, withRenderPage } from './lib/browser.mjs'

const args = process.argv.slice(2)
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const overlayDir = opt('--overlay')
const jsonOut = opt('--json')
const sample = opt('--sample')
let slugs = args.map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
if (sample) {
  const all = readdirSync(join(TEMPLATES_ROOT, 'templates'))
    .filter((f) => f.endsWith('.json'))
    .sort()
  const n = Number(sample)
  // a stable spread over the catalogue
  slugs = Array.from({ length: n }, (_, i) =>
    all[Math.floor((i * all.length) / n + 7) % all.length].replace(/\.json$/, ''),
  )
}
if (!slugs.length) {
  console.error('usage: node tools/critique.mjs <slug…> | --sample N [--overlay dir] [--json file]')
  process.exit(2)
}

const totals = {}
const per = []
const all = {}
await withRenderPage(async (page) => {
  page.setDefaultTimeout(120_000)
  for (const slug of slugs) {
    const t = inlineAssetsForRender(
      JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'templates', `${slug}.json`), 'utf8')),
    )
    const { output, images } = await page.evaluate(
      ([tpl, overlay]) => window.__critique(tpl, { overlay }),
      [t, !!overlayDir],
    )
    const result = JSON.parse(output)
    const issues = result.issues
    all[slug] = result
    let loud = 0
    for (const i of issues) {
      totals[i.check] ??= { error: 0, warn: 0, info: 0 }
      totals[i.check][i.severity]++
      if (i.severity !== 'info') loud++
    }
    per.push({ slug, loud, total: issues.length, more: result.truncated ?? '' })
    if (overlayDir && images.length) {
      mkdirSync(overlayDir, { recursive: true })
      images.forEach((img, k) =>
        writeFileSync(
          join(overlayDir, `${slug}-${k}.${img.mime === 'image/png' ? 'png' : 'jpg'}`),
          Buffer.from(img.base64, 'base64'),
        ),
      )
    }
    console.log(`${slug}: ${issues.length} issue(s), ${loud} error/warn ${result.truncated ?? ''}`)
  }
})
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(all, null, 1))
console.log(JSON.stringify(totals))
per.sort((a, b) => b.loud - a.loud)
console.log('noisiest:')
for (const p of per.slice(0, 10)) console.log(`  ${p.slug}  ${p.loud} error/warn, ${p.total} total`)
