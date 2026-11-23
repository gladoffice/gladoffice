#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Where an SVG library asset is used (docs/spec/svg-asset-library.md, 14. Where an asset is
// used): the templates with an element whose `assetId` is the id (section 13, Provenance),
// and, with --gen, the template generators that call `asset('<id>'`. With --stale, the
// elements whose recorded pack draws their asset otherwise than the library (14. Videos after
// a redraw). Only reads.
//   node tools/svg-assets/usage.mjs <asset-id> [--json] [--templates <dir>] [--gen <dir>]
//   node tools/svg-assets/usage.mjs --stale [--json] [--templates <dir>] [--packs <dir>] [--library <dir>]

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { userCacheDir } from '../packs/packs-lib.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT_TEMPLATES = join(REPO_ROOT, 'packages/templates/templates')
const DEFAULT_LIBRARY = join(REPO_ROOT, 'apps/svg/library')

/**
 * How many elements of `elements` (groups' children included) carry `id` as `assetId`, or in
 * `assetIds` (a composed pixel map, section 15).
 */
function countAsset(elements, id) {
  let n = 0
  for (const el of elements ?? []) {
    if (el?.assetId === id || (Array.isArray(el?.assetIds) && el.assetIds.includes(id))) n++
    if (Array.isArray(el?.children)) n += countAsset(el.children, id)
  }
  return n
}

/** Adds the asset ids of `elements` (groups' children included) to `out`. */
function collectAssets(elements, out) {
  for (const el of elements ?? []) {
    if (typeof el?.assetId === 'string') out.add(el.assetId)
    if (Array.isArray(el?.assetIds))
      for (const id of el.assetIds) if (typeof id === 'string') out.add(id)
    if (Array.isArray(el?.children)) collectAssets(el.children, out)
  }
  return out
}

/**
 * How many of `templates` use each asset (an element's `assetId`, or `assetIds`), each
 * template once: the browse order's count (docs/spec/libraries.md, 8).
 * @param {Iterable<{ pages?: { elements?: unknown[] }[] }>} templates
 * @returns {Map<string, number>}
 */
export function assetUses(templates) {
  const uses = new Map()
  for (const template of templates) {
    const ids = new Set()
    for (const page of template.pages ?? []) collectAssets(page.elements, ids)
    for (const id of ids) uses.set(id, (uses.get(id) ?? 0) + 1)
  }
  return uses
}

/** The templates in `dir` that use `id`: `{ id, title, elements }`, sorted by id. */
function templatesUsing(id, dir = DEFAULT_TEMPLATES) {
  const out = []
  for (const name of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    const text = readFileSync(join(dir, name), 'utf8')
    // most templates never name it: skip parsing those
    if (!text.includes(id)) continue
    const template = JSON.parse(text)
    const elements = (template.pages ?? []).reduce((n, p) => n + countAsset(p.elements, id), 0)
    if (elements)
      out.push({ id: template.id ?? name.slice(0, -5), title: template.name ?? '', elements })
  }
  return out
}

/** The generator files (`gen*.mjs`, any depth) under `dir` that call `asset('<id>'`. */
function generatorsUsing(id, dir) {
  const call = new RegExp(`\\basset\\(\\s*(['"])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`)
  const out = []
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) walk(path)
      } else if (/^gen.*\.mjs$/.test(entry.name) && call.test(readFileSync(path, 'utf8')))
        out.push(path)
    }
  }
  walk(resolve(dir))
  return out.sort()
}

/** Every asset text of a library folder's bundles, by id (an empty map without bundles). */
function libraryTexts(dir) {
  const out = new Map()
  const bundles = join(dir, 'bundles')
  if (!existsSync(bundles)) return out
  for (const name of readdirSync(bundles).filter((f) => f.endsWith('.json')))
    for (const [id, text] of Object.entries(
      JSON.parse(readFileSync(join(bundles, name), 'utf8')).assets ?? {},
    ))
      out.set(id, text)
  return out
}

/** An asset's drawing: its text without the metadata (a new name, tag or pose draws nothing new). */
const drawing = (text) => text?.replace(/<metadata>[\s\S]*?<\/metadata>/, '')

/**
 * The element groups whose `assetPack` draws their `assetId` otherwise than `library` does:
 * `{ template, id, pack, elements, status }`, status `redrawn` or `pack not extracted`.
 */
function staleUses(dir, packsDir, library) {
  const current = libraryTexts(library)
  const packs = new Map()
  const packTexts = (pack) => {
    if (!packs.has(pack)) {
      const folder = join(packsDir, pack, 'apps/svg/library')
      packs.set(pack, existsSync(folder) ? libraryTexts(folder) : null)
    }
    return packs.get(pack)
  }
  const out = []
  for (const name of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    const text = readFileSync(join(dir, name), 'utf8')
    if (!text.includes('"assetPack"')) continue
    const template = JSON.parse(text)
    const uses = new Map()
    const walk = (elements) => {
      for (const el of elements ?? []) {
        if (el?.assetId && el.assetPack) {
          const key = `${el.assetId}\t${el.assetPack}`
          uses.set(key, (uses.get(key) ?? 0) + 1)
        }
        if (Array.isArray(el?.children)) walk(el.children)
      }
    }
    for (const page of template.pages ?? []) walk(page.elements)
    for (const [key, elements] of uses) {
      const [id, pack] = key.split('\t')
      const texts = packTexts(pack)
      const status = !texts?.has(id)
        ? 'pack not extracted'
        : current.has(id) && drawing(texts.get(id)) !== drawing(current.get(id))
          ? 'redrawn'
          : null
      if (status)
        out.push({ template: template.id ?? name.slice(0, -5), id, pack, elements, status })
    }
  }
  return out
}

/** The command line: returns the text to print and the exit code. */
export function run(argv) {
  const option = (name) => {
    const i = argv.indexOf(name)
    return i === -1 ? undefined : argv[i + 1]
  }
  const named = ['--templates', '--gen', '--packs', '--library']
  const values = new Set(named.map((n) => argv.indexOf(n) + 1).filter(Boolean))
  if (argv.includes('--stale')) {
    const stale = staleUses(
      option('--templates') ?? DEFAULT_TEMPLATES,
      option('--packs') ?? join(userCacheDir(), 'extracted'),
      option('--library') ?? DEFAULT_LIBRARY,
    )
    if (argv.includes('--json')) return { code: 0, text: JSON.stringify(stale, null, 2) }
    const lines = stale.map((s) => `${s.template}\t${s.id}\t${s.pack}\t${s.elements}\t${s.status}`)
    const count = new Set(stale.map((s) => s.template)).size
    lines.push(`${stale.length} stale element group(s) in ${count} template(s)`)
    return { code: 0, text: lines.join('\n') }
  }
  const id = argv.find((a, i) => !a.startsWith('--') && !values.has(i))
  if (!id)
    return {
      code: 2,
      text:
        'usage: node tools/svg-assets/usage.mjs <asset-id> [--json] [--templates <dir>] [--gen <dir>]\n' +
        '       node tools/svg-assets/usage.mjs --stale [--json] [--templates <dir>] [--packs <dir>] [--library <dir>]',
    }
  const templates = templatesUsing(id, option('--templates') ?? DEFAULT_TEMPLATES)
  const gen = option('--gen')
  const generators = gen ? generatorsUsing(id, gen) : []
  if (argv.includes('--json'))
    return { code: 0, text: JSON.stringify({ id, templates, generators }, null, 2) }
  const lines = templates.map((t) => `${t.id}\t${t.title}\t${t.elements}`)
  lines.push(`${templates.length} template(s) use ${id}`)
  if (gen) lines.push(...generators, `${generators.length} generator(s) call asset('${id}')`)
  return { code: 0, text: lines.join('\n') }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { code, text } = run(process.argv.slice(2))
  ;(code ? console.error : console.log)(text)
  process.exitCode = code
}
