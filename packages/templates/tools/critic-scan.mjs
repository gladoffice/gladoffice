#!/usr/bin/env bun
// SPDX-License-Identifier: MIT
/**
 * Scan every template with the design critic as `gladoffice design check` runs it
 * (docs/spec/agent-editors.md, Design critic): text measured with the GladOffice fonts'
 * advances, no pixels behind text, no model calls. Writes every finding as JSON and a short Markdown summary.
 *   bun tools/critic-scan.mjs [--out dir] [--workers n] [--langs es,fr,…] [--limit n]
 * --langs adds the stored translations (en, es, fr, ja, ko, zh; zh-TW is generated and
 * left out). TEMPLATES_DIR points at another packages/templates (read-only).
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const ROOT = resolve(process.env.TEMPLATES_DIR ?? join(here, '..'))
const NEW_CHECKS = ['crossing', 'leftover', 'hollow-box']

const args = process.argv.slice(2)
const opt = (k, d) => {
  const i = args.indexOf(k)
  return i >= 0 ? args[i + 1] : d
}
const out = resolve(opt('--out', join(here, '..', '..', '..', '..', 'tmp', 'template-scan')))
const workers = Number(opt('--workers', '3'))
const langs = (opt('--langs', '') || '').split(',').filter(Boolean)
const limit = Number(opt('--limit', '0'))
const shard = opt('--shard')

function ids() {
  const all = readdirSync(join(ROOT, 'templates'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
    .sort()
  return limit ? all.slice(0, limit) : all
}

/** one worker: its share of the templates, one JSON line per template and language */
async function scanShard(k, n, file) {
  const { critiqueDesign } = await import('../../artboard/src/agent/critic.ts')
  const { fontLayouter } = await import('gladoffice/src/formats/font-layouter.ts')
  const layouter = await fontLayouter(join(here, '..', '..', 'fonts', 'hosted'))
  const { docKindFor } = await import('../../artboard/src/utils/pages.ts')
  const { applyTranslation } = await import('../scripts/translations-core.mjs')
  const { readFamilies } = await import('../scripts/build-translations.mjs')
  const lines = []
  const list = ids().filter((_, i) => i % n === k)
  for (const id of list) {
    const t = JSON.parse(readFileSync(join(ROOT, 'templates', `${id}.json`), 'utf8'))
    const variants = [['source', t]]
    for (const lang of langs) {
      const path = join(ROOT, 'translations', lang, `${id}.json`)
      if (!existsSync(path)) continue
      try {
        variants.push([
          lang,
          applyTranslation(
            structuredClone(t),
            JSON.parse(readFileSync(path, 'utf8')),
            lang,
            readFamilies(),
          ),
        ])
      } catch (err) {
        lines.push(
          JSON.stringify({
            id,
            lang,
            failed: `translation: ${/** @type {Error} */ (err).message}`,
          }),
        )
      }
    }
    for (const [lang, tpl] of variants) {
      const doc = { ...tpl, kind: tpl.kind ?? docKindFor(tpl.category) }
      let issues
      try {
        issues = critiqueDesign(doc, { layouter, estimate: true })
      } catch (err) {
        lines.push(JSON.stringify({ id, lang, failed: /** @type {Error} */ (err).message }))
        continue
      }
      lines.push(
        JSON.stringify({
          id,
          lang,
          category: t.category,
          pages: doc.pages.length,
          issues: issues.map((i) => ({
            check: i.check,
            severity: i.severity,
            page: i.page,
            ids: i.ids,
            box: i.box.map((v) => Math.round(v)),
            message: i.message,
          })),
        }),
      )
    }
  }
  writeFileSync(file, lines.join('\n') + '\n')
}

if (shard) {
  const [k, n] = shard.split('/').map(Number)
  await scanShard(k, n, opt('--part'))
  process.exit(0)
}

// ── the coordinator: shards in child processes, then the summary
mkdirSync(out, { recursive: true })
const started = Date.now()
const parts = Array.from({ length: workers }, (_, k) => join(out, `part-${k}.jsonl`))
await Promise.all(
  parts.map(
    (part, k) =>
      /** @type {Promise<void>} */ (
        new Promise((ok, fail) => {
          const child = spawn(
            process.execPath,
            [fileURLToPath(import.meta.url), ...args, '--shard', `${k}/${workers}`, '--part', part],
            { stdio: 'inherit' },
          )
          child.on('exit', (code) => (code ? fail(new Error(`worker ${k} exited ${code}`)) : ok()))
        })
      ),
  ),
)
const seconds = (Date.now() - started) / 1000
const rows = parts.flatMap((p) =>
  readFileSync(p, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l)),
)
rows.sort((a, b) => a.id.localeCompare(b.id) || a.lang.localeCompare(b.lang))
writeFileSync(join(out, 'results.json'), JSON.stringify({ seconds, workers, langs, rows }))

const scanned = rows.filter((r) => !r.failed)
const failed = rows.filter((r) => r.failed)
const by = {}
const forCheck = (c) =>
  (by[c] ??= { error: 0, warn: 0, info: 0, templates: new Set(), pages: new Set(), cats: {} })
for (const r of scanned)
  for (const i of r.issues) {
    const s = forCheck(i.check)
    s[i.severity]++
    if (i.severity === 'info') continue
    s.templates.add(`${r.id}|${r.lang}`)
    s.pages.add(`${r.id}|${r.lang}|${i.page}`)
    s.cats[r.category] ??= new Set()
    s.cats[r.category].add(`${r.id}|${r.lang}`)
  }
const pageCount = scanned.reduce((n, r) => n + r.pages, 0)
const md = []
md.push('# Template critic scan', '')
md.push(
  `${new Set(scanned.map((r) => r.id)).size} templates, ${scanned.length} documents (languages: source${langs.length ? `, ${langs.join(', ')}` : ''}), ${pageCount} pages; ${failed.length} failed. ${seconds.toFixed(0)} s with ${workers} workers.`,
  '',
  'Measured as `gladoffice design check` measures: per-script text estimates and no pixels behind text, so text-on-picture ground, stretched and upscaled pictures (asset: sources) are not measured.',
  '',
)
md.push(
  '## Per check',
  '',
  '| check | errors | warnings | info | templates | pages |',
  '|---|---:|---:|---:|---:|---:|',
)
const checks = Object.keys(by).sort((a, b) => by[b].error + by[b].warn - (by[a].error + by[a].warn))
for (const c of checks)
  md.push(
    `| ${c}${NEW_CHECKS.includes(c) ? ' (new)' : ''} | ${by[c].error} | ${by[c].warn} | ${by[c].info} | ${by[c].templates.size} | ${by[c].pages.size} |`,
  )
md.push('', 'Templates and pages count errors and warnings only.', '')

// what the new checks caught: crossings by kind, leftovers by the words matched
const tally = (check, keyOf) => {
  const n = {}
  for (const r of scanned)
    for (const i of r.issues)
      if (i.check === check) n[keyOf(i.message)] = (n[keyOf(i.message)] ?? 0) + 1
  return Object.entries(n).sort((a, b) => b[1] - a[1])
}
const crossingKind = (m) =>
  `${/the outline of/.test(m) ? 'outline' : / line /.test(m) ? (/(dashed|dotted)[^"]* line /.test(m) ? 'dashed line' : 'line') : 'filled shape'} ${/ crosses /.test(m) ? 'over' : 'behind'} text`
md.push('## Crossing by kind', '')
for (const [k, n] of tally('crossing', crossingKind)) md.push(`- ${k}: ${n}`)
md.push('', '## Leftover by matched words', '')
for (const [k, n] of tally('leftover', (m) =>
  (/contains "([^"]*)"/.exec(m)?.[1] ?? '?').toLowerCase(),
))
  md.push(`- "${k}": ${n}`)
md.push('')

const cats = [...new Set(scanned.map((r) => r.category))].sort()
const docsIn = Object.fromEntries(
  cats.map((c) => [c, scanned.filter((r) => r.category === c).length]),
)
md.push(
  '## Templates affected, by category',
  '',
  `| category (documents) | ${checks.join(' | ')} |`,
  `|---|${checks.map(() => '---:').join('|')}|`,
)
for (const cat of cats)
  md.push(
    `| ${cat} (${docsIn[cat]}) | ${checks.map((c) => by[c].cats[cat]?.size ?? 0).join(' | ')} |`,
  )
md.push('')

const worst = scanned
  .map((r) => ({
    r,
    e: r.issues.filter((i) => i.severity === 'error').length,
    w: r.issues.filter((i) => i.severity === 'warn').length,
  }))
  .sort((a, b) => b.e - a.e || b.w - a.w)
  .slice(0, 20)
md.push(
  '## The 20 worst',
  '',
  '| template | lang | category | pages | errors | warnings | top checks |',
  '|---|---|---|---:|---:|---:|---|',
)
for (const { r, e, w } of worst) {
  const n = {}
  for (const i of r.issues) if (i.severity !== 'info') n[i.check] = (n[i.check] ?? 0) + 1
  const top = Object.entries(n)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([c, k]) => `${c} ${k}`)
    .join(', ')
  md.push(`| ${r.id} | ${r.lang} | ${r.category} | ${r.pages} | ${e} | ${w} | ${top} |`)
}
md.push('')

// examples spread over the catalogue: every n-th finding, one per template
for (const check of NEW_CHECKS) {
  const found = scanned.flatMap((r) =>
    r.issues.filter((i) => i.check === check).map((i) => ({ r, i })),
  )
  const seen = new Set()
  const picks = []
  const step = Math.max(1, Math.floor(found.length / 10))
  for (let k = 0; k < found.length && picks.length < 10; k += step) {
    let j = k
    while (j < found.length && seen.has(found[j].r.id)) j++
    if (j >= found.length) break
    seen.add(found[j].r.id)
    picks.push(found[j])
  }
  md.push(`## Examples: ${check} (${found.length} findings)`, '')
  for (const { r, i } of picks)
    md.push(
      `- ${r.id} (${r.lang}) page ${i.page + 1}, ${i.severity}, box [${i.box.join(', ')}]: ${i.message.replace(/\|/g, '/')}`,
    )
  md.push('')
}
if (failed.length) {
  md.push('## Failed', '')
  for (const f of failed.slice(0, 20)) md.push(`- ${f.id} (${f.lang}): ${f.failed}`)
  md.push('')
}
writeFileSync(join(out, 'summary.md'), md.join('\n'))
console.log(
  `${scanned.length} documents, ${pageCount} pages in ${seconds.toFixed(0)} s; ${join(out, 'summary.md')}`,
)
