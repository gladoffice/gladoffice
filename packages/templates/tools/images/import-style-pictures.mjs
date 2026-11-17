#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Imports the style pictures of a stylepick stimuli manifest into the picture library
 * (IMAGES.md, Style pictures): each accepted row's picture to assets/img/<id>.webp, its
 * thumbnail to assets/img/thumb/<id>.webp, the SVG source of a row made in code to
 * assets/src/<id>.svg, and its record to assets/manifest.json. Every row is checked
 * against the manifest (bytes, SHA-256, size) before anything is written; a mismatch or
 * missing file stops the import. Incremental and idempotent: only new or changed
 * pictures are copied and recorded, and nothing is ever deleted.
 *
 *   node tools/images/import-style-pictures.mjs <manifest.json> <folder>... [--sources <dir>] [--dry-run]
 *
 * Each folder holds `<id>.webp` and `thumb/<id>.webp`; the first folder with a row's
 * picture serves it.
 */
import { copyFileUnshared } from '../../../../tools/packs/unshared.mjs'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { ASSETS_ROOT, ASSET_LIMITS } from '../../scripts/assets-core.mjs'
import { buildLibrary } from '../../scripts/build-library.mjs'
import {
  PICTURE_FLAGS,
  STYLE_PICTURE_NAME_RE,
  STYLE_PICTURE_SUBJECTS,
} from '../../scripts/picture-library.mjs'
import { STYLE_PICTURE_ORIGIN, webpSize } from '../../scripts/style-pictures-core.mjs'

const STYLES_FILE = fileURLToPath(new URL('../../styles/styles.json', import.meta.url))

/** Style id → its group, from the template style vocabulary. */
export function loadStyleGroups(file = STYLES_FILE) {
  return new Map(JSON.parse(readFileSync(file, 'utf8')).map((style) => [style.id, style.group]))
}

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')

/** Whether `to` already holds the bytes of `from` (size first, then content). */
function same(from, to, hash = sha256(from)) {
  return existsSync(to) && statSync(to).size === statSync(from).size && sha256(to) === hash
}

/** The picture record of a checked stimuli row (IMAGES.md, Style pictures). */
export function stylePictureRecord(row, group, thumb) {
  const code = row.method === 'code'
  return {
    kind: group === 'photo' ? 'photo' : 'illustration',
    method: code ? 'code' : 'native',
    generator: row.method === 'image+pixelate' ? `${row.generator}, then pixelated` : row.generator,
    prompt: row.prompt,
    ...(code ? { source: `src/${row.id}.svg` } : {}),
    author: /^Dot\b/.test(row.generator) ? 'Dot' : 'Codex (byeskills)',
    license: row.license,
    createdAt: row.createdAt.slice(0, 10),
    width: row.width,
    height: row.height,
    bytes: row.bytes,
    origin: STYLE_PICTURE_ORIGIN,
    styles: [row.style],
    subject: STYLE_PICTURE_SUBJECTS[row.theme],
    palette: [...row.palette].sort((a, b) => b.area - a.area).map((colour) => colour.hex),
    ...(row.flags?.length ? { flags: [...row.flags] } : {}),
    sha256: row.sha256,
    thumb,
  }
}

/** One row's problems and, when it has none, where its files are. */
function checkRow(row, { folders, sources, styles, manifest }) {
  const errors = []
  const at = (message) => errors.push(`${row.id ?? '(no id)'}: ${message}`)
  const name = `${row.id}.webp`
  if (!STYLE_PICTURE_NAME_RE.test(name) || row.id !== `${row.style}--${row.theme}`)
    at('id must be <style>--<still|scene|person>, its style and theme')
  if (!styles.has(row.style)) at(`unknown style "${row.style}" (styles/styles.json)`)
  if (typeof row.license !== 'string' || !row.license.trim()) at('license required')
  if (typeof row.prompt !== 'string' || !row.prompt.trim()) at('prompt required')
  if (typeof row.generator !== 'string' || !row.generator.trim()) at('generator required')
  if (!/^\d{4}-\d{2}-\d{2}/.test(row.createdAt ?? '')) at('createdAt required')
  if (!Array.isArray(row.palette) || !row.palette.length) at('palette required')
  for (const flag of row.flags ?? [])
    if (!PICTURE_FLAGS.includes(flag)) at(`unknown flag "${flag}"`)
  const existing = manifest[name]
  if (existing && existing.origin !== STYLE_PICTURE_ORIGIN)
    at(`assets/img/${name} is another picture (not of origin ${STYLE_PICTURE_ORIGIN})`)
  if (errors.length) return { errors }

  const folder = folders.find((dir) => existsSync(join(dir, name)))
  if (!folder) return { errors: [`${row.id}: picture not found in ${folders.join(', ')}`] }
  const picture = join(folder, name)
  const thumbPath = join(folder, 'thumb', name)
  const bytes = statSync(picture).size
  if (bytes !== row.bytes) at(`picture has ${bytes} bytes, the manifest says ${row.bytes}`)
  if (bytes > ASSET_LIMITS.rasterBytes) at(`picture over ${ASSET_LIMITS.rasterBytes} bytes`)
  const hash = sha256(picture)
  if (hash !== row.sha256) at(`picture SHA-256 ${hash} ≠ the manifest's ${row.sha256}`)
  const size = webpSize(picture)
  if (!size) at('picture is not WebP')
  else if (size.width !== row.width || size.height !== row.height)
    at(`picture is ${size.width}×${size.height}, the manifest says ${row.width}×${row.height}`)
  let thumb
  if (!existsSync(thumbPath)) at(`thumbnail ${thumbPath} not found`)
  else {
    const thumbBytes = statSync(thumbPath).size
    if (thumbBytes !== row.thumbBytes)
      at(`thumbnail has ${thumbBytes} bytes, the manifest says ${row.thumbBytes}`)
    const thumbSize = webpSize(thumbPath)
    if (!thumbSize) at('thumbnail is not WebP')
    else if (Math.abs(thumbSize.width / thumbSize.height - row.width / row.height) > 0.01)
      at(`thumbnail ${thumbSize.width}×${thumbSize.height} has another aspect`)
    else thumb = { width: thumbSize.width, height: thumbSize.height, bytes: thumbBytes }
  }
  let source
  if (row.method === 'code') {
    source = sources && join(sources, `${row.id}.svg`)
    if (!source || !existsSync(source)) at(`made in code: its source ${row.id}.svg needs --sources`)
  }
  return { errors, picture, hash, thumbPath, thumb, source }
}

/**
 * Imports every accepted row of `rows` (see the file comment). Returns what it did; throws
 * with every problem when a row does not match its files.
 * @param {{ rows: any[], folders: string[], sources?: string, root?: string,
 *   styles?: Map<string, string>, dryRun?: boolean }} options
 * @returns {{ added: string[], updated: string[], unchanged: number, copied: number,
 *   skipped: number, kept: string[] }}
 */
export function importStylePictures({
  rows,
  folders,
  sources,
  root = ASSETS_ROOT,
  styles = loadStyleGroups(),
  dryRun = false,
}) {
  const manifestPath = join(root, 'manifest.json')
  const text = readFileSync(manifestPath, 'utf8')
  const manifest = JSON.parse(text)
  const records = manifest.assets
  const accepted = rows.filter((row) => row.status === 'accepted')
  const errors = []
  const seen = new Set()
  const checked = []
  for (const row of accepted) {
    if (seen.has(row.id)) {
      errors.push(`${row.id}: listed twice`)
      continue
    }
    seen.add(row.id)
    const result = checkRow(row, { folders, sources, styles, manifest: records })
    errors.push(...result.errors)
    if (!result.errors.length) checked.push({ row, ...result })
  }
  if (errors.length)
    throw new Error(`${errors.length} problem(s); nothing imported:\n  ${errors.join('\n  ')}`)

  /** @type {{ added: string[], updated: string[], unchanged: number, copied: number, skipped: number, kept: string[] }} */
  const report = {
    added: [],
    updated: [],
    unchanged: 0,
    copied: 0,
    skipped: rows.length - accepted.length,
    kept: [],
  }
  /** @type {Record<string, object>} */
  const added = {}
  if (!dryRun) mkdirSync(join(root, 'img', 'thumb'), { recursive: true })
  for (const { row, picture, hash, thumbPath, thumb, source } of checked) {
    const name = `${row.id}.webp`
    const copies = [
      [picture, join(root, 'img', name), hash],
      [thumbPath, join(root, 'img', 'thumb', name)],
      ...(source ? [[source, join(root, 'src', `${row.id}.svg`)]] : []),
    ]
    for (const [from, to, fromHash] of copies)
      if (!same(from, to, fromHash)) {
        report.copied++
        if (!dryRun) {
          mkdirSync(resolve(to, '..'), { recursive: true })
          copyFileUnshared(from, to)
        }
      }
    const record = stylePictureRecord(row, styles.get(row.style), thumb)
    if (!records[name]) {
      added[name] = record
      report.added.push(name)
    } else if (JSON.stringify(records[name]) !== JSON.stringify(record)) {
      records[name] = record
      report.updated.push(name)
    } else report.unchanged++
  }
  // new records go after the others, in name order, so earlier records never move
  report.added.sort()
  for (const name of report.added) records[name] = added[name]
  report.kept = Object.keys(records).filter(
    (name) => records[name].origin === STYLE_PICTURE_ORIGIN && !seen.has(name.slice(0, -5)),
  )
  const next = `${JSON.stringify(manifest, null, 2)}\n`
  if (!dryRun && next !== text) writeFileSync(manifestPath, next)
  return report
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { sources: { type: 'string' }, 'dry-run': { type: 'boolean' } },
  })
  const [manifestFile, ...folders] = positionals
  if (!manifestFile || !folders.length) {
    console.error(
      'usage: node tools/images/import-style-pictures.mjs <manifest.json> <folder>... [--sources <dir>] [--dry-run]',
    )
    process.exit(2)
  }
  const rows = JSON.parse(readFileSync(manifestFile, 'utf8'))
  const report = importStylePictures({
    rows,
    folders: folders.map((dir) => resolve(dir)),
    sources: values.sources && resolve(values.sources),
    dryRun: values['dry-run'],
  })
  console.log(
    `${values['dry-run'] ? 'Dry run: ' : ''}${rows.length} rows: ${report.added.length} added, ${report.updated.length} updated, ${report.unchanged} unchanged, ${report.skipped} not accepted; ${report.copied} files copied`,
  )
  if (report.kept.length)
    console.warn(
      `! ${report.kept.length} imported picture(s) are not in this manifest; kept (picture sites only grow): ${report.kept.slice(0, 5).join(', ')}${report.kept.length > 5 ? ', …' : ''}`,
    )
  // the new pictures' library records (IMAGES.md §12)
  if (!values['dry-run'] && (report.added.length || report.updated.length))
    await buildLibrary({ log: (line) => console.log(line) })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main()
  } catch (error) {
    console.error(`✗ ${/** @type {Error} */ (error).message}`)
    process.exit(1)
  }
}
