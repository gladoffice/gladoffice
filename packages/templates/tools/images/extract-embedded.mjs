#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Moves the pictures templates hold as data URLs to shipped pictures (IMAGES.md, Embedded
 * pictures). Every data URL of `ASSET_LIMITS.embeddedChars` characters or more in a picture
 * source (an image, a page background, a picture or texture fill) is decoded; identical
 * pictures (the same bytes) become one file, a picture already shipped with the same bytes
 * keeps its name. Rasters become WebP by the usual rules (`encodeWebp`: transparency and
 * pixel size kept, the longest side at most 2400 px); a WebP within the limits is kept as
 * it is; an SVG stays an SVG unless it is over the SVG limit or not safe (`svgProblems`), when
 * it is drawn as WebP at the scale of its sharpest embedded raster, at most twice its size.
 * New pictures go on picture site `--site` (default `NEW_PICTURE_SITE`, 2) with manifest records
 * (`method: extracted`) and picture subjects; the templates' data URLs become
 * `asset:<file>`, and nothing else in their files changes.
 *
 *   node tools/images/extract-embedded.mjs (--all | <id…>) [--site 2] [--plan <dir>]
 *     [--labels <labels.json>] [--quality 0.86] [--write]
 *
 * --plan writes `<dir>/plan.json` and, for every new picture that is not a texture, its
 * decoded original (`<dir>/<name>.<ext>`) for labelling. --labels gives those pictures'
 * `{ "<name>": { "kind": "photo", "subject": "<group>/<subject>" } }`; textures are `texture`
 * and `abstract/texture-pattern`. --quality lowers the WebP quality for a template whose pictures
 * would go over the per-template budget. Without --write nothing is written. Rebuild the
 * library and the index afterwards (`node scripts/build-index.mjs`).
 */
import { writeFileUnshared } from '../../../../tools/packs/unshared.mjs'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ASSETS_ROOT, ASSET_LIMITS, imageSize, svgProblems } from '../../scripts/assets-core.mjs'
import { withBrowser } from '../lib/browser.mjs'
import { NEW_PICTURE_SITE } from '../../scripts/picture-sites.mjs'
import { renameStrings } from './move-to-site.mjs'
import { encodeWebp, parseArgs } from './lib.mjs'
import {
  decodeDataUrl,
  defaultKind,
  embeddedPictures,
  extractedName,
  extractedRecord,
} from './extract-embedded-core.mjs'

const PKG = resolve(ASSETS_ROOT, '..')
const TEMPLATES = join(PKG, 'templates')
const SUBJECTS = join(PKG, '..', 'stylepick', 'data', 'picture-subjects.json')
const TEXTURE_SUBJECT = 'abstract/texture-pattern'

const a = parseArgs(process.argv.slice(2))
const site = Number(a.site ?? NEW_PICTURE_SITE)
// the WebP quality: the usual 0.86, lower for a template over the per-template budget
const quality = Number(a.quality ?? 0.86)
const ids = a.all
  ? readdirSync(TEMPLATES)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .sort()
  : a._
if (!ids.length) {
  console.error(
    'usage: extract-embedded.mjs (--all | <id…>) [--site 2] [--plan <dir>] [--labels <json>] [--write]',
  )
  process.exit(2)
}

const manifestPath = join(ASSETS_ROOT, 'manifest.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const library = JSON.parse(readFileSync(join(ASSETS_ROOT, 'library.json'), 'utf8')).pictures
// a picture already shipped, by the hash of its bytes
const shipped = new Map()
for (const [name, record] of Object.entries(library))
  if (record.sha256 && !shipped.has(record.sha256)) shipped.set(record.sha256, name)
const labels = a.labels ? JSON.parse(readFileSync(resolve(a.labels), 'utf8')) : {}

/** sha256 → { name, mime, bytes, first use, template, kind, existing } */
const pictures = new Map()
const assigned = new Set()
const taken = (name) => assigned.has(name) || name in manifest.assets
/** template id → { text, map: data URL → asset: source } */
const edits = new Map()

for (const id of ids) {
  const path = join(TEMPLATES, `${id}.json`)
  const text = readFileSync(path, 'utf8')
  if (!text.includes('"data:image/')) continue
  const template = JSON.parse(text)
  const uses = embeddedPictures(template)
  if (!uses.length) continue
  const map = {}
  for (const use of uses) {
    if (map[use.src]) continue
    const decoded = decodeDataUrl(use.src)
    if (!decoded) {
      console.warn(
        `${id}: page ${use.page + 1} ${use.field}: not a picture data URL, left as it is`,
      )
      continue
    }
    const sha256 = createHash('sha256').update(decoded.bytes).digest('hex')
    let picture = pictures.get(sha256)
    if (!picture) {
      const existing = shipped.get(sha256)
      const ext = decoded.mime === 'image/svg+xml' && svgFits(decoded.bytes) ? 'svg' : 'webp'
      const name = existing ?? extractedName({ template, use, sha256, ext, site, taken })
      assigned.add(name)
      picture = { name, sha256, ...decoded, use, template, existing: !!existing, templates: [] }
      pictures.set(sha256, picture)
    }
    picture.templates.push(id)
    map[use.src] = `asset:${picture.name}`
  }
  if (Object.keys(map).length) edits.set(id, { path, text, map })
}

const fresh = [...pictures.values()].filter((p) => !p.existing)
console.log(
  `${edits.size} template(s), ${pictures.size} picture(s): ${fresh.length} new, ${pictures.size - fresh.length} already shipped`,
)

if (a.plan) {
  const dir = resolve(a.plan)
  mkdirSync(dir, { recursive: true })
  const rows = fresh.map((p) => ({
    name: p.name,
    mime: p.mime,
    bytes: p.bytes.length,
    texture: !!p.use.holder.texture,
    field: p.use.field,
    element: p.use.element?.id,
    role: p.use.element?.role,
    deco: p.use.element?.deco,
    templates: p.templates,
  }))
  for (const p of fresh)
    if (!p.use.holder.texture)
      writeFileSync(join(dir, `${p.name}.${p.mime.split('/')[1].replace('+xml', '')}`), p.bytes)
  writeFileSync(join(dir, 'plan.json'), `${JSON.stringify(rows, null, 1)}\n`)
  console.log(`plan: ${join(dir, 'plan.json')}`)
}

if (!a.write) process.exit(0)

const missing = fresh.filter(
  (p) => !p.use.holder.texture && !labels[p.name] && !labels[p.name.replace(/\.webp$/, '.svg')],
)
if (missing.length) {
  console.error(
    `no label for ${missing.length} picture(s): ${missing.map((p) => p.name).join(', ')}`,
  )
  process.exit(1)
}

/** a raster picture's file: a WebP within the limits as it is, else encoded by the usual rules */
async function rasterFile(p, page) {
  if (p.mime === 'image/webp') {
    const size = imageSize(p.bytes, 'x.webp')
    if (
      size &&
      p.bytes.length <= ASSET_LIMITS.rasterBytes &&
      Math.max(size.width, size.height) <= ASSET_LIMITS.maxSide
    )
      return p.bytes
  }
  return encodeWebp(p.bytes, { mime: p.mime, page, quality })
}

/**
 * an SVG drawn as WebP at the scale of its sharpest embedded raster, at most twice its size,
 * the longest side ≤ 2400 px
 */
async function svgAsWebp(p, page) {
  const text = p.bytes.toString('utf8')
  const size = imageSize(p.bytes, 'x.svg')
  if (!size) throw new Error(`${p.name}: cannot read the SVG's size`)
  let scale = 1
  for (const [tag] of text.matchAll(/<image\b[^>]*>/g)) {
    const width = /\swidth="([\d.]+)"/.exec(tag)
    const inner = decodeDataUrl(/href="(data:[^"]+)"/.exec(tag)?.[1] ?? '')
    const own =
      inner && imageSize(inner.bytes, `x.${inner.mime.split('/')[1].replace('jpeg', 'jpg')}`)
    if (width && own) scale = Math.max(scale, own.width / Number(width[1]))
  }
  // twice its own size at most: sharp on a 2× screen, where the SVG is shown at its size
  scale = Math.min(scale, 2, ASSET_LIMITS.maxSide / Math.max(size.width, size.height))
  const png = await page.evaluate(
    async ({ svg, width, height }) => {
      const img = new Image()
      img.src = `data:image/svg+xml;base64,${svg}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      ;/** @type {CanvasRenderingContext2D} */ (c.getContext('2d')).drawImage(
        img,
        0,
        0,
        width,
        height,
      )
      return c.toDataURL('image/png').split(',')[1]
    },
    {
      svg: p.bytes.toString('base64'),
      width: Math.round(size.width * scale),
      height: Math.round(size.height * scale),
    },
  )
  return encodeWebp(Buffer.from(png, 'base64'), { mime: 'image/png', page, quality })
}

/** an SVG ships as it is when it is safe and within the SVG limit */
function svgFits(bytes) {
  return bytes.length <= ASSET_LIMITS.svgBytes && !svgProblems(bytes.toString('utf8')).length
}

const records = {}
const subjects = JSON.parse(readFileSync(SUBJECTS, 'utf8'))
let done = 0
await withBrowser(async (first) => {
  const pages = [
    first,
    ...(await Promise.all([1, 2, 3].map(() => first.context().browser().newPage()))),
  ]
  const queue = [...fresh]
  await Promise.all(
    pages.map(async (page) => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const file = p.name.endsWith('.svg')
          ? p.bytes
          : p.mime === 'image/svg+xml'
            ? await svgAsWebp(p, page)
            : await rasterFile(p, page)
        const size = imageSize(file, p.name)
        if (!size) throw new Error(`cannot read the size of ${p.name}`)
        // a label names an SVG drawn as WebP by its SVG name
        const label = labels[p.name] ?? labels[p.name.replace(/\.webp$/, '.svg')] ?? {}
        writeFileUnshared(join(ASSETS_ROOT, 'img', p.name), file)
        records[p.name] = {
          ...extractedRecord({ template: p.template, kind: label.kind ?? defaultKind(p.use) }),
          width: size.width,
          height: size.height,
          bytes: file.length,
        }
        subjects[p.name] = p.use.holder.texture ? TEXTURE_SUBJECT : label.subject
        if (++done % 200 === 0) console.log(`  ${done}/${fresh.length}`)
      }
    }),
  )
})

// new records after the others, in name order; the rest of the manifest stays as it was
for (const name of Object.keys(records).sort()) manifest.assets[name] = records[name]
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
const sorted = Object.fromEntries(
  Object.entries(subjects).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)),
)
writeFileSync(SUBJECTS, `${JSON.stringify(sorted, null, 1)}\n`)
for (const { path, text, map } of edits.values()) writeFileSync(path, renameStrings(text, map))
const before = [...edits.values()].reduce((n, e) => n + Buffer.byteLength(e.text), 0)
const after = [...edits.values()].reduce((n, e) => n + readFileSync(e.path).length, 0)
const added = Object.values(records).reduce((n, r) => n + r.bytes, 0)
console.log(
  `wrote ${Object.keys(records).length} picture(s) (${(added / 1e6).toFixed(1)} MB) and ${edits.size} template(s): ${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(1)} MB`,
)
