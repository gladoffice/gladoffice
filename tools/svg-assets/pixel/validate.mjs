#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Validates pixel assets (README.md in this folder): each `.px` parses, uses only its
// palette's colours, has a rectangular grid of the declared size in every frame, and its
// clips name its frames; the `<id>.svg` beside it is exactly what build.mjs makes of it.
//   node tools/svg-assets/pixel/validate.mjs <file.px | folder>... [--list list.json]
//     [--report report.md] [--json] [--palettes dir] [--no-svg]
// --list: each asset must match its row (grid, palette, frame count, category, view, name);
// --no-svg: do not require the built SVG beside the `.px`. Exit code 1 when any asset fails.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { collectPx, compilePx, loadPalettes, parseGrid } from './px.mjs'
import { formatProblem, takeFlag } from './build.mjs'

/**
 * Problems of an asset against its list row: `{ id, name, category, view, grid, palette,
 * frames }` and, when the row gives them, `frame_names`, `clips`, `fps` and `tile`.
 */
export function checkAgainstRow(asset, row) {
  const errors = []
  const differ = (field, mine, theirs) =>
    errors.push({ rule: 'list', message: `${field} is ${mine}, the list says ${theirs}` })
  if (!row) return [{ rule: 'list', message: `${asset.id} is not in the list` }]
  if (asset.name !== row.name) differ('name', JSON.stringify(asset.name), JSON.stringify(row.name))
  if (asset.category !== row.category) differ('category', asset.category, row.category)
  if (asset.view !== row.view) differ('view', asset.view, row.view)
  if (asset.palette !== row.palette) differ('palette', asset.palette, row.palette)
  const grid = parseGrid(row.grid)
  if (grid && (grid[0] !== asset.grid[0] || grid[1] !== asset.grid[1]))
    differ('grid', asset.grid.join('x'), row.grid)
  const frames = row.frames || 1
  if (asset.frames.length !== frames) differ('the frame count', asset.frames.length, frames)
  const names = asset.frames.map((f) => f.name)
  if (row.frame_names?.length && names.join(' ') !== row.frame_names.join(' '))
    differ('the frame names', names.join(' '), row.frame_names.join(' '))
  if (
    row.clips &&
    Object.keys(row.clips).length &&
    JSON.stringify(asset.clips) !== JSON.stringify(row.clips)
  )
    differ('the clips', JSON.stringify(asset.clips), JSON.stringify(row.clips))
  if (row.fps && asset.fps !== row.fps) differ('fps', asset.fps, row.fps)
  const tile = asset.tile
    ? [
        asset.tile.kind,
        asset.tile.set && `set ${asset.tile.set}`,
        asset.tile.piece && `piece ${asset.tile.piece}`,
      ]
        .filter(Boolean)
        .join(' ')
    : null
  if ((row.tile ?? null) !== tile)
    differ('tile', JSON.stringify(tile), JSON.stringify(row.tile ?? null))
  return errors
}

/** Validates the files; returns one result per file: `{ file, id, errors, warnings, bytes }`. */
export function validate(files, { palettes, list, requireSvg = true } = {}) {
  const rows = list ? new Map(list.map((r) => [r.id, r])) : null
  return files.map((file) => {
    const expectId = basename(file, '.px')
    const r = compilePx(readFileSync(file, 'utf8'), palettes, { expectId })
    const result = {
      file,
      id: r.asset?.id ?? expectId,
      errors: r.errors,
      warnings: r.warnings,
      bytes: null,
    }
    if (!r.svg) return result
    result.bytes = Buffer.byteLength(r.svg, 'utf8')
    if (rows) result.errors.push(...checkAgainstRow(r.asset, rows.get(r.asset.id)))
    const svgFile = join(dirname(file), `${r.asset.id}.svg`)
    if (existsSync(svgFile)) {
      if (readFileSync(svgFile, 'utf8') !== r.svg)
        result.errors.push({
          rule: 'svg',
          message: `${svgFile} is not what build.mjs makes of the .px: rebuild it`,
        })
    } else if (requireSvg)
      result.errors.push({ rule: 'svg', message: `${svgFile} is missing: run build.mjs` })
    return result
  })
}

const verdict = (r) =>
  r.errors.length ? 'FAIL' : r.warnings.length ? 'PASS with warnings' : 'PASS'

function formatReport(results, missing = []) {
  const pass = results.filter((r) => !r.errors.length).length
  const lines = [
    '# Pixel asset validation',
    '',
    `${results.length} assets: ${pass} pass, ${results.length - pass} fail.`,
  ]
  if (missing.length) lines.push('', `Not delivered (in the list, no .px): ${missing.join(', ')}`)
  lines.push('')
  for (const r of results) {
    lines.push(
      `## ${r.id}: ${verdict(r)}`,
      '',
      `${r.file}${r.bytes ? `, SVG ${r.bytes} bytes` : ''}.`,
    )
    for (const p of r.errors) lines.push(`-${formatProblem('error', p).slice(1)}`)
    for (const p of r.warnings) lines.push(`-${formatProblem('warning', p).slice(1)}`)
    lines.push('')
  }
  return lines.join('\n')
}

function main(argv) {
  const args = [...argv]
  const flag = (name) => {
    const i = args.indexOf(name)
    if (i !== -1) args.splice(i, 1)
    return i !== -1
  }
  const json = flag('--json')
  const requireSvg = !flag('--no-svg')
  const listFile = takeFlag(args, '--list')
  const report = takeFlag(args, '--report')
  const paletteDir = takeFlag(args, '--palettes')
  if (!args.length) {
    console.error(
      'usage: validate.mjs <file.px | folder>... [--list list.json] [--report file.md] [--json] [--no-svg]',
    )
    return 2
  }
  const list = listFile ? JSON.parse(readFileSync(listFile, 'utf8')) : null
  const files = collectPx(args)
  if (!files.length) throw new Error(`no .px file in ${args.join(', ')}`)
  const results = validate(files, { palettes: loadPalettes(paletteDir), list, requireSvg })
  const seen = new Set(results.map((r) => r.id))
  const missing = list ? list.map((r) => r.id).filter((id) => !seen.has(id)) : []
  const text = formatReport(results, missing)
  if (report) writeFileSync(report, `${text}\n`)
  if (json)
    console.log(
      JSON.stringify(
        results.map((r) => ({ ...r, verdict: verdict(r) })),
        null,
        2,
      ),
    )
  else console.log(text)
  return results.some((r) => r.errors.length) || missing.length ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
