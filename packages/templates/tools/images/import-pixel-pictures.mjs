#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Imports the SVG library's pixel assets as pictures (IMAGES.md §11c): every `.px` of
 * `apps/svg/pixel-sources/` becomes `assets/img/img2-pixel-<id>.png` (a PNG, or an APNG of
 * its first clip, made by tools/svg-assets/pixel/raster.mjs), a manifest record of origin
 * `pixel` with the SVG library's English name and tags, and a subject label in stylepick's
 * `data/picture-subjects.json` by rules (`pixelSubject`). Every `.px` is checked first; one
 * problem stops the run before anything is written. Idempotent.
 *
 *   node tools/images/import-pixel-pictures.mjs --date 2026-12-04 [--dry-run]
 *
 * Then `node scripts/build-index.mjs` (the library records and the browser index).
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { subjectOf } from '@gladoffice/stylepick/picker/subjects'
import { writeFileUnshared } from '../../../../tools/packs/unshared.mjs'
import { rasterPx } from '../../../../tools/svg-assets/pixel/raster.mjs'
import { collectPx, loadPalettes } from '../../../../tools/svg-assets/pixel/px.mjs'
import { ASSETS_ROOT } from '../../scripts/assets-core.mjs'
import { newPictureName } from '../../scripts/picture-sites.mjs'
import { PIXEL_ORIGIN } from '../../scripts/picture-records.mjs'
import { withRecord } from './lib.mjs'

const REPO = join(ASSETS_ROOT, '..', '..', '..')
const GENERATOR = 'tools/svg-assets/pixel/raster.mjs'

/**
 * Per category of the pixel assets: the subject groups a keyword match may land in, and the
 * subject otherwise (IMAGES.md §11c). An empty list always takes the category's subject.
 */
export const PIXEL_SUBJECTS = Object.freeze({
  people: { groups: ['people'], subject: 'people/portrait' },
  animals: { groups: ['animals'], subject: 'animals/wildlife' },
  nature: { groups: ['nature', 'food'], subject: 'nature/forest-plants' },
  buildings: { groups: ['city', 'nature'], subject: 'city/buildings' },
  objects: {
    groups: ['home', 'city', 'business', 'learning', 'arts'],
    subject: 'sport/games-toys',
  },
  tiles: { groups: ['nature'], subject: 'abstract/texture-pattern' },
  vehicles: { groups: [], subject: 'city/transport' },
  symbols: { groups: [], subject: 'sport/games-toys' },
})

/**
 * A pixel asset's subject label: stylepick's `subjectOf` over its English name and tags when
 * the subject's group is one its category allows, else the category's subject.
 * @param {{ category: string, name: string, tags: string[] }} asset
 * @param {import('@gladoffice/stylepick/picker/subjects').SubjectData} subjects
 */
export function pixelSubject({ category, name, tags }, subjects) {
  const rule = /** @type {Record<string, { groups: string[], subject: string }>} */ (
    PIXEL_SUBJECTS
  )[category]
  if (!rule) throw new Error(`no subject rule for the pixel category "${category}"`)
  const found = rule.groups.length ? subjectOf(`${name}. ${tags.join(', ')}`, subjects) : null
  return found && rule.groups.includes(found.split('/')[0] ?? '') ? found : rule.subject
}

/** A pixel asset's picture name: `img2-pixel-<id>.png` on the open picture site. */
export const pixelName = (id) => newPictureName(`pixel-${id}.png`)

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/**
 * Imports every `.px` of `sourcesDir` into the package's `assets/` and the labels file.
 * Returns the names written, the problems and the counts (`pictures`, `stills`, `animated`,
 * `frames`: the APNG frames in all); writes nothing when there is a problem or with `dryRun`.
 */
export function importPixelPictures({
  date,
  assetsRoot = ASSETS_ROOT,
  labelsPath = join(assetsRoot, '..', '..', 'stylepick', 'data', 'picture-subjects.json'),
  subjectsPath = join(assetsRoot, '..', '..', 'stylepick', 'data', 'subjects.json'),
  sourcesDir = join(REPO, 'apps', 'svg', 'pixel-sources'),
  svgIndexPath = join(REPO, 'apps', 'svg', 'library', 'index.json'),
  dryRun = false,
}) {
  const none = { written: [], pictures: 0, stills: 0, animated: 0, frames: 0 }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? ''))
    return { ...none, problems: ['--date YYYY-MM-DD is required'] }
  const records = new Map(
    JSON.parse(readFileSync(svgIndexPath, 'utf8')).assets.map((a) => [a.id, a]),
  )
  const subjects = JSON.parse(readFileSync(subjectsPath, 'utf8'))
  const palettes = loadPalettes()
  const manifestPath = join(assetsRoot, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const problems = []
  const pictures = []
  for (const file of collectPx([sourcesDir])) {
    const id = basename(file, '.px')
    const say = (text) => problems.push(`${id}: ${text}`)
    const r = rasterPx(readFileSync(file, 'utf8'), palettes, { expectId: id })
    if (!r.png || !r.asset) {
      say(`does not compile: ${r.errors.map((e) => e.message).join('; ')}`)
      continue
    }
    const svg = records.get(id)
    if (!svg) {
      say('no record in the SVG library (apps/svg/library/index.json)')
      continue
    }
    const name = pixelName(id)
    const old = manifest.assets[name]
    if (old && old.origin !== PIXEL_ORIGIN) say(`${name} belongs to another origin`)
    const [width, height] = r.asset.grid
    const record = {
      kind: 'illustration',
      method: 'code',
      source: relative(assetsRoot, file).split(sep).join('/'),
      generator: GENERATOR,
      author: r.asset.author,
      license: 'CC0-1.0',
      // the day it was first imported stays
      createdAt: old?.origin === PIXEL_ORIGIN ? old.createdAt : date,
      width,
      height,
      bytes: r.png.length,
      description: svg.name,
      medium: 'pixel-art',
      origin: PIXEL_ORIGIN,
      pixelated: true,
      tags: [...svg.tags],
    }
    pictures.push({
      name,
      record,
      png: r.png,
      frames: r.frames.length,
      label: pixelSubject(svg, subjects),
    })
  }
  const counts = {
    pictures: pictures.length,
    stills: pictures.filter((p) => p.frames === 1).length,
    animated: pictures.filter((p) => p.frames > 1).length,
    frames: pictures.reduce((n, p) => n + (p.frames > 1 ? p.frames : 0), 0),
  }
  if (problems.length || dryRun) return { written: [], problems, ...counts }

  let labels = JSON.parse(readFileSync(labelsPath, 'utf8'))
  let assets = manifest.assets
  const written = []
  for (const { name, record, png, label } of pictures) {
    // a label already there (by rules or by hand) stays
    if (!labels[name]) labels = withRecord(labels, name, label)
    const file = join(assetsRoot, 'img', name)
    const sameFile = existsSync(file) && sha256(readFileSync(file)) === sha256(png)
    if (sameFile && JSON.stringify(assets[name]) === JSON.stringify(record)) continue
    if (!sameFile) writeFileUnshared(file, png)
    assets = withRecord(assets, name, record)
    written.push(name)
  }
  if (written.length)
    writeFileSync(manifestPath, `${JSON.stringify({ ...manifest, assets }, null, 2)}\n`)
  const text = `${JSON.stringify(labels, null, 1)}\n`
  if (text !== readFileSync(labelsPath, 'utf8')) writeFileSync(labelsPath, text)
  return { written: written.sort(), problems: [], ...counts }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--date')
  const dryRun = args.includes('--dry-run')
  const result = importPixelPictures({ date: at >= 0 ? args[at + 1] : undefined, dryRun })
  for (const p of result.problems) console.error(p)
  if (result.problems.length) process.exit(1)
  console.log(
    `${result.pictures} pixel picture(s) checked (${result.stills} PNG, ${result.animated} APNG with ${result.frames} frames), ${result.written.length} written${dryRun ? ' (dry run)' : ''}`,
  )
}
