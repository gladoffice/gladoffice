#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Imports reviewed medium labels (IMAGES.md §12, `medium`) into `assets/picture-mediums.json`
 * from Codex vision passes: folders of JSON arrays of
 * `{ file: "./assets/img/<name>", medium, confidence }`. A label at confidence 0.8 or more is
 * kept; one below is kept only when a second look (`--second`) agrees, the first look's kept
 * when the second differs within the same Type sub-type (the filter is the same), and it is
 * unset when they differ further or there is no second look. A picture the manifest lacks is
 * left out. The labels already in the file stay unless this pass covers their picture
 * (`--replace` starts from an empty file instead), so passes can be imported one after another.
 *
 *   node tools/images/import-medium-labels.mjs --first <dir> [--second <dir>] [--unset <file>] [--replace] [--dry-run]
 *
 * Then `node scripts/build-index.mjs` (the library records and the browser index).
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ASSETS_ROOT } from '../../scripts/assets-core.mjs'
import { PICTURE_MEDIUMS, mediumType } from '../../scripts/picture-records.mjs'

/** a label this sure is kept without a second look */
const SURE = 0.8

/**
 * Every label of a folder's JSON files, by asset name, with the problems found.
 * @param {string} dir
 */
function readPass(dir) {
  /** @type {Map<string, { medium: string, confidence: number }>} */
  const labels = new Map()
  const problems = []
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort())
    for (const entry of JSON.parse(readFileSync(join(dir, file), 'utf8'))) {
      const name = basename(String(entry.file))
      if (!(/** @type {readonly string[]} */ (PICTURE_MEDIUMS).includes(entry.medium)))
        problems.push(`${file}: ${name} has unknown medium "${entry.medium}"`)
      else labels.set(name, { medium: entry.medium, confidence: Number(entry.confidence) })
    }
  return { labels, problems }
}

/**
 * The labels file after a pass (the merge rule above): `existing` with every picture of `first`
 * set or, when left unset, removed; the pictures left unset with why, and those the manifest
 * lacks.
 * @param {Map<string, { medium: string, confidence: number }>} first
 * @param {Map<string, { medium: string, confidence: number }>} second
 * @param {Record<string, unknown>} manifest the manifest's assets
 * @param {Record<string, string>} [existing] the labels file as it is
 */
export function mergeMediumLabels(first, second, manifest, existing = {}) {
  /** @type {Record<string, string>} */
  const labels = { ...existing }
  /** @type {string[]} */
  const unset = []
  /** @type {string[]} */
  const missing = []
  for (const [name, { medium, confidence }] of first) {
    if (!Object.hasOwn(manifest, name)) {
      missing.push(name)
      continue
    }
    const again = second.get(name)
    const agreed =
      confidence >= SURE ||
      (!!again &&
        (again.medium === medium ||
          (!!mediumType(medium) && mediumType(again.medium) === mediumType(medium))))
    if (agreed) labels[name] = medium
    else {
      delete labels[name]
      unset.push(
        `${name}\t${medium}\t${again ? `${again.medium}\tdiffers` : `${confidence}\tno second look`}`,
      )
    }
  }
  return { labels, unset, missing }
}

/** `picture-mediums.json` as text: one picture per line, in code-point order */
export function serializeMediumLabels(labels) {
  const names = Object.keys(labels).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return `{\n${names.map((n) => `  ${JSON.stringify(n)}: ${JSON.stringify(labels[n])}`).join(',\n')}\n}\n`
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2)
  const value = (flag) => {
    const i = args.indexOf(flag)
    return i >= 0 ? args[i + 1] : undefined
  }
  const [firstDir, secondDir] = [value('--first'), value('--second')]
  if (!firstDir) {
    console.error('usage: --first <dir> [--second <dir>] [--unset <file>] [--replace] [--dry-run]')
    process.exit(2)
  }
  const first = readPass(resolve(firstDir))
  const second = secondDir ? readPass(resolve(secondDir)) : { labels: new Map(), problems: [] }
  const problems = [...first.problems, ...second.problems]
  if (!first.labels.size) problems.push(`${firstDir}: no labels`)
  for (const p of problems) console.error(p)
  if (problems.length) process.exit(1)
  const manifest = JSON.parse(readFileSync(join(ASSETS_ROOT, 'manifest.json'), 'utf8')).assets
  const path = join(ASSETS_ROOT, 'picture-mediums.json')
  const existing = args.includes('--replace') ? {} : JSON.parse(readFileSync(path, 'utf8'))
  const { labels, unset, missing } = mergeMediumLabels(
    first.labels,
    second.labels,
    manifest,
    existing,
  )
  if (!args.includes('--dry-run')) {
    writeFileSync(path, serializeMediumLabels(labels))
    const unsetFile = value('--unset')
    if (unsetFile) writeFileSync(resolve(unsetFile), `${unset.sort().join('\n')}\n`)
  }
  console.log(
    `${first.labels.size} labels, ${second.labels.size} second looks: ${Object.keys(labels).length} in the file, ${unset.length} of this pass unset, ${missing.length} not in the manifest${missing.length ? ` (${missing.join(' ')})` : ''}`,
  )
}
