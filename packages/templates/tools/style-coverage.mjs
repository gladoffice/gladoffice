#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * How many templates each style of the picker has (docs/spec/template-semantics.md, Styles
 * and looks): writes reports/style-coverage.json and prints a summary.
 *   node tools/style-coverage.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * `templates`: `{ category, styles }`; `styles`: `{ id, en, category }` (category
 * `<level-1>/<level-2>`); `taxonomy`: stylepick's categories (`{ id, name: { en }, children }`).
 * Every style, also those without templates, with `templates` (how many list it) and
 * `first` (how many list it first); per level-2 category its styles and how many have one.
 */
export function styleCoverage(templates, styles, taxonomy) {
  const rows = new Map(styles.map((s) => [s.id, { ...s, templates: 0, first: 0 }]))
  for (const t of templates)
    for (const [i, id] of (t.styles ?? []).entries()) {
      const row = rows.get(id)
      if (!row) continue
      row.templates++
      if (i === 0) row.first++
    }
  const list = [...rows.values()].sort(
    (a, b) => b.templates - a.templates || (a.id < b.id ? -1 : 1),
  )
  const atLeast = (n) => list.filter((r) => r.templates >= n).length
  const categories = taxonomy.flatMap((l1) =>
    (l1.children ?? []).map((l2) => {
      const id = `${l1.id}/${l2.id}`
      const own = list.filter((r) => r.category === id)
      return {
        id,
        name: `${l1.name.en} / ${l2.name.en}`,
        styles: own.length,
        withTemplates: own.filter((r) => r.templates).length,
        templates: own.reduce((n, r) => n + r.templates, 0),
      }
    }),
  )
  return {
    templates: templates.length,
    withStyles: templates.filter((t) => t.styles?.length).length,
    styles: list.length,
    withTemplates: { 1: atLeast(1), 3: atLeast(3), 10: atLeast(10) },
    categories,
    table: list.map(({ id, en, category, templates: n, first }) => ({
      id,
      name: en,
      category,
      templates: n,
      first,
    })),
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'))
  const templates = readdirSync(join(root, 'templates'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson(join(root, 'templates', f)))
  const stylepick = join(root, '..', 'stylepick', 'data')
  const categoryOf = new Map(
    readJson(join(stylepick, 'styles.json')).map((s) => [s.id, s.category]),
  )
  const styles = readJson(join(root, 'styles', 'styles.json')).map((s) => ({
    id: s.id,
    en: s.en,
    category: categoryOf.get(s.id) ?? 'unknown',
  }))
  const report = styleCoverage(
    templates,
    styles,
    readJson(join(stylepick, 'taxonomy.json')).categories,
  )
  writeFileSync(
    join(root, 'reports', 'style-coverage.json'),
    `{\n${Object.entries(report)
      .map(([k, v]) =>
        Array.isArray(v)
          ? `"${k}": [\n${v.map((r) => JSON.stringify(r)).join(',\n')}\n]`
          : `"${k}": ${JSON.stringify(v)}`,
      )
      .join(',\n')}\n}\n`,
  )
  const { withTemplates: w } = report
  console.log(
    `${report.withStyles}/${report.templates} templates with styles; of ${report.styles} styles ${w[1]} have ≥1 template, ${w[3]} ≥3, ${w[10]} ≥10`,
  )
  console.log(
    `empty categories: ${
      report.categories
        .filter((c) => !c.withTemplates)
        .map((c) => c.id)
        .join(', ') || 'none'
    }`,
  )
}
