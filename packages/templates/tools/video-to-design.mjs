#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Design templates from video templates (docs/spec/template-semantics.md, Design templates from
 * video templates): each source's scenes at the moment their composition is complete, with
 * light entrances, as a Vertical Post or a YouTube Thumbnail, with its translation files and
 * a report (moments, left-out elements and pages, entrances, small texts, motion words,
 * likely duplicates, or why it was skipped).
 *
 *   node tools/video-to-design.mjs <source id…> [--out <dir>] [--report <file>]
 *
 * --out: where `templates/` and `translations/` are written (default: this package). An id
 * that exists here or there is never overwritten.
 */
import './lib/ts-imports.mjs'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const { NEARBY_CATEGORIES, convertTemplate, convertTranslation, likelyDuplicates } =
  await import('./video-to-design-core.mjs')
const { addMarks, decorationPictureMarks, serializeMarks } =
  await import('../scripts/partly-restylable.mjs')

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const out = resolve(opt('--out') ?? ROOT)
const reportFile = opt('--report')
const ids = args.map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
if (!ids.length) {
  console.error(
    'usage: node tools/video-to-design.mjs <source id…> [--out <dir>] [--report <file>]',
  )
  process.exit(2)
}

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const templatePath = (root, id) => join(root, 'templates', `${id}.json`)
const exists = (id) => existsSync(templatePath(ROOT, id)) || existsSync(templatePath(out, id))
/** a template file as the library writes it: two spaces, each i18n `source` on one line */
const templateText = (t) =>
  JSON.stringify(t, null, 2).replace(
    /"source": \{\n([^{}]*?)\n\s*\}/g,
    (_, body) =>
      `"source": {${body
        .split('\n')
        .map((l) => l.trim())
        .join('')}}`,
  ) + '\n'

const langs = readdirSync(join(ROOT, 'translations'), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)

// the Design templates a converted one may duplicate
const nearby = new Set(NEARBY_CATEGORIES)
const candidates = readdirSync(join(ROOT, 'templates'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => read(join(ROOT, 'templates', f)))
  .filter((t) => nearby.has(t.category))

const reports = []
/** @type {any[]} the templates written */
const converted = []
let failed = 0
for (const id of ids) {
  try {
    const source = read(templatePath(ROOT, id))
    const converted = convertTemplate(source, { exists })
    if (converted.skip) {
      reports.push(converted.report)
      console.log(`– ${id}: skipped, ${converted.skip}`)
      continue
    }
    const { template, keep, report } = converted
    mkdirSync(join(out, 'templates'), { recursive: true })
    writeFileSync(templatePath(out, template.id), templateText(template))
    converted.push(template)
    const translated = []
    for (const lang of langs) {
      const file = join(ROOT, 'translations', lang, `${id}.json`)
      if (!existsSync(file)) continue
      const tr = convertTranslation(read(file), { keep, scale: report.scale })
      mkdirSync(join(out, 'translations', lang), { recursive: true })
      writeFileSync(
        join(out, 'translations', lang, `${template.id}.json`),
        JSON.stringify(tr, null, 2) + '\n',
      )
      translated.push(lang)
    }
    const duplicates = likelyDuplicates(template, candidates)
    reports.push({ ...report, translated, duplicates })
    const dropped = report.pages.flatMap((p) => p.dropped)
    console.log(
      `✓ ${id} → ${template.id}: ${template.pages.length} page(s)` +
        (dropped.length ? `, left out ${dropped.join(', ')}` : '') +
        (report.droppedPages.length ? `, dropped page(s) ${report.droppedPages.join(', ')}` : '') +
        (report.small.length ? `, ${report.small.length} small text(s)` : '') +
        (duplicates.length
          ? `, likely duplicate of ${duplicates.map((d) => d.id).join(', ')}`
          : ''),
    )
  } catch (error) {
    failed++
    reports.push({ from: id, error: String(error?.message ?? error) })
    console.error(`✗ ${id}: ${error?.message ?? error}`)
  }
}
// a converted template with a painted frame, texture or ornament is partly restylable, as
// its source was (template-semantics.md, Visual styles)
if (out === ROOT && converted.length) {
  const marksFile = join(ROOT, 'partly-restylable.json')
  const exclusions = read(join(ROOT, 'assets', 'library-exclude.json'))
  const marks = decorationPictureMarks(converted, exclusions)
  const next = addMarks(read(marksFile), Object.entries(marks))
  if (next.added) writeFileSync(marksFile, serializeMarks(next.marks))
}
if (reportFile) writeFileSync(reportFile, JSON.stringify(reports, null, 2) + '\n')
if (failed) process.exit(1)
