#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Checks SVG asset files against docs/spec/svg-asset-library.md.
//   node tools/svg-assets/check.mjs <file.svg | folder>... [--json] [--report <file.md>]
//   node tools/svg-assets/check.mjs <file.svg> --pose <pose id> --out <posed.svg>
// Node 20 or later, no dependencies, no network. Exit code 1 when any asset fails.

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { posedSvg } from './lib/pose.mjs'
import { checkAsset } from './lib/rules.mjs'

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
  const json = args.includes('--json')
  if (json) args.splice(args.indexOf('--json'), 1)
  const report = take('--report')
  const pose = take('--pose')
  const out = take('--out')
  if (!args.length) {
    console.error(
      'usage: check.mjs <file.svg | folder>... [--json] [--report file.md] [--pose id --out file.svg]',
    )
    return 2
  }
  const files = collectFiles(args)
  const results = files.map((file) => checkAsset(readFileSync(file, 'utf8'), file))
  if (pose) {
    if (files.length !== 1 || !out) throw new Error('--pose needs one file and --out')
    const meta = results[0].meta
    if (!meta) throw new Error('the asset has no readable metadata')
    writeFileSync(out, posedSvg(readFileSync(files[0], 'utf8'), meta, pose, results[0].shapes))
    console.log(`wrote ${out} (${pose})`)
  }
  const text = formatReport(results)
  if (report) writeFileSync(report, `${text}\n`)
  if (json)
    console.log(
      JSON.stringify(
        results.map(({ meta: _meta, shapes: _shapes, ...r }) => ({ ...r, verdict: verdict(r) })),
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
