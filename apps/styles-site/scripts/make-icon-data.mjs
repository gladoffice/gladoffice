#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Writes src/help/lib/format-icon-data.ts (docs/spec/help-site.md, Icons): the
 * Lucide glyphs (ISC) the format icons, app tiles and pages draw, and the label letters
 * (Barlow Semi Condensed Bold, OFL, from the font site's files in packages/fonts/hosted) as
 * plain path data, so format-icon.ts needs no dependency and its SVG no font. The glyphs are
 * the icon module's own and every `glyph` a content file of any language names (a translation
 * can still name a glyph the English dropped until it is translated again); a name Lucide does
 * not have stops the build.
 *   node apps/styles-site/scripts/make-icon-data.mjs [--check]
 * `--check` writes nothing and exits 1 when the file is out of date.
 */
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = join(SITE, '..', '..')
const OUT = join(SITE, 'src', 'help', 'lib', 'format-icon-data.ts')
const require = createRequire(join(REPO, 'package.json'))

/** the icon module's glyphs: categories, app tiles and page furniture */
const BASE = [
  // format categories (format-icon.ts, CATEGORIES)
  'text-align-start',
  'sheet',
  'presentation',
  'signature',
  'image',
  'pen-tool',
  'audio-lines',
  'music',
  'film',
  'book-open',
  'archive',
  'type',
  'code-xml',
  'pilcrow',
  'braces',
  'box',
  'mail',
  'calendar',
  'file',
  // app tiles (format-icon.ts, APPS)
  'file-text',
  'palette',
  'app-window',
  'file-archive',
  'notebook-text',
  'clapperboard',
  'book-copy',
  'drafting-compass',
  // page furniture
  'lock-keyhole',
  'arrow-right',
  'check',
  'x',
  'minus',
  'plus',
  // the GladOffice intro's cards (components/GladLine.astro)
  'shield-check',
  'download',
  'sparkles',
  // the desktop guide, held until the first desktop release (help-site.md, Guide pages)
  'monitor-down',
]

/** every `glyph` the content of any language names, with the files that name it */
function contentGlyphs() {
  const dir = join(SITE, 'src', 'help', 'content')
  const found = new Map()
  const walk = (d) => {
    if (!existsSync(d)) return
    for (const name of readdirSync(d)) {
      const path = join(d, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (name.endsWith('.json'))
        for (const m of readFileSync(path, 'utf8').matchAll(/"glyph"\s*:\s*"([^"]+)"/g)) {
          if (!found.has(m[1])) found.set(m[1], [])
          found.get(m[1]).push(path.slice(dir.length + 1))
        }
    }
  }
  walk(dir)
  return found
}

const fromContent = contentGlyphs()
const names = [...new Set([...BASE, ...[...fromContent.keys()].sort()])]
const lucideDir = join(dirname(require.resolve('lucide/package.json')), 'dist', 'esm', 'icons')
/** Lucide's other names of an icon (`history` is `rotate-ccw-clock`), from its index's exports */
const kebab = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .replace(/([a-zA-Z])(\d)/g, '$1-$2')
    .toLowerCase()
const aliases = new Map()
for (const m of readFileSync(join(lucideDir, '..', 'lucide.mjs'), 'utf8').matchAll(
  /export \{ ([^}]+) \} from '\.\/icons\/([a-z0-9-]+)\.mjs'/g,
))
  for (const n of m[1].matchAll(/default as (\w+)/g)) aliases.set(kebab(n[1]), m[2])
const fileOf = (n) => (existsSync(join(lucideDir, `${n}.mjs`)) ? n : aliases.get(n))
const unknown = names.filter((n) => !fileOf(n))
if (unknown.length) {
  for (const n of unknown)
    console.error(
      `Lucide has no icon "${n}"${fromContent.has(n) ? ` (${fromContent.get(n).join(', ')})` : ''}`,
    )
  process.exit(1)
}
const glyphs = {}
for (const name of names) {
  const mod = await import(pathToFileURL(join(lucideDir, `${fileOf(name)}.mjs`)).href)
  glyphs[name] = mod.default
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${v}"`)
          .join(' ')}/>`,
    )
    .join('')
}

// --- the label letters: Barlow Semi Condensed Bold, its Latin face ---------------------
const { decompress } = await import(pathToFileURL(require.resolve('woff2-encoder')).href)
const opentype = require('opentype.js')
const fontDir = join(REPO, 'packages', 'fonts', 'hosted', 'barlowsemicondensed')
const faces = JSON.parse(readFileSync(join(fontDir, 'faces.json'), 'utf8'))
let font
for (const face of faces.faces.filter(
  (f) => !f.italic && f.weight[0] <= 700 && f.weight[1] >= 700,
)) {
  const f = opentype.parse((await decompress(readFileSync(join(fontDir, face.file)))).buffer)
  if (f.charToGlyph('A').index && f.charToGlyph('7').index) font = f
}
if (!font) throw new Error('no Latin Barlow Semi Condensed Bold face in packages/fonts/hosted')
const r = (n) => Math.round(n)
const letters = {}
for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') {
  const g = font.charToGlyph(ch)
  // y up, in font units; the icon flips it. Points rounded to whole units, then written as
  // relative commands (the same points, shorter text)
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  const num = (v) => String(v)
  const pair = (x, y) => `${num(x - cx)}${y - cy < 0 ? '' : ' '}${num(y - cy)}`
  let d = ''
  for (const c of g.path.commands) {
    if (c.type === 'Z') {
      d += 'z'
      cx = sx
      cy = sy
      continue
    }
    const x = r(c.x)
    const y = r(c.y)
    if (c.type === 'M') {
      d += `${d ? 'm' : 'M'}${d ? pair(x, y) : `${x} ${y}`}`
      sx = x
      sy = y
    } else if (c.type === 'L') {
      // a zero-length line draws nothing in a fill; straight lines as h and v
      if (x === cx && y === cy) continue
      d += x === cx ? `v${num(y - cy)}` : y === cy ? `h${num(x - cx)}` : `l${pair(x, y)}`
    } else if (c.type === 'Q') d += `q${pair(r(c.x1), r(c.y1))} ${pair(x, y)}`
    else d += `c${pair(r(c.x1), r(c.y1))} ${pair(r(c.x2), r(c.y2))} ${pair(x, y)}`
    cx = x
    cy = y
  }
  letters[ch] = [g.advanceWidth, d]
}
const lucideVersion = JSON.parse(
  readFileSync(require.resolve('lucide/package.json'), 'utf8'),
).version
const out = `// SPDX-License-Identifier: Apache-2.0
// Generated by apps/styles-site/scripts/make-icon-data.mjs. Do not edit.
// GLYPHS: Lucide ${lucideVersion} (ISC), 24 x 24, stroked.
// LETTERS: Barlow Semi Condensed Bold (SIL OFL 1.1) outlines, [advance, path], ${font.unitsPerEm} units per em, y up.
export const GLYPHS: Record<string, string> = ${JSON.stringify(glyphs, null, 1)}
export const LETTER_CAP = ${font.tables.os2.sCapHeight}
export const LETTERS: Record<string, [number, string]> = ${JSON.stringify(letters)}
`
if (process.argv.includes('--check')) {
  const now = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
  if (now !== out) {
    console.error('src/help/lib/format-icon-data.ts is out of date: run scripts/make-icon-data.mjs')
    process.exit(1)
  }
} else if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== out) writeFileSync(OUT, out)
console.log(
  `icon data: ${Object.keys(glyphs).length} glyphs, ${Object.keys(letters).length} letters`,
)
