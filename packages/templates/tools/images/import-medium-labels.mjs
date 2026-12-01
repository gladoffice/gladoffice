#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Imports the reviewed medium labels (IMAGES.md §12, `medium`) into
 * `assets/picture-mediums.json` from two Codex vision passes: folders of JSON arrays of
 * `{ file: "./assets/img/<name>", medium, confidence }`. A first-pass label at confidence 0.8
 * or more is kept; one below is kept when the second pass agrees, the first pass's is kept when
 * the second differs within the same medium group, and it stays unset when the groups differ or
 * the second pass has no label for it. A picture the manifest lacks is left out. Rerunnable:
 * the file is written from the two passes alone.
 *
 *   node tools/images/import-medium-labels.mjs --first <dir> --second <dir> [--unset <file>] [--dry-run]
 *
 * Then `node scripts/build-index.mjs` (the library records and the browser index).
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ASSETS_ROOT } from '../../scripts/assets-core.mjs'
import { PICTURE_MEDIUMS, mediumGroup } from '../../scripts/picture-records.mjs'

/** a first-pass label this sure is kept without a second look */
export const SURE = 0.8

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
 * The labels to keep from the two passes (the merge rule above), the pictures left unset with
 * why, and those the manifest lacks.
 * @param {Map<string, { medium: string, confidence: number }>} first
 * @param {Map<string, { medium: string, confidence: number }>} second
 * @param {Record<string, unknown>} manifest the manifest's assets
 */
export function mergeMediumLabels(first, second, manifest) {
  /** @type {Record<string, string>} */
  const labels = {}
  /** @type {string[]} */
  const unset = []
  /** @type {string[]} */
  const missing = []
  for (const [name, { medium, confidence }] of first) {
    if (!Object.hasOwn(manifest, name)) {
      missing.push(name)
      continue
    }
    if (confidence >= SURE) {
      labels[name] = medium
      continue
    }
    const again = second.get(name)
    if (!again) unset.push(`${name}\t${medium}\tno second look`)
    else if (again.medium === medium || mediumGroup(again.medium) === mediumGroup(medium))
      labels[name] = medium
    else unset.push(`${name}\t${medium}\t${again.medium}\tgroups differ`)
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
  if (!firstDir || !secondDir) {
    console.error('usage: --first <dir> --second <dir> [--unset <file>] [--dry-run]')
    process.exit(2)
  }
  const first = readPass(resolve(firstDir))
  const second = readPass(resolve(secondDir))
  const problems = [...first.problems, ...second.problems]
  for (const p of problems) console.error(p)
  if (problems.length) process.exit(1)
  const manifest = JSON.parse(readFileSync(join(ASSETS_ROOT, 'manifest.json'), 'utf8')).assets
  const { labels, unset, missing } = mergeMediumLabels(first.labels, second.labels, manifest)
  if (!args.includes('--dry-run')) {
    writeFileSync(join(ASSETS_ROOT, 'picture-mediums.json'), serializeMediumLabels(labels))
    const unsetFile = value('--unset')
    if (unsetFile) writeFileSync(resolve(unsetFile), `${unset.sort().join('\n')}\n`)
  }
  console.log(
    `${first.labels.size} first-pass and ${second.labels.size} second-look labels: ${Object.keys(labels).length} kept, ${unset.length} unset, ${missing.length} not in the manifest${missing.length ? ` (${missing.join(' ')})` : ''}`,
  )
}
