// SPDX-License-Identifier: MIT
/**
 * Label website template bands and pages without reformatting the template JSON.
 *   node tools/infer-sections.mjs [slug…] [--write] [--report <dir>] [--dir <templates>]
 *   node tools/infer-sections.mjs apply <labels.jsonl>… [--dir <templates>]
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { SECTION_KINDS } from '../scripts/validate-rules.mjs'
import { applySectionLabels, inferSections, writeSections } from './infer-sections-core.mjs'

/** Read reviewer labels with their file and line number for any JSON syntax error. */
function readLabels(files) {
  return files.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line, index) => {
        if (!line.trim()) return []
        try {
          return [JSON.parse(line)]
        } catch (error) {
          throw new Error(`${file}:${index + 1}: ${error.message}`, { cause: error })
        }
      }),
  )
}

function writeReport(dir, summary, reports, pagesForAi) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`)
  const pages = [...pagesForAi].sort()
  writeFileSync(
    join(dir, 'ambiguous-pages-for-ai.txt'),
    pages.length ? `${pages.join('\n')}\n` : '',
  )
  for (const [name, rows] of Object.entries(reports)) {
    const lines = rows.map((row) => JSON.stringify(row))
    writeFileSync(join(dir, `${name}.jsonl`), lines.length ? `${lines.join('\n')}\n` : '')
  }
}

function run(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { write: { type: 'boolean' }, report: { type: 'string' }, dir: { type: 'string' } },
  })
  const dir = values.dir ?? join(import.meta.dirname, '..', 'templates')
  const fileOf = (slug) => join(dir, `${slug}.json`)
  const slugs = new Set(
    readdirSync(dir)
      .filter((file) => file.endsWith('.json'))
      .sort()
      .map((file) => file.slice(0, -5)),
  )
  if (positionals[0] === 'apply') {
    if (positionals.length === 1) throw new Error('apply needs one or more JSONL label files')
    const rows = readLabels(positionals.slice(1))
    const sources = new Map()
    for (const row of rows) {
      if (slugs.has(row?.t) && !sources.has(row.t))
        sources.set(row.t, readFileSync(fileOf(row.t), 'utf8'))
    }
    const changes = applySectionLabels(sources, rows)
    for (const [slug, out] of changes) writeFileSync(fileOf(slug), out)
    console.log(`${rows.length} labels, ${changes.size} templates changed`)
    return
  }

  const chosen = positionals.length ? new Set(positionals) : slugs
  const unknown = positionals.filter((slug) => !slugs.has(slug))
  if (unknown.length) throw new Error(`unknown templates: ${unknown.join(', ')}`)

  const kindCounts = () => Object.fromEntries(SECTION_KINDS.map((kind) => [kind, 0]))
  const summary = {
    websiteTemplates: 0,
    pages: 0,
    templatesWithChanges: 0,
    bandsKept: 0,
    bandsNewlyKinded: kindCounts(),
    featuresResplit: kindCounts(),
    disagreements: 0,
    ambiguousBands: 0,
    pageRolesChanged: {},
    ambiguousPages: 0,
    pagesForAi: 0,
    stagePagesSkipped: 0,
    legalTextRolesChanged: 0,
  }
  const ambiguousBands = []
  const ambiguousPages = []
  const disagreements = []
  const skippedStagePages = []
  for (const slug of chosen) {
    const file = fileOf(slug)
    const source = readFileSync(file, 'utf8')
    const template = JSON.parse(source)
    if (!template.category.startsWith('website')) continue
    const result = inferSections(template)
    summary.websiteTemplates++
    summary.pages += template.pages?.length ?? 0
    summary.bandsKept += result.bandsKept
    for (const kind of result.bandsNewlyKinded) summary.bandsNewlyKinded[kind]++
    for (const kind of result.featuresResplit) summary.featuresResplit[kind]++
    for (const { from, to } of result.pageRolesChanged) {
      const key = `${from}->${to}`
      summary.pageRolesChanged[key] = (summary.pageRolesChanged[key] ?? 0) + 1
    }
    summary.legalTextRolesChanged += result.edits.filter(
      ({ path, role }) => path && role === 'legal',
    ).length
    ambiguousBands.push(...result.ambiguousBands)
    ambiguousPages.push(...result.ambiguousPages)
    disagreements.push(...result.disagreements)
    skippedStagePages.push(...result.stagePagesSkipped)
    if (result.edits.length) {
      summary.templatesWithChanges++
      if (values.write) writeFileSync(file, writeSections(source, result.edits))
    }
  }
  summary.ambiguousBands = ambiguousBands.length
  summary.ambiguousPages = ambiguousPages.length
  const pagesForAi = new Set([...ambiguousBands, ...ambiguousPages].map(({ t, p }) => `${t}\t${p}`))
  summary.pagesForAi = pagesForAi.size
  summary.disagreements = disagreements.length
  summary.stagePagesSkipped = skippedStagePages.length
  console.log(JSON.stringify(summary, null, 2))
  if (values.report)
    writeReport(
      values.report,
      { ...summary, skippedStagePages },
      {
        'ambiguous-bands': ambiguousBands,
        'ambiguous-pages': ambiguousPages,
        disagreements,
      },
      pagesForAi,
    )
}

try {
  run(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
