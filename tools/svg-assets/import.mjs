#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Imports approved SVG assets into the library folder (docs/spec/svg-asset-library.md,
// 14. Import into the library). Run by a developer, never at runtime.
//   node tools/svg-assets/import.mjs --approved <file> --from <folder>... --batch <P2>
//     [--out apps/svg/library] [--dry-run]
// Delivered files are data: they are parsed and checked, never run. Exit code 1 when an
// approved id was refused.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TARGETS } from '../model-library/translate.mjs'
import { copyFileUnshared, writeFileUnshared } from '../packs/unshared.mjs'
import { collectFiles } from './check.mjs'
import { checkAsset } from './lib/rules.mjs'
import { parseXml } from './lib/xml.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT_OUT = join(REPO_ROOT, 'apps/svg/library')
const CLI = join(REPO_ROOT, 'packages/cli/bin/gladoffice')
const THUMB_SIZE = 480
const THUMB_BYTES = 32768
const PENDING_COMMENT =
  'SPDX-License-Identifier: Apache-2.0. Languages whose SVG library names and tags are not translated yet (docs/spec/svg-asset-library.md, 14); tools/model-library/translate.mjs merge takes a language off once it is complete.'

/** The ids of an approval file: one per line, blank lines and `#` comments skipped. */
export function readApproved(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
}

/**
 * The thumbnail through our own CLI (svg-editor.md, Samples (e)): 480 px on the longer
 * side, over white, at most 32 KB. Throws with the CLI's message when it fails.
 */
function cliThumbnail(svgPath, thumbPath, { width, height }) {
  const side = width >= height ? '--width' : '--height'
  const args = [CLI, 'svg', 'export', svgPath, '--format', 'webp', side, String(THUMB_SIZE)]
  args.push('--max-bytes', String(THUMB_BYTES), '--background', '#ffffff')
  args.push('--out', thumbPath, '--force')
  const run = spawnSync(process.execPath, args, { cwd: REPO_ROOT, encoding: 'utf8' })
  if (run.status !== 0)
    throw new Error((run.stderr || run.stdout || `exit code ${run.status}`).trim())
}

/** The metadata and viewBox size of an asset's text (entities decoded by the parser). */
function readAsset(text) {
  const root = parseXml(text).root
  const [, width, height] = /^0 0 (\d+) (\d+)$/.exec(root.attrs.get('viewBox') ?? '') ?? []
  const meta = JSON.parse(root.children[0].children[0].text)
  return { meta, width: Number(width), height: Number(height) }
}

/** One index entry, its fields in the spec's order. */
function indexEntry({ meta, width, height }, batch) {
  return {
    id: meta.id,
    name: meta.name,
    tags: meta.tags,
    category: meta.category,
    style: meta.style,
    view: meta.view,
    rig: meta.rig,
    author: meta.author,
    size: meta.size,
    width,
    height,
    swatches: meta.swatches.length,
    poses: Object.keys(meta.poses ?? {}),
    batch,
  }
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const byOrder = (a, b) =>
  compare(a.category, b.category) || compare(a.style, b.style) || compare(a.id, b.id)
const json = (value) => `${JSON.stringify(value, null, 2)}\n`
const readJson = (path, fallback) =>
  existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback

/** Writes `text` unless the file already holds it; returns whether it wrote. */
function writeIfChanged(path, text) {
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return false
  mkdirSync(dirname(path), { recursive: true })
  writeFileUnshared(path, text)
  return true
}

/** The index of every file in `files/` (`extra`: files a dry run would add). */
function buildIndex(filesDir, batches, extra = new Map()) {
  const texts = new Map()
  if (existsSync(filesDir))
    for (const name of readdirSync(filesDir))
      if (name.endsWith('.svg')) texts.set(name, readFileSync(join(filesDir, name), 'utf8'))
  for (const [id, text] of extra) texts.set(`${id}.svg`, text)
  const assets = [...texts.values()].map((text) => {
    const asset = readAsset(text)
    return indexEntry(asset, batches.get(asset.meta.id) ?? null)
  })
  return { version: 1, assets: assets.sort(byOrder) }
}

/**
 * The pending languages: every translated language when an asset is new or its name or
 * tags changed against `before` (the previous index), else the list as it was.
 */
function pendingLanguages(index, before, pending) {
  const old = new Map(before.assets.map((entry) => [entry.id, entry]))
  const changed = index.assets.some((entry) => {
    const was = old.get(entry.id)
    return !was || was.name !== entry.name || was.tags.join('\n') !== entry.tags.join('\n')
  })
  return changed ? [...TARGETS].sort() : pending
}

/**
 * Imports the approved ids. Returns `{ added, replaced, unchanged, refused, pending }`;
 * `refused` holds `{ id, reasons }`. `thumbnail(svgPath, thumbPath, { width, height })`
 * draws a thumbnail (the CLI by default).
 */
export async function importAssets({
  approved,
  from,
  out = DEFAULT_OUT,
  batch,
  dryRun = false,
  thumbnail = cliThumbnail,
  log = console.log,
}) {
  const filesDir = join(out, 'files')
  const thumbsDir = join(filesDir, 'thumbs')
  const translationsDir = join(out, 'translations')
  const would = dryRun ? 'would ' : ''
  // the last folder wins
  const found = new Map()
  for (const folder of from)
    for (const file of collectFiles([folder])) found.set(basename(file, '.svg'), file)

  const previous = readJson(join(out, 'index.json'), { assets: [] })
  const batches = new Map(previous.assets.map((entry) => [entry.id, entry.batch]))
  const result = { added: [], replaced: [], unchanged: [], refused: [], pending: [] }
  const extra = new Map()
  const refuse = (id, reasons) => {
    result.refused.push({ id, reasons })
    log(`refused ${id}:\n  ${reasons.join('\n  ')}`)
  }

  for (const id of approved) {
    const source = found.get(id)
    if (!source) {
      refuse(id, ['not found in any --from folder'])
      continue
    }
    const text = readFileSync(source, 'utf8')
    const check = checkAsset(text, source)
    if (check.errors.length) {
      refuse(
        id,
        check.errors.map((e) => `[${e.rule}]${e.line ? ` line ${e.line}` : ''}: ${e.message}`),
      )
      continue
    }
    const target = join(filesDir, `${id}.svg`)
    const thumb = join(thumbsDir, `${id}.webp`)
    const exists = existsSync(target)
    if (exists && readFileSync(target, 'utf8') === text && existsSync(thumb)) {
      result.unchanged.push(id)
      continue
    }
    if (!dryRun) {
      try {
        mkdirSync(thumbsDir, { recursive: true })
        const { width, height } = readAsset(text)
        // drawn beside the old one and renamed over it: the old file may be a hard link
        // shared with other worktrees (tools/packs/README.md), which a write must not reach
        const drawn = join(thumbsDir, `.${id}.webp`)
        try {
          await thumbnail(source, drawn, { width, height })
          renameSync(drawn, thumb)
        } finally {
          rmSync(drawn, { force: true })
        }
      } catch (error) {
        refuse(id, [`thumbnail: ${error instanceof Error ? error.message : String(error)}`])
        continue
      }
      copyFileUnshared(source, target)
    } else extra.set(id, text)
    if (!batches.has(id)) batches.set(id, batch)
    ;(exists ? result.replaced : result.added).push(id)
    log(`${would}${exists ? 'replace' : 'add'} ${id} (${source})`)
  }

  const index = buildIndex(filesDir, batches, extra)
  const pendingPath = join(translationsDir, 'pending.json')
  const pendingFile = readJson(pendingPath, { $comment: PENDING_COMMENT, pending: [] })
  result.pending = pendingLanguages(index, previous, pendingFile.pending)
  if (dryRun) {
    log(`would write an index of ${index.assets.length} assets`)
    return result
  }
  if (index.assets.length || existsSync(filesDir)) {
    if (writeIfChanged(join(out, 'index.json'), json(index)))
      log(`wrote index.json: ${index.assets.length} assets`)
    if (writeIfChanged(pendingPath, json({ ...pendingFile, pending: result.pending })))
      log(`pending translations: ${result.pending.join(', ') || 'none'}`)
  }
  return result
}

async function main(argv) {
  const args = [...argv]
  const takeAll = (flag) => {
    const values = []
    for (let i = args.indexOf(flag); i !== -1; i = args.indexOf(flag)) {
      const [, value] = args.splice(i, 2)
      if (!value) throw new Error(`${flag} needs a value`)
      values.push(value)
    }
    return values
  }
  const dryRun = args.includes('--dry-run')
  if (dryRun) args.splice(args.indexOf('--dry-run'), 1)
  const approvedFile = takeAll('--approved').at(-1)
  const from = takeAll('--from')
  const out = takeAll('--out').at(-1)
  const batch = takeAll('--batch').at(-1)
  if (!approvedFile || !from.length || !batch || args.length) {
    console.error(
      'usage: import.mjs --approved <file> --from <folder>... --batch <P2> [--out apps/svg/library] [--dry-run]',
    )
    return 2
  }
  const result = await importAssets({
    approved: readApproved(readFileSync(approvedFile, 'utf8')),
    from: from.map((folder) => resolve(folder)),
    out: out ? resolve(out) : DEFAULT_OUT,
    batch,
    dryRun,
  })
  const counts = ['added', 'replaced', 'unchanged', 'refused'].map(
    (key) => `${result[key].length} ${key}`,
  )
  console.log(`${dryRun ? 'Dry run: ' : ''}${counts.join(', ')}.`)
  return result.refused.length ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = await main(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
