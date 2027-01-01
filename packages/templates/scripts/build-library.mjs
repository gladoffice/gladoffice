#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Builds the image library's records (IMAGES.md, Image library records): one record
 * in `assets/library.json` for every picture in `assets/manifest.json`. Incremental and
 * idempotent: a picture is measured only when it is new, its bytes changed (SHA-256) or the
 * measurement method changed; the other fields come from the manifest and the templates
 * on every run. The template build (`build-index.mjs`) and the style picture import run
 * it; run it by hand after adding pictures or templates.
 *
 *   node scripts/build-library.mjs           # update the records
 *   node scripts/build-library.mjs --check   # exit 1 when the records are not up to date
 *   node scripts/build-library.mjs --all     # measure every picture again
 */
import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'
import { gzipSync } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MEASURE_VERSION } from './picture-measure.mjs'
import { similarSubjects, subjectOf } from '@gladoffice/stylepick/picker/subjects'
import { requireEditable } from '../../../tools/packs/snapshots.mjs'
import { toTraditional } from '../../../tools/zh-tw.mjs'
import { altFiles } from './picture-alts.mjs'
import { readStyleNames } from './style-names.mjs'
import {
  conceptSet,
  derivedFields,
  libraryIndex,
  libraryNames,
  libraryRecord,
  measuredOf,
  pictureUses,
  serializeLibrary,
  styleMediumsOf,
} from './picture-records.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const TEMPLATES_ROOT = join(here, '..')

/** The library's files below a package root. */
export const libraryPaths = (root = TEMPLATES_ROOT) => ({
  manifest: join(root, 'assets', 'manifest.json'),
  library: join(root, 'assets', 'library.json'),
  listed: join(root, 'assets', 'library-exclude.json'),
  // stylepick's subject list and its labels for every picture (docs/spec/stylepick.md 6)
  subjectList: join(root, '..', 'stylepick', 'data', 'subjects.json'),
  subjects: join(root, '..', 'stylepick', 'data', 'picture-subjects.json'),
  // reviewed medium labels (name → medium) and stylepick's style data (IMAGES.md §12, medium)
  mediums: join(root, 'assets', 'picture-mediums.json'),
  styleData: join(root, '..', 'stylepick', 'data', 'styles.json'),
  img: join(root, 'assets', 'img'),
  templates: join(root, 'templates'),
  index: join(root, 'src', 'library'),
  styles: join(root, 'styles', 'styles.json'),
  // the template search lexicon's English concepts (scripts/build-lexicon.mjs)
  concepts: join(root, 'lexicon', 'concepts.json'),
})

/** quality.md (Budgets): each file of the browser index, gzip (level 9) */
export const INDEX_FILE_BUDGET = 48 * 1024

/** The interface languages (`@gladoffice/i18n` LANGS): a names file each. */
export const NAME_LANGS = Object.freeze([
  'en',
  'fr',
  'zh',
  'zh-TW',
  'de',
  'es',
  'ja',
  'ko',
  'pt',
  'it',
  'ru',
  'ar',
  'hi',
  'id',
  'vi',
  'th',
  'nl',
  'pl',
  'cs',
  'ms',
  'he',
])

const readJson = (path, fallback) =>
  existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback

/**
 * What decides the derived fields besides the manifest and the templates: the pictures
 * listed as not for the library (`assets/library-exclude.json`, name → why: decoration
 * or texture baked in), the subject each picture is labelled with (stylepick's
 * `data/picture-subjects.json`), for a picture not labelled yet, stylepick's keyword
 * mapper over its `Subject:` sentence or description (`subjectOf`), and the lexicon's
 * concepts its keywords are (`lexicon/concepts.json`), the reviewed medium labels
 * (`assets/picture-mediums.json`) and each style's medium (stylepick's `data/styles.json`).
 */
export function librarySources(root = TEMPLATES_ROOT) {
  const paths = libraryPaths(root)
  const list = readJson(paths.subjectList, null)
  const concepts = readJson(paths.concepts, null)
  return {
    listed: readJson(paths.listed, {}),
    subjects: readJson(paths.subjects, {}),
    mediums: readJson(paths.mediums, {}),
    styleMediums: styleMediumsOf(readJson(paths.styleData, [])),
    ...(list ? { subjectOf: (text) => (text && subjectOf(text, list)) || undefined } : {}),
    ...(concepts ? { concepts: conceptSet(concepts) } : {}),
  }
}

/** Similar subjects (stylepick's `similarSubjects`), or none without the subject list. */
export function similarSubjectsOf(root = TEMPLATES_ROOT) {
  const list = readJson(libraryPaths(root).subjectList, null)
  return list ? (id) => similarSubjects(id, list) : undefined
}

/** Every template of the package, parsed. */
export function readTemplates(root = TEMPLATES_ROOT) {
  const dir = libraryPaths(root).templates
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
}

const HASH_WORKER = `
const { parentPort, workerData } = require('node:worker_threads')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
parentPort.postMessage(workerData.names.map((name) => {
  const bytes = readFileSync(join(workerData.dir, name))
  return [name, createHash('sha256').update(bytes).digest('hex'), bytes.length]
}))
`

/**
 * SHA-256 and size of each file `names` in `dir`, read and hashed by one worker per
 * processor. @returns {Promise<Map<string, { sha256: string, bytes: number }>>}
 */
export async function hashFiles(dir, names) {
  const workers = Math.max(1, Math.min(availableParallelism(), Math.ceil(names.length / 64)))
  const parts = await Promise.all(
    Array.from({ length: workers }, (_, w) => {
      const slice = names.filter((_, i) => i % workers === w)
      return new Promise((resolve, reject) => {
        const worker = new Worker(HASH_WORKER, { eval: true, workerData: { dir, names: slice } })
        worker.once('message', resolve)
        worker.once('error', reject)
      })
    }),
  )
  return new Map(parts.flat().map(([name, sha256, bytes]) => [name, { sha256, bytes }]))
}

/**
 * Updates `assets/library.json`. `measure(dir, items)` measures pictures (by default in a
 * browser, `tools/images/measure-pictures.mjs`); with `check` nothing is measured or
 * written and `changed` says whether a run would change the file. Returns what it did,
 * with the time each part took in milliseconds.
 * @param {{ root?: string, all?: boolean, check?: boolean, measure?: Function, templates?: object[], log?: (line: string) => void }} [options]
 */
export async function buildLibrary(options = {}) {
  const { root = TEMPLATES_ROOT, all = false, check = false, log = () => {} } = options
  const paths = libraryPaths(root)
  const times = {}
  let t = performance.now()
  const lap = (key) => {
    const now = performance.now()
    times[key] = Math.round(now - t)
    t = now
  }
  const manifest = readJson(paths.manifest, { assets: {} }).assets
  const templates = options.templates ?? readTemplates(root)
  const uses = pictureUses(templates)
  const sources = librarySources(root)
  const before = existsSync(paths.library) ? readFileSync(paths.library, 'utf8') : ''
  const old = before ? JSON.parse(before) : { measure: MEASURE_VERSION, pictures: {} }
  lap('read')

  const names = Object.keys(manifest)
  const hashes = await hashFiles(paths.img, names)
  lap('hash')

  const remeasure = all || old.measure !== MEASURE_VERSION
  const stale = names.filter(
    (name) => remeasure || old.pictures?.[name]?.sha256 !== hashes.get(name)?.sha256,
  )
  const staleSet = new Set(stale)
  const measured = new Map()
  if (stale.length && !check) {
    log(`measuring ${stale.length} picture(s)…`)
    const measure =
      options.measure ?? (await import('../tools/images/measure-pictures.mjs')).measurePictures
    const results = await measure(
      paths.img,
      stale.map((name) => ({ name, prompt: manifest[name].prompt })),
    )
    const failed = results.filter((r) => r.error)
    if (failed.length)
      throw new Error(
        `could not measure ${failed.length} picture(s): ${failed
          .slice(0, 5)
          .map((r) => `${r.name} (${r.error})`)
          .join(', ')}`,
      )
    for (const result of results) measured.set(result.name, result)
  }
  lap('measure')

  /** @type {Record<string, ReturnType<typeof libraryRecord>>} */
  const pictures = {}
  for (const name of names) {
    const asset = manifest[name]
    const fresh = measured.get(name)
    const previous = old.pictures?.[name]
    if (!fresh && (!previous || staleSet.has(name))) continue // only in --check
    pictures[name] = libraryRecord(
      {
        .../** @type {{ sha256: string, bytes: number }} */ (hashes.get(name)),
        width: asset.width,
        height: asset.height,
      },
      fresh ?? measuredOf(previous),
      derivedFields(name, asset, uses.get(name), sources),
    )
  }
  const text = serializeLibrary({ measure: MEASURE_VERSION, pictures })
  const changed = check ? stale.length > 0 || text !== before : text !== before
  if (changed && !check) writeFileSync(paths.library, text)
  lap('write')
  const total = Object.values(times).reduce((a, b) => a + b, 0)
  log(
    `library: ${names.length} pictures, ${stale.length} measured, ${changed ? (check ? 'out of date' : 'updated') : 'unchanged'} (${(total / 1000).toFixed(1)} s: ${Object.entries(
      times,
    )
      .map(([k, v]) => `${k} ${(v / 1000).toFixed(1)} s`)
      .join(', ')})`,
  )
  return {
    pictures: names.length,
    measured: check ? 0 : stale.length,
    stale: stale.length,
    changed,
    times,
  }
}

/**
 * Writes the browser picture index (`src/library/`, served as `library/` beside the
 * template files) from `assets/library.json`, with the browse order's template counts (from
 * `templates`, the package's by default) and the manifest's import days and origins
 * (docs/spec/libraries.md, 8). Returns the file names.
 * @param {string} [root]
 * @param {object[]} [templates]
 */
export function writeLibraryIndex(root = TEMPLATES_ROOT, templates = readTemplates(root)) {
  const paths = libraryPaths(root)
  const { pictures } = JSON.parse(readFileSync(paths.library, 'utf8'))
  const styles = JSON.parse(readFileSync(paths.styles, 'utf8')).filter((s) => s.byeskills)
  const uses = new Map([...pictureUses(templates)].map(([name, use]) => [name, use.templates.size]))
  const files = libraryIndex(pictures, styles, similarSubjectsOf(root), {
    size: (text) => gzipSync(text, { level: 9 }).length,
    budget: INDEX_FILE_BUDGET,
    uses,
    manifest: readJson(paths.manifest, { assets: {} }).assets,
  })
  const subjectData = readJson(paths.subjectList, null)
  if (subjectData && root === TEMPLATES_ROOT) {
    // style names: English from the vocabulary, the others' labels from styles/i18n
    const names = { en: Object.fromEntries(styles.map((s) => [s.id, s.en])) }
    for (const [lang, table] of Object.entries(readStyleNames()))
      if (lang !== 'en')
        names[lang] = Object.fromEntries(Object.entries(table).map(([id, [label]]) => [id, label]))
    Object.assign(
      files,
      libraryNames(
        /** @type {{ subjects: string[], styles: string[] }} */ (files['index.json']),
        subjectData,
        names,
        NAME_LANGS,
        (lang, zh) => (lang === 'zh-TW' && zh ? toTraditional(zh) : undefined),
      ),
    )
  }
  const tables = Object.fromEntries(
    NAME_LANGS.map((lang) => [
      lang,
      readJson(join(root, 'translations', `picture-alts.${lang}.json`), {}),
    ]),
  )
  const alts = altFiles(pictures, tables, toTraditional)
  Object.assign(files, alts.files)
  Object.assign(/** @type {object} */ (files['index.json']), { altLangs: alts.langs })
  requireEditable(paths.index)
  rmSync(paths.index, { recursive: true, force: true })
  mkdirSync(paths.index, { recursive: true })
  for (const [name, content] of Object.entries(files))
    writeFileSync(join(paths.index, name), `${JSON.stringify(content)}\n`)
  return Object.keys(files)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2)
  const result = await buildLibrary({
    all: args.includes('--all'),
    check: args.includes('--check'),
    log: (line) => console.log(line),
  })
  if (args.includes('--check') && result.changed) process.exit(1)
}
