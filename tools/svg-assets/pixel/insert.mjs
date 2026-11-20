#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Prints the native elements a template places for a pixel asset or a composed `.pxmap`
// (docs/spec/svg-asset-library.md, 15, Insert for templates), made by the app's own converter
// (packages/artboard/src/media/svg-asset-native.ts) so a template gets what the host's insert
// makes: whole multiples of the grid, a part group per frame, the clip as hold keyframes.
//   node tools/svg-assets/pixel/insert.mjs <asset-id | map.pxmap> [<file.px | folder>...]
//     [--scale k] [--x n] [--y n] [--clip name] [--flip] [--palette moss-4] [--frame f]
//     [--prefix id] [--library dir | none] [--packs packs.json] [--out file.json]
// Node 22.18 or later: the converter is TypeScript, loaded by Node's type stripping with a
// small resolve hook (extensionless imports, `@gladoffice/ui/swatches`); no dependencies.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { collectPx, compilePx, loadPalettes, parsePxmap, shadeOf } from './px.mjs'
import { composeMap, composedSvg, loadAssets } from './compose.mjs'
import { takeFlag } from './build.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const DEFAULT_LIBRARY = join(REPO_ROOT, 'apps/svg/library')
const DEFAULT_SOURCES = [join(REPO_ROOT, 'apps/svg/pixel-sources')]
const DEFAULT_PACKS = join(REPO_ROOT, 'packs.json')

let native
/** The converter and the path helpers, loaded once (TypeScript through Node's type stripping). */
async function loadNative() {
  if (native) return native
  const swatches = pathToFileURL(join(REPO_ROOT, 'packages/ui/src/swatches.ts')).href
  registerHooks({
    resolve(spec, context, next) {
      if (spec === '@gladoffice/ui/swatches') return { url: swatches, shortCircuit: true }
      // the app's sources import siblings without the extension, as the bundler allows
      if (context.parentURL?.endsWith('.ts') && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec))
        return next(`${spec}.ts`, context)
      return next(spec, context)
    },
  })
  const src = (path) => import(pathToFileURL(join(REPO_ROOT, 'packages/artboard/src', path)).href)
  const [converter, paths] = await Promise.all([
    src('media/svg-asset-native.ts'),
    src('utils/pathCommands.ts'),
  ])
  native = { ...converter, ...paths }
  return native
}

// ───────────────────────── reading the asset

/** the pack each library bundle is pinned to in packs.json (as the web build reads it) */
function bundlePacks(packsFile) {
  try {
    const lock = JSON.parse(readFileSync(packsFile, 'utf8'))
    const out = {}
    for (const [path, pin] of Object.entries(lock?.files ?? {})) {
      const bundle = /^apps\/svg\/library\/bundles\/([^/]+)\.json$/.exec(path)?.[1]
      if (bundle && typeof pin?.[2] === 'string') out[bundle] = pin[2].replace(/\.tar$/, '')
    }
    return out
  } catch {
    return {}
  }
}

/** `{ svg, pack? }` of a library asset: from the library's bundles, else built from its `.px` */
function readAsset(id, { library, packs, sources, palettes }) {
  const bundles = library && join(library, 'bundles')
  if (bundles && existsSync(bundles))
    for (const name of readdirSync(bundles).sort()) {
      if (!name.endsWith('.json')) continue
      const svg = JSON.parse(readFileSync(join(bundles, name), 'utf8')).assets?.[id]
      if (svg) return { svg, pack: bundlePacks(packs)[name.slice(0, -5)] }
    }
  const file = collectPx(sources).find((f) => basename(f, '.px') === id)
  if (!file) throw new Error(`not found: ${id}`)
  const r = compilePx(readFileSync(file, 'utf8'), palettes)
  if (!r.svg) throw new Error(`${file}: ${r.errors.map((e) => e.message).join('; ')}`)
  return { svg: r.svg }
}

const META = /(<gladoffice:asset[^>]*>)([\s\S]*?)(<\/gladoffice:asset>)/
const unescapeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const escapeXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** the SVG with its clip `clip` made the first, so the converter plays it */
function withClipFirst(svg, clip) {
  const m = META.exec(svg)
  const meta = m && JSON.parse(unescapeXml(m[2]))
  const clips = meta?.pixel?.frames?.clips
  if (!clips?.[clip])
    throw new Error(`no clip "${clip}" (clips: ${Object.keys(clips ?? {}).join(', ') || 'none'})`)
  meta.pixel.frames.clips = { [clip]: clips[clip], ...clips }
  return svg.replace(
    META,
    (_, open, __, close) => `${open}${escapeXml(JSON.stringify(meta))}${close}`,
  )
}

// ───────────────────────── shaping the elements

const r1 = (n) => Math.round(n * 10) / 10

function wholeScale(scale) {
  if (!Number.isInteger(scale) || scale < 1)
    throw new Error('--scale is a whole number of at least 1')
  return scale
}

/** `value` snapped to the nearest multiple of `k` */
const snap = (value, k) => Math.round((Number(value) || 0) / k) * k

/** every element mirrored left to right inside its parent's box (paths, pivots, rig points) */
function mirror(el, { absoluteCommands, commandsPath }) {
  if (el.pivot) el.pivot = [r1(100 - el.pivot[0]), el.pivot[1]]
  for (const bone of Object.values(el.assetRig?.bones ?? {})) {
    bone.pivot = [r1(100 - bone.pivot[0]), bone.pivot[1]]
    if (bone.end) bone.end = [r1(100 - bone.end[0]), bone.end[1]]
  }
  if (el.type === 'shape' && el.path)
    el.path = commandsPath(
      absoluteCommands(el.path).map((c) => ({
        ...c,
        pts: c.pts.map((v, i) => (i % 2 ? v : Math.round((100 - v) * 1000) / 1000)),
      })),
    )
  for (const c of el.children ?? []) {
    c.x = el.width - c.x - c.width
    mirror(c, { absoluteCommands, commandsPath })
  }
}

/** every fill and swatch colour as the four-shade palette's shade of the same lightness */
function recolour(el, palette) {
  if (el.type === 'shape' && typeof el.fill === 'string') el.fill = shadeOf(el.fill, palette)
  if (el.assetSwatches)
    el.assetSwatches = el.assetSwatches.map((s) => ({
      ...s,
      color: shadeOf(s.color, palette),
      ...(s.tones
        ? {
            tones: Object.fromEntries(
              Object.entries(s.tones).map(([t, c]) => [t, shadeOf(c, palette)]),
            ),
          }
        : {}),
    }))
  for (const c of el.children ?? []) recolour(c, palette)
}

/** ids `prefix`, `prefix-1`, `prefix-2`, … in document order */
function renumber(el, prefix) {
  let n = 0
  const walk = (e) => {
    e.id = n ? `${prefix}-${n}` : prefix
    n++
    for (const c of e.children ?? []) walk(c)
  }
  walk(el)
  return el
}

/** the converter's group at a whole scale, its grid's top left at the snapped (x, y) */
async function place(svg, grid, { scale = 4, x = 0, y = 0, flip, palette, prefix, note }) {
  const k = wholeScale(scale)
  const lib = await loadNative()
  const { group, frame } = lib.assetElements(svg, {
    box: { width: grid[0] * k, height: grid[1] * k },
  })
  if (flip) {
    group.x = frame.width - group.x - group.width
    mirror(group, lib)
  }
  if (palette) recolour(group, palette)
  const [X, Y] = [snap(x, k), snap(y, k)]
  if (X !== Number(x) || Y !== Number(y))
    note?.(`snapped (${x}, ${y}) to (${X}, ${Y}), multiples of ${k}`)
  group.x += X
  group.y += Y
  return renumber(group, prefix)
}

const gridOf = (svg) => {
  const m = META.exec(svg)
  const grid = m && JSON.parse(unescapeXml(m[2])).pixel?.grid
  if (grid?.length !== 2) throw new Error('not a pixel asset (no pixel.grid in its metadata)')
  return grid
}

const paletteOf = (id, palettes) => {
  if (!id) return undefined
  if (!palettes[id]) throw new Error(`unknown palette ${id}`)
  return palettes[id]
}

/**
 * A library pixel asset's native group (section 15, Insert for templates). Options: `library`
 * (folder, or null), `packs`, `sources` (`.px` files or folders), `scale`, `x`, `y`, `clip`,
 * `flip`, `palette` (id), `prefix`, `note` (called with a message when the position snapped).
 */
export async function insertAsset(id, opts = {}) {
  wholeScale(opts.scale ?? 4)
  const palettes = loadPalettes()
  const { svg: raw, pack } = readAsset(id, {
    library: opts.library === undefined ? DEFAULT_LIBRARY : opts.library,
    packs: opts.packs ?? DEFAULT_PACKS,
    sources: opts.sources ?? DEFAULT_SOURCES,
    palettes,
  })
  const svg = opts.clip ? withClipFirst(raw, opts.clip) : raw
  const group = await place(svg, gridOf(svg), {
    ...opts,
    palette: paletteOf(opts.palette, palettes),
    prefix: opts.prefix ?? id,
  })
  if (pack) group.assetPack = pack
  return group
}

/**
 * A `.pxmap` composed as compose.mjs does, as ONE plain group of one shape per colour that
 * records the ids it draws (`assetIds`). Options as insertAsset, plus `frame`; no clip or flip.
 */
export async function insertMap(mapFile, opts = {}) {
  wholeScale(opts.scale ?? 4)
  const palettes = loadPalettes()
  const map = parsePxmap(readFileSync(mapFile, 'utf8'), mapFile)
  const palette = paletteOf(opts.palette, palettes)
  const grid = composeMap(map, loadAssets(opts.sources ?? DEFAULT_SOURCES, palettes), {
    frame: opts.frame,
    palette,
  })
  if (grid.missing.length) throw new Error(`not found: ${grid.missing.join(', ')}`)
  const name = basename(mapFile).replace(/\.pxmap$/, '')
  const meta = escapeXml(JSON.stringify({ name, pixel: { grid: [grid.width, grid.height] } }))
  const svg = composedSvg(grid).replace(
    /^(<svg[^>]*>)/,
    `$1<metadata><gladoffice:asset>${meta}</gladoffice:asset></metadata>`,
  )
  const group = await place(svg, [grid.width, grid.height], {
    ...opts,
    flip: false,
    palette: undefined,
    prefix: opts.prefix ?? name,
  })
  // a map is not one asset: no swatches or rig to recolour or pose, only the ids it draws
  delete group.assetSwatches
  delete group.assetRig
  const used = new Set(Object.values(map.legend).filter(Boolean))
  group.assetIds = [...used].sort()
  return group
}

/** The command line: `{ code, text }` (the JSON, or the usage or error message). */
export async function run(argv) {
  const args = [...argv]
  const flip = args.includes('--flip')
  if (flip) args.splice(args.indexOf('--flip'), 1)
  const flags = {}
  for (const f of [
    'out',
    'scale',
    'x',
    'y',
    'clip',
    'palette',
    'frame',
    'prefix',
    'library',
    'packs',
  ])
    flags[f] = takeFlag(args, `--${f}`)
  const [target, ...sources] = args
  if (!target)
    return {
      code: 2,
      text: 'usage: insert.mjs <asset-id | map.pxmap> [<file.px | folder>...] [--scale k] [--x n] [--y n] [--clip name] [--flip] [--palette moss-4] [--frame f] [--prefix id] [--library dir|none] [--packs packs.json] [--out file.json]',
    }
  const notes = []
  const opts = {
    scale: flags.scale === undefined ? 4 : Number(flags.scale),
    x: flags.x ?? 0,
    y: flags.y ?? 0,
    clip: flags.clip,
    flip,
    palette: flags.palette,
    frame: flags.frame,
    prefix: flags.prefix,
    library: flags.library === 'none' ? null : flags.library,
    packs: flags.packs,
    sources: sources.length ? sources : undefined,
    note: (n) => notes.push(n),
  }
  try {
    const el = target.endsWith('.pxmap')
      ? await insertMap(target, opts)
      : await insertAsset(target, opts)
    const text = `${JSON.stringify(el, null, 2)}\n`
    if (flags.out) writeFileSync(flags.out, text)
    return { code: 0, text: flags.out ? `wrote ${flags.out}` : text, notes }
  } catch (e) {
    return { code: /^not found/.test(e.message) ? 1 : 2, text: e.message, notes }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { code, text, notes = [] } = await run(process.argv.slice(2))
  for (const n of notes) console.error(n)
  if (code) console.error(text)
  else process.stdout.write(text.endsWith('\n') ? text : `${text}\n`)
  process.exitCode = code
}
