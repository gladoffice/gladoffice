#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Import a delivery of added pages (the article and archive pages of Dot's SP1 package;
 * IMPORT.md, Page deliveries):
 *
 *   node tools/import-pages.mjs <folder holding delivery/> --base <templates folder the
 *        delivery was made from> [--root <a copy of packages/templates>] [--write]
 *        [--ids a,b] [--work <empty dir>]
 *
 * Checks `delivery/SHA256SUMS` and that each delivered template is its base plus the two
 * pages, then (with --write) appends the pages to the stored template (their header and
 * footer are the stored home page's) and merges the delivered texts, alt texts and post
 * fields into its translations (`translations.mjs apply` chooses the fonts and records the
 * source hashes). Without --write nothing is changed. The delivery is data: nothing in it
 * is run.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { TEMPLATES_ROOT, readTranslation } from '../scripts/build-translations.mjs'
import { TRANSLATED_LANGS } from '../scripts/translations-core.mjs'
import {
  appendPages,
  baseProblems,
  pagesWithStoredChrome,
  checksumProblems,
  translationJob,
  withPost,
} from './import-pages-core.mjs'
import { apply, writeTranslation } from './translations.mjs'

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

/**
 * @param {{ dir: string, base: string, root?: string, write?: boolean, ids?: string[], work?: string }} options
 * @returns {{ imported: string[], problems: Record<string, string[]>, written: number }}
 */
export function importPages({ dir, base, root = TEMPLATES_ROOT, write = false, ids, work }) {
  const delivery = join(dir, 'delivery')
  const problems = /** @type {Record<string, string[]>} */ ({})
  const add = (key, message) => (problems[key] ??= []).push(message)
  for (const message of checksumProblems(dir)) add('delivery', message)
  if (problems.delivery) return { imported: [], problems, written: 0 }

  const delivered = readdirSync(join(delivery, 'templates'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .sort()
  const wanted = ids?.length ? delivered.filter((id) => ids.includes(id)) : delivered
  // the jobs `translations.mjs apply` merges: an empty folder, `work` or one of ours
  let jobs = work
  const overlays = /** @type {Map<string, any>} */ (new Map())
  const imported = []
  for (const id of wanted) {
    const path = join(root, 'templates', `${id}.json`)
    if (!existsSync(path)) {
      add(id, 'no such template')
      continue
    }
    const stored = readFileSync(path, 'utf8')
    const baseTemplate = readJson(join(base, `${id}.json`))
    const deliveredTemplate = readJson(join(delivery, 'templates', `${id}.json`))
    const wrong = baseProblems(baseTemplate, deliveredTemplate)
    const { pages, problems: chrome } = wrong.length
      ? { pages: [], problems: [] }
      : pagesWithStoredChrome(baseTemplate, JSON.parse(stored), deliveredTemplate)
    if (wrong.length || chrome.length) {
      for (const message of [...wrong, ...chrome]) add(id, message)
      continue
    }
    const text = appendPages(stored, pages)
    const template = JSON.parse(text)
    const langs = TRANSLATED_LANGS.filter((lang) =>
      existsSync(join(delivery, 'translations', lang, `${id}.json`)),
    )
    const own = []
    for (const lang of langs) {
      const overlay = readJson(join(delivery, 'translations', lang, `${id}.json`))
      const storedTranslation = readTranslation(lang, id, root)
      if (!storedTranslation) {
        add(id, `${lang}: no stored translation to merge into`)
        continue
      }
      const { job, missing, unknown } = translationJob(template, lang, overlay, storedTranslation)
      for (const key of missing) add(id, `${lang}: ${key} has language and no translation`)
      for (const key of unknown) add(id, `${lang}: ${key} is no text or picture of the new pages`)
      overlays.set(`${lang}/${id}`, overlay)
      own.push([lang, job])
    }
    if (problems[id]) continue
    imported.push(id)
    if (!write) continue
    writeFileSync(path, text)
    jobs ??= mkdtempSync(join(tmpdir(), 'import-pages-'))
    mkdirSync(jobs, { recursive: true })
    for (const [lang, job] of own)
      writeFileSync(join(jobs, `${id}.${lang}.json`), JSON.stringify(job, null, 1) + '\n')
  }
  if (!write) return { imported, problems, written: 0 }

  let written = 0
  if (jobs)
    for (const result of apply({ dir: jobs, root })) {
      const key = result.id ?? result.file
      for (const message of result.problems) add(key, `${result.lang}: ${message}`)
      if (result.problems.length || !result.written) continue
      const stored = readTranslation(result.lang, result.id, root)
      writeTranslation(
        result.lang,
        result.id,
        withPost(stored, overlays.get(`${result.lang}/${result.id}`)),
        root,
      )
      written++
    }
  if (jobs && !work) rmSync(jobs, { recursive: true, force: true })
  return { imported, problems, written }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      base: { type: 'string' },
      root: { type: 'string' },
      write: { type: 'boolean' },
      ids: { type: 'string' },
      work: { type: 'string' },
    },
  })
  if (!positionals[0] || !values.base) {
    console.error(
      'usage: node tools/import-pages.mjs <folder holding delivery/> --base <templates folder the delivery was made from> [--root <a copy of packages/templates>] [--write] [--ids a,b] [--work <empty dir>]',
    )
    process.exit(2)
  }
  const result = importPages({
    dir: resolve(positionals[0]),
    base: resolve(values.base),
    root: values.root ? resolve(values.root) : TEMPLATES_ROOT,
    write: values.write,
    ids: values.ids?.split(','),
    work: values.work && resolve(values.work),
  })
  for (const [key, list] of Object.entries(result.problems))
    for (const message of list) console.log(`✗ ${key}: ${message}`)
  console.log(
    `${result.imported.length} template(s) ${values.write ? 'imported' : 'would import'}, ${result.written} translation file(s) written, ${Object.keys(result.problems).length} with problems`,
  )
  if (Object.keys(result.problems).length) process.exitCode = 1
}
