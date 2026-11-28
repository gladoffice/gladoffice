#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// The Alpha pack rebuild (docs/spec/svg-asset-library.md, 14): rewrites the pre-Alpha metadata
// of a library folder's assets (`"format":1`, no `schema`, the pixel style's `"view":"top-down"`)
// and a version 1 index to the current form. Run by the owner on push day, then deleted.
//   node tools/svg-assets/upgrade-metadata.mjs [--out apps/svg/library] [--dry-run]
// Nothing but those two metadata fields changes; running it twice changes nothing.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { writeFileUnshared } from '../packs/unshared.mjs'
import { writeLibraryIndex } from './lib/library-index.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const META = /(<gladoffice:asset[^>]*>)(.*?)(<\/gladoffice:asset>)/s
const json = (value) => `${JSON.stringify(value, null, 2)}\n`
const decode = (text) =>
  text
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')

/**
 * An asset's text with its metadata in the current form: `format: 1` becomes `format:
 * "glad-svg-asset"` and `schema: 1`, `view: "top-down"` becomes `top`. The rest of the text
 * stays byte for byte; an asset in the current form comes back as it is.
 */
export function upgradeAsset(text) {
  const found = META.exec(text)
  if (!found) throw new Error('asset has no metadata')
  const [whole, open, raw, close] = found
  let meta
  try {
    meta = JSON.parse(decode(raw))
  } catch {
    throw new Error('asset metadata cannot be read')
  }
  if (meta.format === 'glad-svg-asset' && meta.schema === 1) return text
  if (meta.format !== 1 || meta.schema !== undefined)
    throw new Error(`unsupported metadata format ${JSON.stringify(meta.format)}`)
  // the metadata may be stored with `&quot;` or laid out over lines, and `format` may sit
  // anywhere in it, a nested `"format":1` included: take the occurrence after which the
  // metadata is the old metadata with only the two changes
  const q = raw.includes('&quot;') ? '&quot;' : '"'
  const key = (name) => `${q}${name}${q}`
  const expected = { ...meta, format: 'glad-svg-asset', schema: 1 }
  if (meta.view === 'top-down') expected.view = 'top'
  const format = new RegExp(`([{,]\\s*)${key('format')}(\\s*:\\s*)1(?=\\s*[,}])`, 'g')
  const view = new RegExp(`${key('view')}(\\s*:\\s*)${q}top-down${q}`)
  for (const hit of raw.matchAll(format)) {
    const [whole1, lead, colon] = hit
    const gap = lead.slice(1)
    const schema = `,${gap}${key('schema')}${colon}1`
    const head = raw.slice(0, hit.index)
    const tail = raw.slice(hit.index + whole1.length)
    let next = `${head}${lead}${key('format')}${colon}${q}glad-svg-asset${q}${schema}${tail}`
    if (meta.view === 'top-down')
      next = next.replace(view, (_, c) => `${key('view')}${c}${q}top${q}`)
    try {
      if (isDeepStrictEqual(JSON.parse(decode(next)), expected))
        return (
          text.slice(0, found.index) + open + next + close + text.slice(found.index + whole.length)
        )
    } catch {}
  }
  throw new Error('asset metadata was not upgraded cleanly')
}

/**
 * Upgrades the bundles and the index of the library folder `dir`; returns the names of the
 * bundles it changed, the number of assets it changed and whether it rewrote the index. A
 * dry run writes nothing.
 */
export function upgradeLibrary(dir, { dryRun = false } = {}) {
  const result = { bundles: [], assets: 0, index: false }
  const bundlesDir = join(dir, 'bundles')
  const names = existsSync(bundlesDir) ? readdirSync(bundlesDir).sort() : []
  for (const name of names.filter((n) => n.endsWith('.json'))) {
    const path = join(bundlesDir, name)
    const text = readFileSync(path, 'utf8')
    const bundle = JSON.parse(text)
    let changed = 0
    for (const [id, svg] of Object.entries(bundle.assets ?? {})) {
      let next
      try {
        next = upgradeAsset(svg)
      } catch (error) {
        throw new Error(`${name}: ${id}: ${error.message}`, { cause: error })
      }
      if (next === svg) continue
      bundle.assets[id] = next
      changed++
    }
    if (!changed) continue
    if (json(JSON.parse(text)) !== text)
      throw new Error(`${name} is not laid out as the import writes it (2-space JSON)`)
    if (!dryRun) writeFileUnshared(path, json(bundle))
    result.bundles.push(name)
    result.assets += changed
  }
  const indexPath = join(dir, 'index.json')
  if (existsSync(indexPath)) {
    const index = JSON.parse(readFileSync(indexPath, 'utf8'))
    if (index.format === undefined && index.schema === undefined && index.version === 1) {
      if (!dryRun)
        writeFileUnshared(indexPath, json(writeLibraryIndex(index.assets, index.license)))
      result.index = true
    }
  }
  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--out')
  const out = resolve(at >= 0 ? args[at + 1] : join(REPO_ROOT, 'apps/svg/library'))
  const dryRun = args.includes('--dry-run')
  const result = upgradeLibrary(out, { dryRun })
  for (const name of result.bundles)
    console.log(`${dryRun ? 'would rewrite' : 'rewrote'} bundles/${name}`)
  if (result.index) console.log(`${dryRun ? 'would rewrite' : 'rewrote'} index.json`)
  console.log(
    `${dryRun ? 'would upgrade' : 'upgraded'} ${result.assets} asset(s) in ${result.bundles.length} bundle(s)`,
  )
}
