#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Checks a pixel-art picture (a composed map or a post-processed image, PNG): every
// `scale` × `scale` block is one colour (true pixels, no blur or uneven pixel sizes), every
// colour is one of the given palettes' (transparent pixels allowed), the size divides by the
// scale, and the file is at most --max-kb.
//   node tools/svg-assets/pixel/check-picture.mjs <file.png>... --scale k --palette <id>[,<id>]
//     [--max-kb 400] [--json]
// Zero dependencies (the tools travel alone in the drawers' packages). Exit code 1 on a failure.

import { readFileSync, statSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'
import { loadPalettes, paletteColours } from './px.mjs'
import { takeFlag } from './build.mjs'

/** An 8-bit RGB or RGBA, non-interlaced PNG as `{ width, height, rgba }`. */
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG')
  let at = 8
  let width = 0
  let height = 0
  let type = 0
  const idat = []
  while (at < buf.length) {
    const len = buf.readUInt32BE(at)
    const kind = buf.toString('latin1', at + 4, at + 8)
    const data = buf.subarray(at + 8, at + 8 + len)
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      type = data[9]
      if (data[8] !== 8 || ![2, 6].includes(type) || data[12] !== 0)
        throw new Error('only 8-bit RGB or RGBA PNGs without interlacing are read')
    } else if (kind === 'IDAT') idat.push(data)
    at += 12 + len
  }
  const bpp = type === 6 ? 4 : 3
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const out = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0
      const b = y ? out[(y - 1) * stride + x] : 0
      const c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0
      const p = a + b - c
      const pred =
        filter === 0
          ? 0
          : filter === 1
            ? a
            : filter === 2
              ? b
              : filter === 3
                ? (a + b) >> 1
                : Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
                  ? a
                  : Math.abs(p - b) <= Math.abs(p - c)
                    ? b
                    : c
      out[y * stride + x] = (line[x] + pred) & 0xff
    }
  }
  const rgba = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    out.copy(rgba, i * 4, i * bpp, i * bpp + 3)
    rgba[i * 4 + 3] = bpp === 4 ? out[i * bpp + 3] : 255
  }
  return { width, height, rgba }
}

/** Problems of one decoded picture (strings; empty = pass). */
export function checkPicture({ width, height, rgba }, { scale, colours }) {
  const problems = []
  if (width % scale || height % scale)
    problems.push(`${width}x${height} is not a whole number of ${scale} px art pixels`)
  const hex = (i) =>
    rgba[i + 3] === 0
      ? null
      : rgba[i + 3] !== 255
        ? 'partial'
        : `#${[0, 1, 2].map((k) => rgba[i + k].toString(16).padStart(2, '0')).join('')}`.toUpperCase()
  let mixed = 0
  let partial = 0
  const foreign = new Set()
  for (let by = 0; by + scale <= height; by += scale)
    for (let bx = 0; bx + scale <= width; bx += scale) {
      const first = hex((by * width + bx) * 4)
      let same = true
      for (let y = by; y < by + scale && same; y++)
        for (let x = bx; x < bx + scale; x++)
          if (hex((y * width + x) * 4) !== first) {
            same = false
            break
          }
      if (!same) mixed++
      if (first === 'partial') partial++
    }
  for (let i = 0; i < width * height * 4; i += 4) {
    const c = hex(i)
    if (c !== null && c !== 'partial' && !colours.has(c)) foreign.add(c)
  }
  if (mixed) problems.push(`${mixed} art pixels are not one colour (blur or uneven pixel sizes)`)
  if (partial) problems.push(`${partial} art pixels are partly transparent`)
  if (foreign.size)
    problems.push(
      `${foreign.size} colours outside the palette: ${[...foreign].slice(0, 8).join(', ')}`,
    )
  return problems
}

function main(argv) {
  const args = [...argv]
  const json = args.includes('--json') && args.splice(args.indexOf('--json'), 1)
  const scale = Number(takeFlag(args, '--scale'))
  const ids = (takeFlag(args, '--palette') ?? '').split(',').filter(Boolean)
  const maxKb = Number(takeFlag(args, '--max-kb') ?? 400)
  if (!args.length || !Number.isInteger(scale) || scale < 1 || !ids.length) {
    console.error(
      'usage: check-picture.mjs <file.png>... --scale k --palette <id>[,<id>] [--max-kb 400] [--json]',
    )
    return 2
  }
  const palettes = loadPalettes()
  const colours = new Set()
  for (const id of ids) {
    if (!palettes[id]) throw new Error(`unknown palette ${id}`)
    for (const c of paletteColours(palettes[id]).values()) colours.add(c)
  }
  const results = args.map((file) => {
    const problems = checkPicture(decodePng(readFileSync(file)), { scale, colours })
    const kb = statSync(file).size / 1024
    if (kb > maxKb) problems.push(`${kb.toFixed(0)} KB is over ${maxKb} KB`)
    return { file, problems }
  })
  if (json) console.log(JSON.stringify(results, null, 2))
  else
    for (const r of results)
      console.log(`${r.file}: ${r.problems.length ? `FAIL\n  ${r.problems.join('\n  ')}` : 'PASS'}`)
  return results.some((r) => r.problems.length) ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
