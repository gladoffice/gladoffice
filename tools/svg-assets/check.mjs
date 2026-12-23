#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Checks SVG asset files against docs/spec/svg-asset-library.md.
//   node tools/svg-assets/check.mjs <file.svg | bundle.json | folder>... [--json] [--report <file.md>]
// A library folder's bundles (bundles/<category>--<style>.json) are checked asset by asset.
//   node tools/svg-assets/check.mjs <file.svg> --pose <pose id> --out <posed.svg>
//   node tools/svg-assets/check.mjs <file.svg> --part <bone>=<kind>:<value>[,…] --out <posed.svg>
//   node tools/svg-assets/check.mjs <posed.svg>... --part-position [--moved <bone>[,…]]
// Node 20 or later, no dependencies, no network. Exit code 1 when any asset fails.

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { posedSvg } from './lib/pose.mjs'
import { checkAsset } from './lib/rules.mjs'
import { checkTileSeams } from './lib/pixel.mjs'
import { parsePartSpec, partSvg } from './lib/parts.mjs'

/** Every .svg file under the given paths, sorted. */
export function collectFiles(paths) {
  const files = []
  const walk = (path) => {
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path).sort()) walk(join(path, name))
    } else if (path.endsWith('.svg')) files.push(path)
  }
  for (const path of paths) walk(path)
  return files
}

/**
 * Every asset under the given paths, sorted: each .svg file, and each asset of a library
 * bundle (a .json file with an `assets` object, svg-asset-library.md, 14) as
 * `<bundle>/<id>.svg`. Returns `{ file, text }`.
 */
export function collectAssets(paths) {
  const assets = []
  const walk = (path) => {
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path).sort()) walk(join(path, name))
    } else if (path.endsWith('.svg')) assets.push({ file: path, text: readFileSync(path, 'utf8') })
    else if (path.endsWith('.json')) {
      const bundle = JSON.parse(readFileSync(path, 'utf8'))
      if (bundle?.assets && !Array.isArray(bundle.assets))
        for (const [id, text] of Object.entries(bundle.assets))
          assets.push({ file: join(path, `${id}.svg`), text })
    }
  }
  for (const path of paths) walk(path)
  return assets
}

/**
 * Adds the cross-asset tile-seam problems (svg-asset-library.md, 15) to the results of
 * the pixel assets checked together. Returns the results.
 */
export function addTileSeams(results) {
  const seams = checkTileSeams(results.filter((r) => r.pixel).map((r) => r.pixel))
  for (const r of results) {
    const found = r.pixel && seams.get(r.pixel.id)
    if (found) {
      r.errors.push(...found.errors)
      r.warnings.push(...found.warnings)
    }
  }
  return results
}

export function verdict(result) {
  if (result.errors.length) return 'FAIL'
  return result.warnings.length ? 'PASS with warnings' : 'PASS'
}

/** A short Markdown report: one section per asset. */
export function formatReport(results) {
  const pass = results.filter((r) => !r.errors.length).length
  const lines = [
    `# SVG asset check`,
    '',
    `${results.length} assets: ${pass} pass, ${results.length - pass} fail.`,
    '',
  ]
  for (const r of results) {
    lines.push(`## ${r.id ?? r.file}: ${verdict(r)}`, '')
    lines.push(
      `${r.file}, ${r.bytes} bytes${r.meta ? `, ${r.meta.style}, ${r.meta.category}, rig ${r.meta.rig}` : ''}.`,
    )
    for (const p of r.errors)
      lines.push(`- error [${p.rule}]${p.line ? ` line ${p.line}` : ''}: ${p.message}`)
    for (const p of r.warnings)
      lines.push(`- warning [${p.rule}]${p.line ? ` line ${p.line}` : ''}: ${p.message}`)
    lines.push('')
  }
  return lines.join('\n')
}

function main(argv) {
  const args = [...argv]
  const take = (flag) => {
    const i = args.indexOf(flag)
    if (i === -1) return undefined
    const [, value] = args.splice(i, 2)
    if (!value) throw new Error(`${flag} needs a value`)
    return value
  }
  const flag = (name) => {
    const i = args.indexOf(name)
    if (i !== -1) args.splice(i, 1)
    return i !== -1
  }
  const json = flag('--json')
  const partPosition = flag('--part-position')
  const report = take('--report')
  const pose = take('--pose')
  const part = take('--part')
  const moved =
    take('--moved')
      ?.split(',')
      .map((id) => id.trim()) ?? []
  const out = take('--out')
  if (!args.length) {
    console.error(
      'usage: check.mjs <file.svg | bundle.json | folder>... [--json] [--report file.md] [--part-position [--moved bone,...]] [--pose id --out file.svg] [--part bone=kind:value,... --out file.svg]',
    )
    return 2
  }
  const assets = collectAssets(args)
  if (!assets.length) throw new Error(`no SVG asset in ${args.join(', ')}`)
  const results = addTileSeams(
    assets.map(({ file, text }) => checkAsset(text, file, { partPosition, moved })),
  )
  if (part) {
    if (assets.length !== 1 || !out) throw new Error('--part needs one asset and --out')
    const meta = results[0].meta
    if (!meta) throw new Error('the asset has no readable metadata')
    writeFileSync(out, partSvg(assets[0].text, meta, parsePartSpec(part)))
    console.log(`wrote ${out} (${part})`)
  }
  if (pose) {
    if (assets.length !== 1 || !out) throw new Error('--pose needs one asset and --out')
    const meta = results[0].meta
    if (!meta) throw new Error('the asset has no readable metadata')
    writeFileSync(out, posedSvg(assets[0].text, meta, pose, results[0].shapes))
    console.log(`wrote ${out} (${pose})`)
  }
  const text = formatReport(results)
  if (report) writeFileSync(report, `${text}\n`)
  if (json)
    console.log(
      JSON.stringify(
        results.map(({ meta: _meta, shapes: _shapes, pixel: _pixel, ...r }) => ({
          ...r,
          verdict: verdict(r),
        })),
        null,
        2,
      ),
    )
  else console.log(text)
  return results.some((r) => r.errors.length) ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
