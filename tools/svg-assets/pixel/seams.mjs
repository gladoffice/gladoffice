#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Tile seams across pixel assets (README.md in this folder, "Tiles"; docs/spec/svg-asset-library.md,
// section 15, tile-seam): pieces of one set that can sit side by side have the same facing
// edges, frame by frame; a lone fill or wrap-x tile whose opposite edges differ warns.
//   node tools/svg-assets/pixel/seams.mjs <file.px | folder>... [--report report.md]
// Give every folder that holds pieces of the sets (approved pieces too). Exit code 1 on any error.

import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { collectPx, compilePx, loadPalettes } from './px.mjs'
import { takeFlag } from './build.mjs'

const H_PAIRS = {
  slice9: [
    ['top-left', 'top'],
    ['top', 'top'],
    ['top', 'top-right'],
    ['left', 'fill'],
    ['fill', 'fill'],
    ['fill', 'right'],
    ['bottom-left', 'bottom'],
    ['bottom', 'bottom'],
    ['bottom', 'bottom-right'],
  ],
  slice3: [
    ['left', 'middle'],
    ['middle', 'middle'],
    ['middle', 'right'],
  ],
}
const V_PAIRS = {
  slice9: [
    ['top-left', 'left'],
    ['left', 'left'],
    ['left', 'bottom-left'],
    ['top', 'fill'],
    ['fill', 'fill'],
    ['fill', 'bottom'],
    ['top-right', 'right'],
    ['right', 'right'],
    ['right', 'bottom-right'],
  ],
  slice3: [],
}
H_PAIRS.edge13 = H_PAIRS.slice9
V_PAIRS.edge13 = V_PAIRS.slice9

const column = (pixels, x) => pixels.map((row) => row[x])
const edge = (pixels, side) =>
  side === 'left'
    ? column(pixels, 0)
    : side === 'right'
      ? column(pixels, pixels[0].length - 1)
      : side === 'top'
        ? pixels[0]
        : pixels[pixels.length - 1]
const differ = (a, b) =>
  a.length !== b.length ? Math.max(a.length, b.length) : a.filter((v, i) => v !== b[i]).length

/**
 * `tile-seam` across assets (section 15): `tiles` are `{ id, tile, frames }` from
 * checkPixel. Returns problems by id: `{ errors: [...], warnings: [...] }`. Pieces of one
 * set that can sit side by side must have the same facing edges, frame by frame; a lone
 * `fill` or `wrap-x` tile whose opposite edges differ warns.
 */
export function checkTileSeams(tiles) {
  const out = new Map()
  const add = (id, kind, message) => {
    if (!out.has(id)) out.set(id, { errors: [], warnings: [] })
    out.get(id)[kind].push({ rule: 'tile-seam', message })
  }
  const sets = new Map()
  for (const t of tiles) {
    if (!t.tile) continue
    const { kind, set, piece } = t.tile
    if (set && piece && H_PAIRS[kind]) {
      const key = `${kind} ${set}`
      if (!sets.has(key)) sets.set(key, new Map())
      sets.get(key).set(piece, t)
    } else if (kind === 'fill' || kind === 'wrap-x') {
      t.frames.forEach((f, i) => {
        const at = t.frames.length > 1 ? ` (frame ${f.name})` : ''
        const lr = differ(edge(f.pixels, 'left'), edge(f.pixels, 'right'))
        if (lr) add(t.id, 'warnings', `left and right edges differ in ${lr} pixels${at}`)
        const tb = kind === 'fill' ? differ(edge(f.pixels, 'top'), edge(f.pixels, 'bottom')) : 0
        if (tb) add(t.id, 'warnings', `top and bottom edges differ in ${tb} pixels${at}`)
        return i
      })
    }
  }
  for (const [key, pieces] of sets) {
    const kind = key.split(' ')[0]
    const compare = (pairs, from, to, word) => {
      for (const [a, b] of pairs) {
        const A = pieces.get(a)
        const B = pieces.get(b)
        if (!A || !B) continue
        const n = A.frames.length === B.frames.length ? A.frames.length : 1
        for (let i = 0; i < n; i++) {
          const d = differ(edge(A.frames[i].pixels, from), edge(B.frames[i].pixels, to))
          if (d)
            add(
              A.id,
              'errors',
              `${a}'s ${from} edge and ${b}'s ${to} edge (${word}) differ in ${d} pixels${n > 1 ? ` in frame ${i + 1}` : ''}`,
            )
        }
      }
    }
    compare(H_PAIRS[kind], 'right', 'left', 'side by side')
    compare(V_PAIRS[kind], 'bottom', 'top', 'one above the other')
  }
  return out
}

function main(argv) {
  const args = [...argv]
  const report = takeFlag(args, '--report')
  if (!args.length) {
    console.error('usage: seams.mjs <file.px | folder>... [--report report.md]')
    return 2
  }
  const palettes = loadPalettes()
  const tiles = []
  const broken = []
  const files = collectPx(args)
  if (!files.length) throw new Error(`no .px file in ${args.join(', ')}`)
  for (const file of files) {
    const { asset } = compilePx(readFileSync(file, 'utf8'), palettes)
    if (!asset) broken.push(`- error px: ${file} does not compile (validate.mjs says why)`)
    if (asset?.tile) tiles.push({ id: asset.id, tile: asset.tile, frames: asset.frames })
  }
  const found = checkTileSeams(tiles)
  let errors = broken.length
  const lines = ['# Tile seams', '', `${tiles.length} tiles checked.`, '', ...broken]
  for (const [id, { errors: e, warnings: w }] of [...found].sort()) {
    errors += e.length
    lines.push(`## ${id}`, '')
    for (const p of e) lines.push(`- error tile-seam: ${p.message}`)
    for (const p of w) lines.push(`- warning tile-seam: ${p.message}`)
    lines.push('')
  }
  if (!found.size) lines.push('No seam problems.')
  const text = lines.join('\n')
  if (report) writeFileSync(report, `${text}\n`)
  console.log(text)
  return errors ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
