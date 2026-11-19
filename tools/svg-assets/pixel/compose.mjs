#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Composes a `.pxmap` (README.md in this folder) into ONE picture: a crisp SVG in art pixels,
// or a PNG scaled up by a whole number with nearest-neighbour pixels. Templates and pictures
// use it instead of many single tiles side by side (no hairline seams at fractional zoom).
//   node tools/svg-assets/pixel/compose.mjs <map.pxmap> <file.px | folder>... --out <file.svg|file.png>
//     [--scale k] [--frame <name | number>] [--palette moss-4]
// --scale: PNG only, the whole factor (default: the map's zoom); --frame: the frame of every
// animated asset (default the first; a number counts from 1); --palette: every colour replaced
// by the four-shade palette's shade of the same lightness (as the contact sheet's moss view).
// Zero dependencies on purpose (the tools travel alone in the drawers' packages), so the PNG
// writer is its own small one rather than packages/viewer-paged's encodePng.

import { readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'
import {
  collectPx,
  compilePx,
  loadPalettes,
  mergeRects,
  paletteColours,
  parsePxmap,
  shadeOf,
  zoomFor,
} from './px.mjs'
import { takeFlag } from './build.mjs'

/**
 * The map as a grid of colours (`#RRGGBB` or null), `{ width, height, pixels, missing }`.
 * `assets` maps id → compiled asset (`compilePx(...).asset`) with its palette's colours.
 */
export function composeMap(map, assets, { frame, palette } = {}) {
  const [cw, ch] = map.cell
  const cols = Math.max(0, ...map.rows.map((r) => r.length))
  const width = cols * cw
  const height = map.rows.length * ch
  const pixels = Array.from({ length: height }, () => Array(width).fill(null))
  const missing = new Set()
  map.rows.forEach((row, cy) =>
    [...row].forEach((letter, cx) => {
      const id = map.legend[letter]
      if (!id) return
      const entry = assets.get(id)
      if (!entry) return missing.add(id)
      const { asset, colours } = entry
      const f =
        frame === undefined
          ? asset.frames[0]
          : /^\d+$/.test(String(frame))
            ? (asset.frames[Number(frame) - 1] ?? asset.frames[0])
            : (asset.frames.find((x) => x.name === frame) ?? asset.frames[0])
      f.pixels.forEach((r, y) =>
        r.forEach((ref, x) => {
          const X = cx * cw + x
          const Y = cy * ch + y
          if (ref === null || X >= width || Y >= height) return
          const hex = colours.get(ref)
          pixels[Y][X] = palette ? shadeOf(hex, palette) : hex
        }),
      )
    }),
  )
  return { width, height, pixels, missing: [...missing] }
}

/** A composed grid as an SVG in art pixels: one path per colour, crisp edges. */
export function composedSvg({ width, height, pixels }) {
  const k = zoomFor([width, height])
  const paths = [...mergeRects(pixels)]
    .filter(([hex]) => hex !== null)
    .map(
      ([hex, rects]) =>
        `<path fill="${hex}" d="${rects.map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h-${w}z`).join('')}"/>`,
    )
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * k}" height="${height * k}" shape-rendering="crispEdges">\n${paths.join('\n')}\n</svg>\n`
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'latin1')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

/** A composed grid as an RGBA PNG, every art pixel a `scale` × `scale` square. */
export function composedPng({ width, height, pixels }, scale = 1) {
  const W = width * scale
  const H = height * scale
  const raw = Buffer.alloc((W * 4 + 1) * H)
  for (let Y = 0; Y < H; Y++) {
    const row = pixels[Math.floor(Y / scale)]
    const at = Y * (W * 4 + 1)
    for (let X = 0; X < W; X++) {
      const hex = row[Math.floor(X / scale)]
      if (hex === null) continue
      const o = at + 1 + X * 4
      raw[o] = parseInt(hex.slice(1, 3), 16)
      raw[o + 1] = parseInt(hex.slice(3, 5), 16)
      raw[o + 2] = parseInt(hex.slice(5, 7), 16)
      raw[o + 3] = 255
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(W, 0)
  ihdr.writeUInt32BE(H, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Compiled assets of the given `.px` paths by id, with their palette colours. */
export function loadAssets(paths, palettes = loadPalettes()) {
  const out = new Map()
  for (const file of collectPx(paths)) {
    const { asset } = compilePx(readFileSync(file, 'utf8'), palettes)
    if (asset) out.set(asset.id, { asset, colours: paletteColours(palettes[asset.palette]) })
  }
  return out
}

function main(argv) {
  const args = [...argv]
  const out = takeFlag(args, '--out')
  const scale = takeFlag(args, '--scale')
  const frame = takeFlag(args, '--frame') ?? undefined
  const paletteId = takeFlag(args, '--palette')
  const [mapFile, ...paths] = args
  if (!mapFile || !paths.length || !out || !/\.(svg|png)$/.test(out)) {
    console.error(
      'usage: compose.mjs <map.pxmap> <file.px | folder>... --out <file.svg|file.png> [--scale k] [--frame f] [--palette moss-4]',
    )
    return 2
  }
  const palettes = loadPalettes()
  const palette = paletteId ? palettes[paletteId] : undefined
  if (paletteId && !palette) throw new Error(`unknown palette ${paletteId}`)
  const map = parsePxmap(readFileSync(mapFile, 'utf8'), mapFile)
  const grid = composeMap(map, loadAssets(paths, palettes), { frame, palette })
  if (grid.missing.length) {
    console.error(`not found: ${grid.missing.join(', ')}`)
    return 1
  }
  const k = Number(scale ?? map.zoom)
  if (!Number.isInteger(k) || k < 1) throw new Error('--scale is a whole number of at least 1')
  writeFileSync(out, out.endsWith('.svg') ? composedSvg(grid) : composedPng(grid, k))
  console.log(`wrote ${out}: ${grid.width}x${grid.height} art pixels`)
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
