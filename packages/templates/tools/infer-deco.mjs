#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Propose decoration kinds for templates (docs/spec/template-semantics.md, Decoration
 * inference) from their geometry, fills, picture words and page order. Kinds an author
 * set are kept.
 *
 *   node tools/infer-deco.mjs [slug…] [--category poster] [--write] [--report] [--show]
 *        [--unsure <file>] [--decisions <file>] [--authored <directory>]
 *
 * --write     writes the confident (or decided) kinds into templates/<slug>.json
 * --decisions <file>  reviewed kinds: { "<template>/<page>/<element>": "<deco>[/<kind>]" | null }
 * --unsure <file>     writes the unsure proposals as JSON lines, for review
 * --authored <directory> refreshes inferred kinds, keeping the kinds in matching source
 *                     templates from before automatic annotation (only kinds change)
 * --report    prints coverage by category: decoration elements with a kind, and the kinds
 * --show      prints each element's proposal
 * Check the result with `node tools/render.mjs <slug> --deco`.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { DECO_CONFIDENT, inferTemplateDeco } from './infer-deco-core.mjs'
import { planDeco, writeDeco } from './infer-deco-write.mjs'

const TEMPLATES_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const args = process.argv.slice(2)
const flag = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? !!args.splice(i, 1) : false
}
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const write = flag('--write')
const report = flag('--report')
const show = flag('--show')
const category = opt('--category')
const authored = opt('--authored')
const unsureFile = opt('--unsure')
const decisionsFile = opt('--decisions')
const decisions = decisionsFile ? JSON.parse(readFileSync(decisionsFile, 'utf8')) : {}
const dir = join(TEMPLATES_ROOT, 'templates')
const only = args.map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .filter((f) => !only.length || only.includes(f.replace(/\.json$/, '')))
  .sort()

if (authored) {
  const missing = files.filter((f) => !existsSync(join(authored, f)))
  if (missing.length)
    throw new Error(`Authored source is missing ${missing.length} template(s): ${missing[0]}`)
}

const manifest = JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'assets', 'manifest.json'), 'utf8'))
const asset = (src) =>
  typeof src === 'string' && src.startsWith('asset:') ? manifest.assets[src.slice(6)] : undefined

/** the template without its decoration kinds, to check that only those changed */
const withoutDeco = (t) =>
  JSON.parse(JSON.stringify(t, (k, v) => (k === 'deco' || k === 'ornamentKind' ? undefined : v)))

const stats = new Map()
const unsure = []
let written = 0
for (const f of files) {
  const path = join(dir, f)
  const text = readFileSync(path, 'utf8')
  const t = JSON.parse(text)
  if (category && t.category !== category) continue
  const source = authored ? JSON.parse(readFileSync(join(authored, f), 'utf8')) : undefined
  const plan = planDeco(t, { asset, decisions, authored: source })
  const out = writeDeco(text, plan)
  const result = JSON.parse(out)
  if (!isDeepStrictEqual(withoutDeco(result), withoutDeco(t)))
    throw new Error(`${f}: writing decoration kinds changed more than the kinds`)
  if (write && out !== text) {
    writeFileSync(path, out)
    written++
  }
  const proposals = inferTemplateDeco(result, asset)
  for (const { index, elements } of proposals) {
    const page = result.pages[index]
    for (const [id, r] of elements) {
      const key = `${t.id}/${page.id}/${id}`
      if (r.confidence < DECO_CONFIDENT && !(key in decisions))
        unsure.push({ key, template: t.id, page: index + 1, id, ...r })
    }
  }
  if (show) {
    console.log(`\n${t.id} (${t.category})`)
    for (const { index, elements } of inferTemplateDeco(t, asset)) {
      console.log(`  page ${index + 1}`)
      for (const [id, r] of elements)
        console.log(
          `    ${r.deco ? `${r.deco}${r.ornamentKind ? `/${r.ornamentKind}` : ''}` : '-'}${r.confidence < DECO_CONFIDENT ? '?' : ''}  ${id}  (${r.reason})`,
        )
    }
  }
  if (report) {
    const s = stats.get(t.category) ?? { decoration: 0, kinds: 0, byKind: {}, left: {} }
    stats.set(t.category, s)
    for (const [index, page] of result.pages.entries()) {
      const reasons = proposals[index].elements
      const visit = (els, covered) => {
        for (const el of els) {
          if (!el.role) {
            s.decoration++
            if (el.deco || covered) {
              s.kinds++
              if (el.deco) {
                const k = el.deco + (el.ornamentKind ? `/${el.ornamentKind}` : '')
                s.byKind[k] = (s.byKind[k] ?? 0) + 1
              }
            } else {
              const why = reasons.get(el.id)?.reason ?? 'not looked at'
              s.left[why] = (s.left[why] ?? 0) + 1
            }
          }
          if (el.type === 'group') visit(el.children, covered || !!el.deco)
        }
      }
      visit(page.elements, false)
    }
  }
}
if (write) console.log(`decoration kinds written to ${written} template(s)`)
if (unsureFile) {
  writeFileSync(unsureFile, unsure.map((u) => JSON.stringify(u)).join('\n') + '\n')
  console.log(`${unsure.length} unsure element(s) written to ${unsureFile}`)
}
if (report) {
  const pct = (a, b) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`
  const total = { decoration: 0, kinds: 0, byKind: {}, left: {} }
  console.log(
    'category'.padEnd(18) + 'no role'.padStart(9) + 'kind'.padStart(9) + 'cover'.padStart(8),
  )
  for (const [c, s] of [...stats].sort()) {
    total.decoration += s.decoration
    total.kinds += s.kinds
    for (const k of ['byKind', 'left'])
      for (const [x, v] of Object.entries(s[k])) total[k][x] = (total[k][x] ?? 0) + v
    console.log(
      c.padEnd(18) +
        String(s.decoration).padStart(9) +
        String(s.kinds).padStart(9) +
        pct(s.kinds, s.decoration).padStart(8),
    )
  }
  console.log(
    'all'.padEnd(18) +
      String(total.decoration).padStart(9) +
      String(total.kinds).padStart(9) +
      pct(total.kinds, total.decoration).padStart(8),
  )
  const top = (o) =>
    Object.entries(o)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')
  console.log(`\nkinds: ${top(total.byKind)}\nwithout a kind: ${top(total.left)}`)
}
