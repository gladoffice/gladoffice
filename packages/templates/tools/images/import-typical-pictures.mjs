#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Imports typical pictures (IMAGES.md §11a): Dot's reviewed `<id>.webp` + `<id>.json`
 * pairs become `assets/img/img2-typical-<id>.webp` (a picture imported before 2026-11-19 keeps
 * its `img1-typical-<id>.webp`), a manifest record of origin `typical`
 * and the main subject's label in stylepick's `data/picture-subjects.json`. Every pair is
 * checked first; one problem stops the run before anything is written. Idempotent.
 *
 *   node tools/images/import-typical-pictures.mjs --pack PX1 --date 2026-11-18 <folder>... [--dry-run]
 *
 * Then `node scripts/build-index.mjs` (the library records and the browser index).
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFileUnshared } from '../../../../tools/packs/unshared.mjs'
import { ASSETS_ROOT, imageSize } from '../../scripts/assets-core.mjs'
import { NEW_PICTURE_SITE, newPictureName } from '../../scripts/picture-sites.mjs'
import { sidecarMedium, withRecord } from './lib.mjs'

export const TYPICAL_ORIGIN = 'typical'
/**
 * A typical picture's name: on the open picture site, `NEW_PICTURE_SITE`, unless `assets` (the
 * manifest's records) already has it under the name of an earlier site
 * (docs/spec/architecture.md, Pictures site).
 * @param {string} id
 * @param {Record<string, unknown>} [assets]
 */
export function typicalName(id, assets = {}) {
  for (let site = 1; site < NEW_PICTURE_SITE; site++)
    if (Object.hasOwn(assets, `img${site}-typical-${id}.webp`))
      return `img${site}-typical-${id}.webp`
  return newPictureName(`typical-${id}.webp`)
}

const SIDECAR_FIELDS = [
  'id',
  'kind',
  'category',
  'subjects',
  'description',
  'tags',
  'orientation',
  'width',
  'height',
  'textSide',
  'model',
  'prompt',
  'license',
  'sha256',
]
const MAX_BYTES = 400_000
const MAX_SIDE = 2400
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const TAG = /^[a-z0-9]+(?:[ -][a-z0-9]+)*$/

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/**
 * The pairs of `folders` with their problems: each `<id>.json` read, its WebP checked
 * against it. `subjectIds`: the known subject ids.
 * @param {string[]} folders
 * @param {Set<string>} subjectIds
 */
export function readTypicalPictures(folders, subjectIds) {
  const pictures = []
  const problems = []
  const seen = new Set()
  for (const folder of folders)
    for (const file of readdirSync(folder).sort()) {
      if (!file.endsWith('.json')) continue
      const id = file.slice(0, -'.json'.length)
      const say = (text) => problems.push(`${id}: ${text}`)
      if (!ID.test(id)) {
        say('not a picture id')
        continue
      }
      if (seen.has(id)) say('in two folders')
      seen.add(id)
      let side
      try {
        side = JSON.parse(readFileSync(join(folder, file), 'utf8'))
      } catch {
        say('sidecar is not JSON')
        continue
      }
      const keys = Object.keys(side ?? {})
      const missing = SIDECAR_FIELDS.filter((k) => !keys.includes(k))
      const extra = keys.filter((k) => !SIDECAR_FIELDS.includes(k) && k !== 'medium')
      const medium = sidecarMedium(side)
      if (medium.problem) say(medium.problem)
      if (missing.length) say(`sidecar lacks ${missing.join(', ')}`)
      if (extra.length) say(`sidecar has unknown ${extra.join(', ')}`)
      if (side.id !== id) say('sidecar id is not the file name')
      if (!['photo', 'illustration'].includes(side.kind)) say('kind must be photo or illustration')
      if (side.license !== 'CC0-1.0') say('licence must be CC0-1.0')
      if (!Array.isArray(side.subjects) || !side.subjects.length)
        say('subjects must be a non-empty list')
      else for (const s of side.subjects) if (!subjectIds.has(s)) say(`unknown subject ${s}`)
      if (
        !Array.isArray(side.tags) ||
        side.tags.length < 5 ||
        side.tags.length > 10 ||
        side.tags.some((t) => typeof t !== 'string' || !TAG.test(t))
      )
        say('tags must be 5 to 10 lower-case words')
      if (typeof side.description !== 'string' || side.description.length < 30)
        say('description missing or short')
      if (typeof side.prompt !== 'string' || !side.prompt) say('prompt missing')
      const webp = join(folder, `${id}.webp`)
      if (!existsSync(webp)) {
        say('no WebP beside the sidecar')
        continue
      }
      const bytes = readFileSync(webp)
      const size = imageSize(bytes, `${id}.webp`)
      if (bytes.subarray(8, 12).toString('latin1') !== 'WEBP') say('not a WebP')
      if (sha256(bytes) !== side.sha256) say('SHA-256 differs from the sidecar')
      if (bytes.length > MAX_BYTES) say(`${bytes.length} bytes, over ${MAX_BYTES}`)
      if (!size || size.width !== side.width || size.height !== side.height)
        say('pixel size differs from the sidecar')
      else if (Math.max(size.width, size.height) > MAX_SIDE) say(`longest side over ${MAX_SIDE}`)
      pictures.push({ id, side, bytes })
    }
  return { pictures, problems }
}

/** a picture's manifest record (IMAGES.md §9 and §11a) */
export function typicalRecord({ side, bytes }, { pack, date }) {
  return {
    kind: side.kind,
    method: 'native',
    generator: `Dot: ${side.model}`,
    prompt: side.prompt,
    author: 'Dot',
    license: side.license,
    createdAt: date,
    width: side.width,
    height: side.height,
    bytes: bytes.length,
    description: side.description,
    origin: TYPICAL_ORIGIN,
    pack,
    subjects: [...side.subjects],
    tags: [...side.tags],
    ...sidecarMedium(side).fields,
  }
}

/**
 * Imports the pairs of `folders` into the package at `root` (its `assets/`) and the labels
 * file `labelsPath`. Returns the names written and the problems; writes nothing when there
 * is a problem or with `dryRun`.
 */
export function importTypicalPictures({
  folders,
  pack,
  date,
  assetsRoot = ASSETS_ROOT,
  labelsPath = join(assetsRoot, '..', '..', 'stylepick', 'data', 'picture-subjects.json'),
  subjectsPath = join(assetsRoot, '..', '..', 'stylepick', 'data', 'subjects.json'),
  dryRun = false,
}) {
  if (!/^[A-Z0-9-]+$/.test(pack ?? '')) return { written: [], problems: ['--pack is required'] }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? ''))
    return { written: [], problems: ['--date YYYY-MM-DD is required'] }
  const subjectIds = new Set(
    JSON.parse(readFileSync(subjectsPath, 'utf8')).groups.flatMap((g) =>
      g.subjects.map((s) => s.id),
    ),
  )
  const { pictures, problems } = readTypicalPictures(folders, subjectIds)
  const manifestPath = join(assetsRoot, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  for (const { id } of pictures) {
    const name = typicalName(id, manifest.assets)
    const old = manifest.assets[name]
    if (old && old.origin !== TYPICAL_ORIGIN)
      problems.push(`${id}: ${name} belongs to another origin`)
  }
  if (problems.length || dryRun) return { written: [], problems, pictures: pictures.length }

  let labels = JSON.parse(readFileSync(labelsPath, 'utf8'))
  const written = []
  let assets = manifest.assets
  for (const picture of pictures) {
    const name = typicalName(picture.id, manifest.assets)
    const record = typicalRecord(picture, { pack, date })
    const file = join(assetsRoot, 'img', name)
    const same =
      existsSync(file) &&
      sha256(readFileSync(file)) === picture.side.sha256 &&
      JSON.stringify(assets[name]) === JSON.stringify(record)
    // a new label goes into its place, the others stay where they are
    if (labels[name] !== picture.side.subjects[0])
      labels = withRecord(labels, name, picture.side.subjects[0])
    if (same) continue
    if (!existsSync(file) || sha256(readFileSync(file)) !== picture.side.sha256)
      writeFileUnshared(file, picture.bytes)
    assets = withRecord(assets, name, record)
    written.push(name)
  }
  if (written.length)
    writeFileSync(manifestPath, `${JSON.stringify({ ...manifest, assets }, null, 2)}\n`)
  const text = `${JSON.stringify(labels, null, 1)}\n`
  if (text !== readFileSync(labelsPath, 'utf8')) writeFileSync(labelsPath, text)
  return { written, problems: [], pictures: pictures.length }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2)
  const value = (flag) => {
    const i = args.indexOf(flag)
    return i >= 0 ? args[i + 1] : undefined
  }
  const folders = args.filter(
    (a, i) => !a.startsWith('--') && !['--pack', '--date'].includes(args[i - 1]),
  )
  const result = importTypicalPictures({
    folders: folders.map((f) => resolve(f)),
    pack: value('--pack'),
    date: value('--date'),
    dryRun: args.includes('--dry-run'),
  })
  for (const p of result.problems) console.error(p)
  if (result.problems.length) process.exit(1)
  console.log(
    `${result.pictures} typical picture(s) checked, ${result.written.length} written${args.includes('--dry-run') ? ' (dry run)' : ''}`,
  )
}
