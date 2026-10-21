#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Cut the object out of a template picture (IMAGES.md, Cut-outs). Writes a new asset
 * (the original stays), records it in assets/manifest.json and prints one JSON line.
 *   node tools/images/cutout.mjs <asset.webp> [--name <slug>] [--smooth 3] [--min-part 0.0005]
 *     [--open 0] [--fade bottom:0.08] [--margin 0.02] [--model birefnet-general] [--place <template>:<element id>[:<page>]] [--dry-run] [--force]
 * --model: birefnet-general (default), birefnet-general-lite (smaller, faster) or isnet-general-use.
 * The model runs in Python (tools/images/cutout.py): GLADOFFICE_CUTOUT_PYTHON names the
 * interpreter of a venv with rembg, U2NET_HOME where the weights are kept
 * (tools/images/cutout-setup.sh makes both).
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { ASSETS_ROOT, imageSize } from '../../scripts/assets-core.mjs'
import { TEMPLATES_ROOT } from '../lib/browser.mjs'
import {
  alphaBox,
  alphaCoverage,
  CUTOUT_MODELS,
  cutoutModel,
  cutoutRecord,
  placeObject,
  trimBox,
} from './cutout-core.mjs'
import { assertNewName, encodeWebp, parseArgs, today } from './lib.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const a = parseArgs(process.argv.slice(2))
const original = String(a._[0] ?? '').replace(/^asset:/, '')
if (!original) {
  console.error(
    `usage: cutout.mjs <asset.webp> [--name <slug>] [--smooth 3] [--margin 0.02] [--model ${CUTOUT_MODELS.join('|')}] [--place <template>:<element id>[:<page>]] [--dry-run] [--force]`,
  )
  process.exit(2)
}
let model
try {
  model = cutoutModel(a.model)
} catch (e) {
  console.error(e.message)
  process.exit(2)
}
const manifest = JSON.parse(readFileSync(join(ASSETS_ROOT, 'manifest.json'), 'utf8')).assets
const meta = manifest[original]
if (!meta) throw new Error(`"${original}" is not in assets/manifest.json`)
if (meta.method === 'cutout') throw new Error(`"${original}" is already a cut-out`)
const name = `${a.name ?? original.replace(/\.[a-z]+$/, '-cut')}.webp`
if (!a['dry-run']) assertNewName(name, { force: !!a.force })
const margin = Number(a.margin ?? 0.02)

const work = mkdtempSync(join(tmpdir(), 'gladoffice-cutout-'))
try {
  const python = process.env.GLADOFFICE_CUTOUT_PYTHON ?? 'python3'
  const line = execFileSync(
    python,
    [
      '-I',
      join(here, 'cutout.py'),
      '--out-dir',
      work,
      '--model',
      model,
      '--smooth',
      String(a.smooth ?? 0),
      '--min-part',
      String(a['min-part'] ?? 0.0005),
      '--open',
      String(a.open ?? 0),
      '--fade',
      String(a.fade ?? ''),
      join(ASSETS_ROOT, 'img', original),
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  )
    .trim()
    .split('\n')
    .pop()
  const run = JSON.parse(line)
  const png = PNG.sync.read(readFileSync(run.out))
  const { width, height } = png
  const alpha = new Uint8Array(width * height)
  for (let i = 0; i < alpha.length; i++) alpha[i] = png.data[i * 4 + 3]
  const box = alphaBox(alpha, width, height)
  if (!box) throw new Error(`no object found in ${original}`)
  const keep = trimBox(box, margin, width, height)
  const trimmed = new PNG({ width: keep.width, height: keep.height })
  PNG.bitblt(png, trimmed, keep.x, keep.y, keep.width, keep.height, 0, 0)
  const webp = await encodeWebp(PNG.sync.write(trimmed), { mime: 'image/png' })
  const steps = [
    // the model cutout.py ran, as the record's generator names it
    run.model === 'existing alpha' ? "the picture's own transparency" : run.model,
    Number(a.open) ? `open ${a.open}` : '',
    Number(a.smooth) ? `smooth ${a.smooth}` : '',
    a.fade ? `fade ${a.fade}` : '',
  ].filter(Boolean)
  const generator = `rembg ${run.rembg} cut-out: ${steps.join(', ')}`
  const out = {
    name,
    original,
    model: generator,
    box,
    boxFraction: {
      x: round(box.x / width),
      y: round(box.y / height),
      width: round(box.width / width),
      height: round(box.height / height),
    },
    coverage: round(alphaCoverage(alpha)),
    kept: keep,
    size: { width: keep.width, height: keep.height, aspect: round(keep.width / keep.height) },
    bytes: webp.length,
    seconds: run.seconds,
  }
  if (a.place) {
    const [slug, id, pageArg] = String(a.place).split(':')
    const template = JSON.parse(
      readFileSync(join(TEMPLATES_ROOT, 'templates', `${slug}.json`), 'utf8'),
    )
    const pages = pageArg ? [template.pages[Number(pageArg) - 1]] : template.pages
    const el = pages.map((p) => findElement(p.elements, id)).find(Boolean)
    if (!el) throw new Error(`no element "${id}" in ${slug}`)
    // the kept part (object plus margin) where it shows now, in the element's parent's coordinates
    out.place = placeObject(el, keep, width, height)
  }
  if (!a['dry-run']) {
    const record = cutoutRecord(original, meta, {
      generator,
      box: keep,
      createdAt: today(),
      description: a.description,
    })
    const size = imageSize(webp, name)
    writeFileSync(join(ASSETS_ROOT, 'img', name), webp)
    writeManifestAfter(original, name, {
      ...record,
      width: size.width,
      height: size.height,
      bytes: webp.length,
    })
  }
  console.log(JSON.stringify(out))
} finally {
  rmSync(work, { recursive: true, force: true })
}

function round(v) {
  return Math.round(v * 1000) / 1000
}

function findElement(elements, id) {
  for (const el of elements ?? []) {
    if (el.id === id && el.type === 'image') return el
    const inner = findElement(el.children, id)
    if (inner) return inner
  }
  return undefined
}

/** add a record right after its original's, leaving every other line of the manifest as it was */
function writeManifestAfter(after, key, record) {
  const path = join(ASSETS_ROOT, 'manifest.json')
  const file = JSON.parse(readFileSync(path, 'utf8'))
  const entries = Object.entries(file.assets).filter(([k]) => k !== key)
  entries.splice(entries.findIndex(([k]) => k === after) + 1, 0, [key, record])
  file.assets = Object.fromEntries(entries)
  writeFileSync(path, `${JSON.stringify(file, null, 2)}\n`)
}
