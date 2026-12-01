#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Imports slot pictures (IMAGES.md §11b): Dot's reviewed `<id>.webp` + `<id>.json` pairs made
 * for one template frame each replace the stand-in in that frame. Each picture becomes
 * `assets/img/img2-<template suffix>-<element>.webp` with a manifest record and a subject
 * label; the frame takes it (src, naturalAspect, a centred crop) and leaves
 * tools/dot-templates/ai-stand-ins.json. Every pair is checked first; one problem stops the
 * run before anything is written. Idempotent.
 *
 *   node tools/images/import-slot-pictures.mjs --pack TP1 --date 2026-11-19 \
 *     [--subjects <id→subject json>] [--skip <id,…>] <folder>... [--dry-run]
 *
 * Then `node scripts/build-index.mjs` and `node scripts/validate.mjs --strict <template>…`.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFileUnshared } from '../../../../tools/packs/unshared.mjs'
import { ASSETS_ROOT, imageSize } from '../../scripts/assets-core.mjs'
import { newPictureName } from '../../scripts/picture-sites.mjs'
import { setAt } from '../lib/json-text-edit.mjs'
import { sidecarMedium, withRecord } from './lib.mjs'

const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SIDECAR_FIELDS = [
  'id',
  'kind',
  'template',
  'page',
  'element',
  'styles',
  'description',
  'tags',
  'width',
  'height',
  'textSide',
  'ground',
  'model',
  'prompt',
  'license',
  'sha256',
]
const MAX_BYTES = 400_000
const MAX_SIDE = 2400
const ASPECT_TOLERANCE = 0.01
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const json = (value, indent = 2) => `${JSON.stringify(value, null, indent)}\n`

/**
 * The picture name of a frame: the template id's last part and the element id without a
 * leading `img-`, on the open picture site (`img2-t010-tray-cover.webp`).
 * @param {string} template
 * @param {string} element
 */
export function slotName(template, element) {
  const suffix = template.split('-').pop()
  return newPictureName(`${suffix}-${element.replace(/^img-/, '')}.webp`)
}

/**
 * The image element `id` on `page` (from 1) of template `t`, inside groups too, with its JSON
 * path, or undefined.
 * @returns {{ element: any, path: (string | number)[] } | undefined}
 */
function frameOf(t, page, id) {
  /** @param {any[] | undefined} elements @param {(string | number)[]} at @returns {any} */
  const find = (elements, at) => {
    for (const [i, e] of (elements ?? []).entries()) {
      if (e.id === id && e.type === 'image') return { element: e, path: [...at, i] }
      const inner = e.type === 'group' ? find(e.children, [...at, i, 'children']) : undefined
      if (inner) return inner
    }
  }
  return find(t?.pages?.[page - 1]?.elements, ['pages', page - 1, 'elements'])
}

/** a picture's manifest record (IMAGES.md §9 and §11b) */
export function slotRecord({ side, bytes }, { pack, date }) {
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
    pack,
    tags: [...side.tags],
    ...sidecarMedium(side).fields,
  }
}

/**
 * Imports the pairs of `folders`. Returns the names written, the ids skipped and the problems;
 * writes nothing when there is a problem or with `dryRun`.
 * @param {{ folders: string[], pack: string, date: string, subjects?: Record<string, string>,
 *   skip?: string[], dryRun?: boolean, assetsRoot?: string, templatesDir?: string,
 *   labelsPath?: string, standInsPath?: string }} options
 */
export function importSlotPictures({
  folders,
  pack,
  date,
  subjects = {},
  skip = [],
  dryRun = false,
  assetsRoot = ASSETS_ROOT,
  templatesDir = join(PACKAGE_ROOT, 'templates'),
  labelsPath = join(PACKAGE_ROOT, '..', 'stylepick', 'data', 'picture-subjects.json'),
  standInsPath = join(PACKAGE_ROOT, '..', '..', 'tools', 'dot-templates', 'ai-stand-ins.json'),
}) {
  if (!/^[A-Z0-9-]+$/.test(pack ?? ''))
    return { written: [], skipped: [], problems: ['--pack is required'] }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? ''))
    return { written: [], skipped: [], problems: ['--date YYYY-MM-DD is required'] }
  const manifestPath = join(assetsRoot, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  /** @type {Map<string, any>} */
  const templates = new Map()
  const template = (id) => {
    if (!templates.has(id)) {
      const file = join(templatesDir, `${id}.json`)
      const text = existsSync(file) ? readFileSync(file, 'utf8') : null
      templates.set(id, text === null ? null : { text, data: JSON.parse(text) })
    }
    return templates.get(id)?.data
  }
  const problems = []
  const pictures = []
  const skipped = []
  const seen = new Set()
  const names = new Map()
  for (const folder of folders)
    for (const file of readdirSync(folder).sort()) {
      if (!file.endsWith('.json')) continue
      const id = file.slice(0, -'.json'.length)
      if (skip.includes(id)) {
        skipped.push(id)
        continue
      }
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
      if (!['photo', 'illustration', 'pattern'].includes(side.kind))
        say('kind must be photo, illustration or pattern')
      if (side.license !== 'CC0-1.0') say('licence must be CC0-1.0')
      if (typeof side.description !== 'string' || side.description.length < 30)
        say('description missing or short')
      if (!Array.isArray(side.tags) || !side.tags.length) say('tags missing')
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
      const frame = frameOf(template(side.template), side.page, side.element)
      if (!frame) {
        say(`no image element ${side.element} on page ${side.page} of ${side.template}`)
        continue
      }
      const { width: fw, height: fh } = frame.element
      if (size?.width && size.height && fw && fh) {
        const off = size.width / size.height / (fw / fh) - 1
        if (Math.abs(off) > ASPECT_TOLERANCE)
          say(`aspect is ${(off * 100).toFixed(1)} % off the frame's`)
      }
      const name = slotName(side.template, side.element)
      if (names.has(name)) say(`${name} is also ${names.get(name)}'s name`)
      names.set(name, id)
      const old = manifest.assets[name]
      if (old && (old.pack !== pack || old.author !== 'Dot'))
        say(`${name} belongs to another picture`)
      pictures.push({ id, side, bytes, name, frame })
    }
  if (problems.length || dryRun)
    return { written: [], skipped, problems, pictures: pictures.length }

  let labels = JSON.parse(readFileSync(labelsPath, 'utf8'))
  const standIns = JSON.parse(readFileSync(standInsPath, 'utf8'))
  let assets = manifest.assets
  const written = []
  const changedTemplates = new Set()
  for (const picture of pictures) {
    const { side, name, bytes } = picture
    const { element: frame, path } = picture.frame
    const record = slotRecord(picture, { pack, date })
    const file = join(assetsRoot, 'img', name)
    const replaced = String(frame.src ?? '').replace(/^asset:/, '')
    const label = subjects[picture.id] ?? labels[name] ?? labels[replaced]
    if (label && labels[name] !== label) labels = withRecord(labels, name, label)
    const placed = {
      src: `asset:${name}`,
      naturalAspect: Math.round((side.width / side.height) * 10000) / 10000,
      cropX: 0.5,
      cropY: 0.5,
      cropScale: 1,
    }
    // edit the template's text in place, so every other byte keeps its layout
    const held = templates.get(side.template)
    for (const [key, value] of Object.entries(placed))
      if (frame[key] !== value) {
        held.text = setAt(held.text, [...path, key], value)
        frame[key] = value
        changedTemplates.add(side.template)
      }
    const slots = standIns[side.template]
    if (slots && `${side.page}/${side.element}` in slots) {
      delete slots[`${side.page}/${side.element}`]
      if (!Object.keys(slots).length) delete standIns[side.template]
    }
    const same =
      existsSync(file) &&
      sha256(readFileSync(file)) === side.sha256 &&
      JSON.stringify(assets[name]) === JSON.stringify(record)
    if (same) continue
    if (!existsSync(file) || sha256(readFileSync(file)) !== side.sha256)
      writeFileUnshared(file, bytes)
    assets = withRecord(assets, name, record)
    written.push(name)
  }
  if (written.length) writeFileSync(manifestPath, json({ ...manifest, assets }))
  for (const id of changedTemplates)
    writeFileSync(join(templatesDir, `${id}.json`), templates.get(id).text)
  const writeIfChanged = (path, text) => {
    if (text !== readFileSync(path, 'utf8')) writeFileSync(path, text)
  }
  writeIfChanged(labelsPath, json(labels, 1))
  writeIfChanged(standInsPath, json(standIns))
  return {
    written,
    skipped,
    problems: [],
    pictures: pictures.length,
    templates: [...changedTemplates].sort(),
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2)
  const valued = ['--pack', '--date', '--subjects', '--skip']
  const value = (flag) => {
    const i = args.indexOf(flag)
    return i >= 0 ? args[i + 1] : undefined
  }
  const folders = args.filter((a, i) => !a.startsWith('--') && !valued.includes(args[i - 1]))
  const subjectsFile = value('--subjects')
  const result = importSlotPictures({
    folders: folders.map((f) => resolve(f)),
    pack: value('--pack') ?? '',
    date: value('--date') ?? '',
    subjects: subjectsFile ? JSON.parse(readFileSync(resolve(subjectsFile), 'utf8')) : {},
    skip: (value('--skip') ?? '').split(',').filter(Boolean),
    dryRun: args.includes('--dry-run'),
  })
  for (const p of result.problems) console.error(p)
  if (result.problems.length) process.exit(1)
  console.log(
    `${result.pictures} slot picture(s) checked, ${result.written.length} written, ${result.skipped.length} skipped${args.includes('--dry-run') ? ' (dry run)' : ''}`,
  )
  if (result.templates?.length) console.log(`templates: ${result.templates.join(' ')}`)
}
