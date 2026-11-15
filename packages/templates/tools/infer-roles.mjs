#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Propose roles for templates (docs/spec/template-semantics.md, Roles) from their geometry,
 * text and category. Roles an author set are kept.
 *
 *   node tools/infer-roles.mjs [slug…] [--category presentation] [--write] [--report] [--show]
 *
 * --write   writes the roles into templates/<slug>.json
 * --authored <directory> refreshes inferred roles, preserving roles in matching source
 *                       templates from before automatic annotation (only roles change)
 * --report  prints coverage by category
 * --show    prints each element's proposed role
 * Check the result with `node tools/render.mjs <slug> --roles`.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { applyRoles, inferRoles, refreshRoles, writeRoles } from './infer-roles-core.mjs'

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
const dir = join(TEMPLATES_ROOT, 'templates')
const only = args.map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .filter((f) => !only.length || only.includes(f.replace(/\.json$/, '')))
  .sort()

// Check the source before writing any template so an incomplete snapshot cannot erase
// author choices on the remaining templates.
if (authored) {
  const missing = files.filter((f) => !existsSync(join(authored, f)))
  if (missing.length)
    throw new Error(`Authored source is missing ${missing.length} template(s): ${missing[0]}`)
}

const TEXT_OR_MEDIA = new Set([
  'title',
  'subtitle',
  'eyebrow',
  'heading',
  'body',
  'list',
  'quote',
  'attribution',
  'stat',
  'stat-label',
  'date',
  'time',
  'location',
  'cta',
  'caption',
  'label',
  'nav',
  'brand',
  'contact',
  'footer',
  'price',
  'name',
  'role-title',
  'page-number',
  'blank',
  'picture',
  'logo',
  'icon',
  'chart',
  'table',
  'video',
  'qr',
])
const stats = new Map()
let written = 0
for (const f of files) {
  const path = join(dir, f)
  const text = readFileSync(path, 'utf8')
  const t = JSON.parse(text)
  if (category && t.category !== category) continue
  const inferred = authored ? undefined : inferRoles(t)
  const out = authored
    ? refreshRoles(text, JSON.parse(readFileSync(join(authored, f), 'utf8')))
    : writeRoles(text, inferred)
  const result = authored ? JSON.parse(out) : applyRoles(t, inferred)
  const withoutRoles = (key, value) => (key === 'role' ? undefined : value)
  if (authored && JSON.stringify(t, withoutRoles) !== JSON.stringify(result, withoutRoles))
    throw new Error(`${f}: refreshing roles changed template content`)
  if (write) {
    if (!isDeepStrictEqual(JSON.parse(out), result))
      throw new Error(`${f}: writing roles changed more than the roles`)
    if (out !== text) {
      writeFileSync(path, out)
      written++
    }
  }
  if (show) {
    console.log(`\n${t.id} (${t.category})`)
    result.pages.forEach((p, i) => {
      console.log(`  page ${i + 1}${p.name ? ` "${p.name}"` : ''}: ${p.role ?? '-'}`)
      const visit = (els, ind) => {
        for (const el of els) {
          const what = el.type === 'text' ? JSON.stringify(String(el.text).slice(0, 50)) : el.type
          if (el.role)
            console.log(`${ind}${el.role}${el.section ? `/${el.section}` : ''}  ${el.id}  ${what}`)
          if (el.type === 'group') visit(el.children, ind + '  ')
        }
      }
      visit(p.elements, '    ')
    })
  }
  if (report) {
    const s = stats.get(t.category) ?? {
      templates: 0,
      pages: 0,
      pageRole: 0,
      title: 0,
      textOrMedia: 0,
      collections: 0,
      roles: {},
      pageRoles: {},
    }
    stats.set(t.category, s)
    s.templates++
    let collection = false
    for (const p of result.pages) {
      s.pages++
      if (p.role) {
        s.pageRole++
        s.pageRoles[p.role] = (s.pageRoles[p.role] ?? 0) + 1
      }
      const found = new Set()
      const visit = (els) => {
        for (const el of els) {
          if (el.role) {
            found.add(el.role)
            s.roles[el.role] = (s.roles[el.role] ?? 0) + 1
          }
          if (el.type === 'group') visit(el.children)
        }
      }
      visit(p.elements)
      if (found.has('title')) s.title++
      if ([...found].some((r) => TEXT_OR_MEDIA.has(r))) s.textOrMedia++
      if (found.has('collection')) collection = true
    }
    if (collection) s.collections++
  }
}
if (write) console.log(`roles written to ${written} template(s)`)
if (report) {
  const pct = (a, b) => `${Math.round((100 * a) / Math.max(1, b))}%`
  console.log(
    'category'.padEnd(18) +
      'tmpl'.padStart(6) +
      'pages'.padStart(7) +
      'pageRole'.padStart(10) +
      'title'.padStart(7) +
      'anyRole'.padStart(9) +
      'collect'.padStart(9),
  )
  const total = { templates: 0, pages: 0, pageRole: 0, title: 0, textOrMedia: 0, collections: 0 }
  for (const [c, s] of [...stats].sort()) {
    for (const k of Object.keys(total)) total[k] += s[k]
    console.log(
      c.padEnd(18) +
        String(s.templates).padStart(6) +
        String(s.pages).padStart(7) +
        pct(s.pageRole, s.pages).padStart(10) +
        pct(s.title, s.pages).padStart(7) +
        pct(s.textOrMedia, s.pages).padStart(9) +
        String(s.collections).padStart(9),
    )
  }
  console.log(
    'all'.padEnd(18) +
      String(total.templates).padStart(6) +
      String(total.pages).padStart(7) +
      pct(total.pageRole, total.pages).padStart(10) +
      pct(total.title, total.pages).padStart(7) +
      pct(total.textOrMedia, total.pages).padStart(9) +
      String(total.collections).padStart(9),
  )
  for (const [c, s] of [...stats].sort()) {
    const top = (o) =>
      Object.entries(o)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k} ${v}`)
        .join(', ')
    console.log(`\n${c}\n  pages: ${top(s.pageRoles) || '-'}\n  elements: ${top(s.roles)}`)
  }
}
