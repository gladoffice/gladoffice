#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Makes the picture of a pixel asset (README.md in this folder; svg-asset-library.md
// section 15, Pictures): each `.px` becomes `<id>.png`, a PNG at the grid size for a still, an
// APNG at the grid size that plays the first clip, looping, for an animated asset.
//   node tools/svg-assets/pixel/raster.mjs <file.px | folder>... [--out <dir>] [--palettes <dir>]
// Without --out, the picture is written beside its `.px`. Exit code 1 when a file has errors
// (nothing is written for it). Node 20 or later, no dependencies, no network.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { formatProblem, takeFlag } from './build.mjs'
import { gridRgba } from './compose.mjs'
import { encodeApng, encodePng } from './png.mjs'
import { collectPx, compilePx, loadPalettes, paletteColours } from './px.mjs'

/** A clip's slots as `{ name, slots }`, consecutive repeats of a frame merged. */
function merged(names) {
  /** @type {{ name: string, slots: number }[]} */
  const out = []
  for (const name of names) {
    const last = out.at(-1)
    if (last?.name === name) last.slots++
    else out.push({ name, slots: 1 })
  }
  return out
}

/**
 * The APNG frames of an animated asset (`{ name, slots }`): the slots of the first clip in
 * play order that shows two frames or more (a first clip that holds one frame, `idle =
 * closed`, is passed over for the next), consecutive repeats of a frame merged; when no clip
 * moves, every frame once in file order.
 * @param {{ clips: Record<string, string[]>, frames: { name: string }[] }} asset
 */
export function clipFrames(asset) {
  for (const names of Object.values(asset.clips)) {
    const frames = merged(names)
    if (frames.length > 1) return frames
  }
  return merged(asset.frames.map((f) => f.name))
}

/**
 * The picture of a compiled asset (`compilePx(...).asset`) in its palette: a PNG for a still,
 * an APNG for an animated asset (`clipFrames`). Returns `{ png, frames }`, `frames` the APNG
 * frames, or one for a still.
 */
export function assetPicture(asset, palette) {
  const colours = paletteColours(palette)
  const [width, height] = asset.grid
  const rgbaOf = (frame) =>
    gridRgba({
      width,
      height,
      pixels: frame.pixels.map((row) => row.map((ref) => (ref === null ? null : colours.get(ref)))),
    })
  const byName = new Map(asset.frames.map((f) => [f.name, f]))
  const frames = asset.frames.length > 1 ? clipFrames(asset) : []
  if (frames.length < 2) {
    const frame = asset.frames[0]
    return {
      png: encodePng(rgbaOf(frame), width, height),
      frames: [{ name: frame.name, slots: 1 }],
    }
  }
  const png = encodeApng(
    frames.map(({ name, slots }) => ({
      rgba: rgbaOf(byName.get(name)),
      delay: [slots, asset.fps],
    })),
    width,
    height,
  )
  return { png, frames }
}

/**
 * Parses, checks and rasterises a `.px` text. Returns `{ errors, warnings, asset, png, frames }`;
 * `png` is null when the `.px` has errors.
 */
export function rasterPx(text, palettes, options) {
  const result = compilePx(text, palettes, options)
  if (!result.svg) return { ...result, png: null, frames: [] }
  return { ...result, ...assetPicture(result.asset, palettes[result.asset.palette]) }
}

function main(argv) {
  const args = [...argv]
  const out = takeFlag(args, '--out')
  const paletteDir = takeFlag(args, '--palettes')
  if (!args.length) {
    console.error('usage: raster.mjs <file.px | folder>... [--out dir] [--palettes dir]')
    return 2
  }
  const palettes = loadPalettes(paletteDir)
  let failed = 0
  for (const file of collectPx(args)) {
    const r = rasterPx(readFileSync(file, 'utf8'), palettes, { expectId: basename(file, '.px') })
    if (!r.png) {
      failed++
      console.log(`FAIL ${file}`)
      for (const p of r.errors) console.log(formatProblem('error', p))
      continue
    }
    const dir = out ?? dirname(file)
    mkdirSync(dir, { recursive: true })
    const path = join(dir, `${r.asset.id}.png`)
    writeFileSync(path, r.png)
    console.log(`wrote ${path}${r.frames.length > 1 ? ` (APNG, ${r.frames.length} frames)` : ''}`)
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
