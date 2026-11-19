#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Builds pixel assets: each `.px` file becomes `<id>.svg` (README.md in this folder).
//   node tools/svg-assets/pixel/build.mjs <file.px | folder>... [--out <dir>] [--palettes <dir>]
// Without --out, the SVG is written beside its `.px`. Exit code 1 when a file has errors
// (nothing is written for it). Node 20 or later, no dependencies, no network.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { collectPx, compilePx, loadPalettes } from './px.mjs'

export function takeFlag(args, flag) {
  const i = args.indexOf(flag)
  if (i === -1) return undefined
  const [, value] = args.splice(i, 2)
  if (!value) throw new Error(`${flag} needs a value`)
  return value
}

export function formatProblem(kind, p) {
  return `  ${kind} [${p.rule}]${p.line ? ` line ${p.line}` : ''}: ${p.message}`
}

function main(argv) {
  const args = [...argv]
  const out = takeFlag(args, '--out')
  const paletteDir = takeFlag(args, '--palettes')
  if (!args.length) {
    console.error('usage: build.mjs <file.px | folder>... [--out dir] [--palettes dir]')
    return 2
  }
  const palettes = loadPalettes(paletteDir)
  let failed = 0
  for (const file of collectPx(args)) {
    const expectId = basename(file, '.px')
    const r = compilePx(readFileSync(file, 'utf8'), palettes, { expectId })
    if (!r.svg) {
      failed++
      console.log(`FAIL ${file}`)
      for (const p of r.errors) console.log(formatProblem('error', p))
      continue
    }
    const dir = out ?? dirname(file)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, `${r.asset.id}.svg`), r.svg)
    console.log(
      `built ${join(dir, `${r.asset.id}.svg`)}${r.warnings.length ? ` (${r.warnings.length} warnings)` : ''}`,
    )
    for (const p of r.warnings) console.log(formatProblem('warning', p))
  }
  return failed ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
