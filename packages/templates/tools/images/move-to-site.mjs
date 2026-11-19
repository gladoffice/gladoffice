#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Moves template pictures to another picture site (docs/spec/architecture.md, Pictures
 * site): each picture takes the site's prefix, `img<N>-<name>`, in its file (and its
 * thumbnail), its key in every table keyed by picture name (NAME_TABLES: the manifest, the
 * picture library, its exclusions and stylepick's picture subjects) and every template's
 * `asset:` reference. Nothing else changes: the rewritten files parse to the same values
 * with the names replaced. The mapping, old name → new, is added to `--map`.
 *
 *   node tools/images/move-to-site.mjs [--site <N>] --map <mapping.json> [--write] <name…|@list>
 *
 * `--site` defaults to the open site, `NEW_PICTURE_SITE` (2).
 * `@list` is a file with one picture name per line. Without --write: what would move.
 * Rebuild the index afterwards (`node scripts/build-index.mjs`).
 */
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NEW_PICTURE_SITE, pictureSite } from '../../scripts/picture-sites.mjs'

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** The files, relative to the package, whose keys or values are picture names. */
export const NAME_TABLES = [
  'assets/manifest.json',
  'assets/library.json',
  'assets/library-exclude.json',
  '../stylepick/data/picture-subjects.json',
]

/** The name of picture `name` on picture site `site` (1 or above). */
export function siteName(name, site) {
  if (!Number.isInteger(site) || site < 1)
    throw new Error(`a picture moves to picture site 1 or above, not ${site}`)
  const now = pictureSite(name)
  if (now !== 0) throw new Error(`${name} is already on picture site ${now}`)
  return `img${site}-${name}`
}

/**
 * `text` (JSON) with every string that is exactly a key of `map` replaced by its value,
 * keys and values alike; any other byte stays. Checked: the result parses to the same
 * value with those strings replaced.
 * @param {string} text
 * @param {Record<string, string>} map
 */
export function renameStrings(text, map) {
  const quoted = new Map(Object.entries(map).map(([from, to]) => [JSON.stringify(from), to]))
  const out = text.replace(/"(?:[^"\\]|\\.)*"/g, (token) =>
    quoted.has(token) ? JSON.stringify(quoted.get(token)) : token,
  )
  const rename = (value) =>
    typeof value === 'string'
      ? (map[value] ?? value)
      : Array.isArray(value)
        ? value.map(rename)
        : value && typeof value === 'object'
          ? Object.fromEntries(Object.entries(value).map(([k, v]) => [map[k] ?? k, rename(v)]))
          : value
  if (JSON.stringify(JSON.parse(out)) !== JSON.stringify(rename(JSON.parse(text))))
    throw new Error('renaming changed more than the names')
  return out
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const take = (flag) => {
    const i = args.indexOf(flag)
    return i >= 0 ? args.splice(i, 2)[1] : undefined
  }
  const site = Number(take('--site') ?? NEW_PICTURE_SITE)
  const mapPath = take('--map')
  const write = args.includes('--write')
  const names = args
    .filter((a) => !a.startsWith('--'))
    .flatMap((a) =>
      a.startsWith('@') ? readFileSync(a.slice(1), 'utf8').split('\n').filter(Boolean) : [a],
    )
  if (!mapPath || !names.length) {
    console.error('usage: move-to-site.mjs [--site <N>] --map <mapping.json> [--write] <name…|@list>')
    process.exit(2)
  }
  const img = join(PKG, 'assets', 'img')
  const map = {}
  for (const name of names) {
    const to = siteName(name, site)
    if (!existsSync(join(img, name))) throw new Error(`no picture ${name}`)
    if (existsSync(join(img, to))) throw new Error(`${to} exists already`)
    map[name] = to
  }
  const assets = Object.fromEntries(
    Object.entries(map).map(([from, to]) => [`asset:${from}`, `asset:${to}`]),
  )
  const changed = []
  const rewrite = (path, table) => {
    const text = readFileSync(path, 'utf8')
    const out = renameStrings(text, table)
    if (out === text) return
    changed.push(path)
    if (write) writeFileSync(path, out)
  }
  for (const table of NAME_TABLES)
    if (existsSync(join(PKG, table))) rewrite(join(PKG, table), map)
  const templates = join(PKG, 'templates')
  for (const file of readdirSync(templates).filter((f) => f.endsWith('.json')))
    rewrite(join(templates, file), assets)
  if (write) {
    for (const [from, to] of Object.entries(map)) {
      renameSync(join(img, from), join(img, to))
      if (existsSync(join(img, 'thumb', from)))
        renameSync(join(img, 'thumb', from), join(img, 'thumb', to))
    }
    const kept = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, 'utf8')) : {}
    writeFileSync(mapPath, `${JSON.stringify({ ...kept, ...map }, null, 2)}\n`)
  }
  console.log(
    `${Object.keys(map).length} picture(s) ${write ? 'moved' : 'to move'} to site ${site}; ${changed.length} file(s) ${write ? 'rewritten' : 'to rewrite'} (name tables, ${changed.filter((p) => p.startsWith(templates)).length} template(s))`,
  )
}
