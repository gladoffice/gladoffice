// SPDX-License-Identifier: Apache-2.0
// The rules of docs/spec/svg-asset-library.md, section 15 (pixel assets): the checker reads
// the art pixels back from a pixel asset's SVG, rebuilds it with the `.px` converter
// (tools/svg-assets/pixel) and fails anything that is not that build, so every rule of the
// `.px` format holds for the SVG; then the cross-asset tile seams and the moss-4 warning.

import { compilePx, loadPalettes, mossLevel, paletteColours } from '../pixel/px.mjs'
import { freeLetter, writePx } from '../pixel/px-edit.mjs'

export { checkTileSeams } from '../pixel/seams.mjs'

const PALETTES = loadPalettes()
/** Categories that only the pixel style has (section 15). */
export const PIXEL_CATEGORIES = [
  'people',
  'animals',
  'objects',
  'vehicles',
  'buildings',
  'nature',
  'symbols',
  'tiles',
]
const RECT = /M(\d+) (\d+)h(\d+)v(\d+)h-(\d+)z/y
/** Touching pixels of two materials in one moss shade: warn from this many, and this share. */
const MOSS_CONTACTS = 12
const MOSS_SHARE = 0.75
/** Linework is dark on purpose: its contacts never count. */
const MOSS_SKIP = new Set(['ink', 'outline'])

/** The metadata is a pixel asset's (section 15). */
export const isPixel = (meta) => meta?.style === 'pixel'

const tileText = (t) =>
  t && [t.kind, t.set && `set ${t.set}`, t.piece && `piece ${t.piece}`].filter(Boolean).join(' ')

/**
 * The frames of a pixel SVG as colour references (`null` transparent): `{ frames, problems }`.
 * Each frame is `{ name, pixels }`; problems are `pixel-source` and `pixel-palette` errors.
 */
export function readPixelFrames(root, [W, H], palette) {
  const problems = []
  const problem = (rule, message, line) => problems.push({ rule, message, line })
  const colours = palette ? paletteColours(palette) : new Map()
  const kids = root.children.slice(1)
  const groups = kids.filter((n) => n.name === 'g')
  const blocks = groups.length
    ? groups.map((g) => ({ name: g.attrs.get('data-gladoffice-skin') ?? null, nodes: g.children }))
    : [{ name: null, nodes: kids }]
  if (groups.length && groups.length !== kids.length)
    problem('pixel-source', 'an animated pixel asset holds only frame groups after <metadata>')
  const frames = blocks.map(({ name, nodes }) => {
    const pixels = Array.from({ length: H }, () => Array(W).fill(null))
    for (const node of nodes) {
      if (node.name !== 'path') {
        problem('pixel-source', `<${node.name}>: a pixel asset draws only <path>`, node.line)
        continue
      }
      const ref = node.attrs.get('data-gladoffice-swatch')
      const fill = node.attrs.get('fill')
      if (!ref || !colours.has(ref))
        problem('pixel-palette', `swatch "${ref}" is not a colour of ${palette?.id}`, node.line)
      else if (fill?.toUpperCase() !== colours.get(ref))
        problem('pixel-palette', `${ref} is ${colours.get(ref)}, not ${fill}`, node.line)
      const d = node.attrs.get('d') ?? ''
      RECT.lastIndex = 0
      while (RECT.lastIndex < d.length) {
        const m = RECT.exec(d)
        if (!m) {
          problem(
            'pixel-source',
            'a path is whole-pixel rectangles: M x y h w v h h -w z',
            node.line,
          )
          break
        }
        const [x, y, w, h, back] = m.slice(1).map(Number)
        if (back !== w || x + w > W || y + h > H || !w || !h) {
          problem(
            'pixel-source',
            `a rectangle at ${x},${y} leaves the grid or does not close`,
            node.line,
          )
          continue
        }
        for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) pixels[yy][xx] = ref
      }
    }
    return { name, pixels }
  })
  return { frames, problems }
}

/** The `.px` text of a pixel asset read back from its SVG (letters given per colour). */
function pxText(meta, frames) {
  const legend = new Map([['.', null]])
  const letterOf = new Map()
  for (const f of frames)
    for (const row of f.pixels)
      for (const ref of row)
        if (ref !== null && !letterOf.has(ref)) {
          const letter = freeLetter(legend, ref)
          legend.set(letter, ref)
          letterOf.set(ref, letter)
        }
  const p = meta.pixel ?? {}
  const header = [
    ['id', meta.id],
    ['name', meta.name],
    ['tags', (meta.tags ?? []).join(', ')],
    ['category', meta.category],
    ['view', meta.view === 'top-down' ? 'top' : meta.view],
    ['grid', (p.grid ?? []).join('x')],
    ['palette', p.palette],
  ]
  if (p.tile) header.push(['tile', tileText(p.tile)])
  if (p.frames) {
    header.push(['fps', p.frames.fps])
    for (const [clip, names] of Object.entries(p.frames.clips ?? {}))
      header.push(['clip', `${clip} = ${names.join(' ')}`])
  }
  header.push(['author', meta.author])
  return writePx({
    header,
    legend: [...legend].filter(([l]) => l !== '.'),
    frames: frames.map((f) => ({
      name: f.name,
      rows: f.pixels.map((row) =>
        row.map((ref) => (ref === null ? '.' : letterOf.get(ref))).join(''),
      ),
    })),
  })
}

/**
 * Checks a pixel asset (section 15). `root` is the parsed SVG root, `meta` its metadata.
 * Adds to `errors` and `warnings`; returns the pixels read back (`{ frames, tile, palette }`)
 * for the cross-asset seam check, or null.
 */
export function checkPixel({ root, meta, text, file, error, warn }) {
  const p = meta.pixel
  if (!p || !Array.isArray(p.grid) || p.grid.length !== 2) {
    error('pixel', 'a pixel asset has a "pixel" field with its grid, zoom and palette')
    return null
  }
  const palette = PALETTES[p.palette]
  if (!palette) error('pixel-palette', `unknown palette "${p.palette}"`)
  const read = readPixelFrames(root, p.grid, palette)
  for (const q of read.problems) error(q.rule, q.message, q.line)
  if (read.problems.length) return null
  const expectId = file
    .split(/[\\/]/)
    .pop()
    .replace(/\.svg$/, '')
  const built = compilePx(pxText(meta, read.frames), PALETTES, { expectId })
  for (const q of built.errors) error(q.rule, q.message)
  for (const q of built.warnings) if (q.rule !== 'legend') warn(q.rule, q.message)
  // The packed pixel SVGs use the previous converter's metadata, with the same pixels.
  const current =
    meta.format === 1 && meta.schema === undefined
      ? text
          .replace('"format":1,', '"format":"glad-svg-asset","schema":1,')
          .replace('"view":"top-down"', '"view":"top"')
      : text
  if (built.svg && built.svg !== current)
    error(
      'pixel-source',
      'the file is not what the converter makes of its pixels: build it from its .px with tools/svg-assets/pixel/build.mjs',
    )
  if (palette) mossWarnings(read.frames[0].pixels, paletteColours(palette), warn)
  return { id: meta.id, tile: p.tile ?? null, frames: read.frames }
}

/** `pixel-moss`: two touching materials that fall to one moss-4 shade (section 15). */
function mossWarnings(pixels, colours, warn) {
  const pairs = new Map()
  const touch = (a, b) => {
    if (a === null || b === null) return
    const [fa, fb] = [a.split('.')[0], b.split('.')[0]]
    if (fa === fb || MOSS_SKIP.has(fa) || MOSS_SKIP.has(fb)) return
    const key = [fa, fb].sort().join(' and ')
    const entry = pairs.get(key) ?? { all: 0, same: 0 }
    entry.all++
    if (mossLevel(colours.get(a)) === mossLevel(colours.get(b))) entry.same++
    pairs.set(key, entry)
  }
  pixels.forEach((row, y) =>
    row.forEach((ref, x) => {
      if (x + 1 < row.length) touch(ref, row[x + 1])
      if (y + 1 < pixels.length) touch(ref, pixels[y + 1][x])
    }),
  )
  const flat = [...pairs].filter(([, e]) => e.same >= MOSS_CONTACTS && e.same / e.all >= MOSS_SHARE)
  if (flat.length)
    warn(
      'pixel-moss',
      `in moss-4 these touching materials fall to one shade: ${flat.map(([k, e]) => `${k} (${e.same} of ${e.all} contacts)`).join('; ')}`,
    )
}
