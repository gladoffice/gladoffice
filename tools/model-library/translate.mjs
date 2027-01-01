#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The model library's names and tags in 21 languages (docs/spec/scene3d.md, Model library):
 * translation batches for the delegated translators, merging their work into
 * `packages/model-library/translations/<lang>.json`, and the check that every language not
 * pending is complete. Run by a developer, never at runtime; nobody here writes a translation.
 *
 *   node tools/model-library/translate.mjs export <dir>  one <dir>/<lang>.json per language
 *                                                        with names or tags missing or stale
 *   node tools/model-library/translate.mjs merge <dir>   checks the finished batches, writes
 *                                                        the translation files, updates the
 *                                                        pending list, then tools/zh-tw.mjs
 *   node tools/model-library/translate.mjs check         exit 1 on a missing, stale or unknown
 *                                                        name or tag outside the pending list
 *
 * With `--samples` each command works on the SVG editor's samples instead
 * (`apps/svg/samples/`, docs/spec/svg-editor.md, Samples): the same files, rules and checks.
 * With `--svg-library` (or `--svg-library=<folder>`) it works on the SVG asset library
 * (`apps/svg/library/`, docs/spec/svg-asset-library.md, Import into the library) the same way.
 *
 * zh-TW is generated from zh (tools/zh-tw.mjs) and never exported, merged or checked here.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { glossary, NAMES, RULES as UI_RULES, TARGETS } from '../i18n-untranslated.mjs'
import { writeFileUnshared } from '../packs/unshared.mjs'
import { readLibraryIndex } from '../svg-assets/lib/library-index.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const PACKAGE = join(ROOT, 'packages/model-library')
export const TRANSLATIONS = join(PACKAGE, 'translations')
const LICENSE = 'SPDX-License-Identifier: Apache-2.0'
/** the longest name or tag a tile has room for */
export const MAX_LENGTH = 60

export { TARGETS }

/** The first 12 hex digits of the SHA-256 of an English name: a translation's `source`. */
export const sourceHash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12)

export const RULES = [
  'Each entry is the name of a 3D model in a library of free models, or a search tag of the library. Set `translation` to the text in this language.',
  '`kind: "name"` is what the library tile shows under the model\'s picture: a short noun phrase, like a product name in a catalogue, with the capitalisation the language uses for such names (most languages: only the first word). `category` says what kind of thing it is.',
  '`kind: "tag"` is a search word (lower case in English): give the word a user of this language would type to find such models, lower case where the language has case. `models` names a few models that carry the tag, for its sense.',
  `Keep each text under ${MAX_LENGTH} characters. Keep numbers ("Arm Chair 01") and brand names (Kenney, Poly Haven) as they are.`,
  'If the English text is already the word this language uses (an acronym such as SUV or UFO, a word the language borrows), set `translation` to exactly the English text.',
  '`previous` (when present) is the translation of an older English text; translate the new `en`.',
  ...UI_RULES.filter((rule) => /^(Chinese and Japanese|French:|Traditional Chinese)/.test(rule)),
  'When done, run: node tools/model-library/translate.mjs merge <the folder of this file>',
]

/** languages written without Latin letters: an English text left there is a mistake */
const NON_LATIN = new Set(['zh', 'ja', 'ko', 'ru', 'ar', 'he', 'hi', 'th'])

const readJson = (name) => JSON.parse(readFileSync(join(PACKAGE, name), 'utf8'))

/**
 * The catalogue with the sample scenes (`scenes.json`; scene3d.md, New from template) among
 * its models: their names and tags are translated with the models'.
 */
export function readCatalogue() {
  const catalogue = readJson('catalogue.json')
  return { ...catalogue, models: [...catalogue.models, ...readJson('scenes.json').scenes] }
}

/** The SVG editor's samples (docs/spec/svg-editor.md, Samples) */
export const SAMPLES = join(ROOT, 'apps/svg/samples')
export const SAMPLE_TRANSLATIONS = join(SAMPLES, 'translations')

/** the samples' manifest in the catalogue's shape (`models`, each with its category) */
export const readSamples = () => ({
  models: JSON.parse(readFileSync(join(SAMPLES, 'samples.json'), 'utf8')).samples.map((sample) => ({
    ...sample,
    category: 'svg',
  })),
})

/** The rules for the samples: an SVG drawing or animation in place of a 3D model */
export const SAMPLE_RULES = [
  'Each entry is the name of an SVG drawing or animation in a library of samples, or a search tag of the library. Set `translation` to the text in this language.',
  '`kind: "name"` is what the gallery card shows under the sample\'s picture: a short noun phrase, like a product name in a catalogue, with the capitalisation the language uses for such names (most languages: only the first word).',
  RULES[2]
    .replace('models that carry the tag', 'samples that carry the tag')
    .replace('such models', 'such samples'),
  `Keep each text under ${MAX_LENGTH} characters. Keep numbers and brand names as they are.`,
  ...RULES.slice(4, -1),
  'When done, run: node tools/model-library/translate.mjs merge --samples <the folder of this file>',
]

/** The SVG asset library (docs/spec/svg-asset-library.md, Import into the library) */
export const SVG_LIBRARY = join(ROOT, 'apps/svg/library')

/**
 * the library's `index.json` in the catalogue's shape (each asset has its category), with
 * its licence for the translation files (CC0-1.0, svg-asset-library.md, 1)
 */
export function readSvgLibrary(dir = SVG_LIBRARY) {
  const file = join(dir, 'index.json')
  const index = readLibraryIndex(JSON.parse(readFileSync(file, 'utf8')))
  if (!index) throw new Error(`${file}: unsupported SVG library index`)
  return {
    models: index.assets,
    ...(index.license ? { license: `SPDX-License-Identifier: ${index.license}` } : {}),
  }
}

/** The rules for the library: an SVG asset that documents insert in place of a 3D model */
export const SVG_LIBRARY_RULES = [
  'Each entry is the name of an SVG asset (a person, an animal, an object, a vehicle, a building, a piece of nature or a symbol) in a library of drawings that documents, slides and videos insert, or a search tag of the library. Set `translation` to the text in this language.',
  RULES[1]
    .replace('the library tile', 'the picker tile')
    .replace("the model's picture", "the asset's picture"),
  RULES[2]
    .replace('models that carry the tag', 'assets that carry the tag')
    .replace('such models', 'such assets'),
  ...SAMPLE_RULES.slice(3, -1),
  'When done, run: node tools/model-library/translate.mjs merge --svg-library <the folder of this file>',
]

/** `translations/pending.json`'s list */
export const readPending = (dir = TRANSLATIONS) =>
  JSON.parse(readFileSync(join(dir, 'pending.json'), 'utf8')).pending

/** every target language's translations (an empty set where there is no file) */
export function readTranslations(dir = TRANSLATIONS) {
  return Object.fromEntries(
    TARGETS.map((lang) => {
      const path = join(dir, `${lang}.json`)
      return [lang, existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : empty()]
    }),
  )
}

const empty = () => ({ license: LICENSE, names: {}, source: {}, tags: {} })
const has = (record, key) => !!record && Object.hasOwn(record, key)

/** each English tag with up to three names of models that carry it, in catalogue order */
function tagsOf(catalogue) {
  const tags = new Map()
  for (const entry of catalogue.models)
    for (const tag of entry.tags) {
      const models = tags.get(tag) ?? []
      if (models.length < 3) models.push(entry.name)
      tags.set(tag, models)
    }
  return tags
}

/** the names and tags of `translations` that are missing or stale, as batch entries */
export function todo(catalogue, translations) {
  const entries = []
  for (const entry of catalogue.models) {
    const done = has(translations.names, entry.id) && translations.names[entry.id]
    const fresh = done && translations.source?.[entry.id] === sourceHash(entry.name)
    if (fresh) continue
    entries.push({
      kind: 'name',
      id: entry.id,
      en: entry.name,
      category: entry.category,
      ...(done ? { previous: translations.names[entry.id] } : {}),
      translation: null,
    })
  }
  for (const [tag, models] of tagsOf(catalogue)) {
    if (has(translations.tags, tag) && translations.tags[tag]) continue
    entries.push({ kind: 'tag', id: tag, en: tag, models, translation: null })
  }
  return entries
}

/** The batch of every target language with something to do: `{ [lang]: batch }`. */
export function batches(catalogue, translationsByLang, rules = RULES) {
  const terms = glossary().map(([english, notes]) => ({ english, notes }))
  const out = {}
  for (const lang of TARGETS) {
    const entries = todo(catalogue, translationsByLang[lang] ?? empty())
    if (entries.length) out[lang] = { lang, language: NAMES[lang], rules, glossary: terms, entries }
  }
  return out
}

/** Why the translation of one batch entry cannot be taken (empty when it can). */
export function entryProblems(lang, entry) {
  const where = `${lang} ${entry.kind} ${entry.id}`
  const text = entry.translation
  if (typeof text !== 'string') return [`${where}: not translated`]
  if (!text.trim()) return [`${where}: empty`]
  if (text !== text.trim()) return [`${where}: spaces around "${text}"`]
  if ([...text].length > MAX_LENGTH) return [`${where}: longer than ${MAX_LENGTH} characters`]
  if (text === entry.en && entry.same !== true && !sameIsPlausible(lang, text))
    return [`${where}: left in English ("${text}")`]
  return []
}

/**
 * An English text kept as is can be right: an acronym or a code (no lower-case letter, or a
 * digit), or a word or two a language written in Latin letters borrows.
 */
function sameIsPlausible(lang, text) {
  if (!/\p{Ll}/u.test(text) || /\d/.test(text)) return true
  return !NON_LATIN.has(lang) && text.split(/\s+/).length <= 2
}

/** `translations` with its keys sorted and without ids or tags the catalogue lacks */
export function tidy(catalogue, translations) {
  const ids = new Set(catalogue.models.map((entry) => entry.id))
  const tags = tagsOf(catalogue)
  const pick = (record, keep) =>
    Object.fromEntries(
      Object.entries(record ?? {})
        .filter(([key, value]) => keep(key) && typeof value === 'string' && value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    )
  const names = pick(translations.names, (id) => ids.has(id))
  return {
    license: catalogue.license ?? LICENSE,
    names,
    source: pick(translations.source, (id) => has(names, id)),
    tags: pick(translations.tags, (tag) => tags.has(tag)),
  }
}

/**
 * One finished batch merged into the language's translations: `{ translations, problems }`;
 * with a problem nothing of the batch is taken.
 */
export function mergeBatch(catalogue, translations, batch) {
  const lang = batch.lang
  const byId = new Map(catalogue.models.map((entry) => [entry.id, entry]))
  const tags = tagsOf(catalogue)
  const problems = []
  for (const entry of batch.entries ?? []) {
    if (entry.kind === 'name' && byId.get(entry.id)?.name !== entry.en)
      problems.push(`${lang} name ${entry.id}: not in the catalogue as "${entry.en}"`)
    else if (entry.kind === 'tag' && (!tags.has(entry.id) || entry.en !== entry.id))
      problems.push(`${lang} tag ${entry.id}: not a tag of the catalogue`)
    else if (entry.kind !== 'name' && entry.kind !== 'tag')
      problems.push(`${lang} ${entry.id}: unknown kind ${entry.kind}`)
    else problems.push(...entryProblems(lang, entry))
  }
  if (problems.length) return { translations, problems }
  const next = {
    names: { ...translations.names },
    source: { ...translations.source },
    tags: { ...translations.tags },
  }
  for (const entry of batch.entries) {
    if (entry.kind === 'tag') next.tags[entry.id] = entry.translation
    else {
      next.names[entry.id] = entry.translation
      next.source[entry.id] = sourceHash(entry.en)
    }
  }
  return { translations: tidy(catalogue, next), problems }
}

/**
 * What is wrong with the translations: in every language an id or tag the catalogue lacks,
 * and in a language not pending a missing or stale name or tag; a pending language that is
 * complete must leave the list.
 */
export function checkProblems(catalogue, translationsByLang, pending) {
  const problems = []
  const ids = new Set(catalogue.models.map((entry) => entry.id))
  const tags = tagsOf(catalogue)
  if (pending.join() !== [...new Set(pending)].sort().join())
    problems.push('pending.json: the list must be sorted, each language once')
  for (const lang of pending)
    if (!TARGETS.includes(lang)) problems.push(`pending.json: ${lang} is not a translated language`)
  for (const lang of TARGETS) {
    const t = translationsByLang[lang] ?? empty()
    for (const id of Object.keys(t.names ?? {}))
      if (!ids.has(id)) problems.push(`${lang}: name of ${id}, which is not in the catalogue`)
    for (const tag of Object.keys(t.tags ?? {}))
      if (!tags.has(tag)) problems.push(`${lang}: tag "${tag}", which is not in the catalogue`)
    const left = todo(catalogue, t)
    if (pending.includes(lang)) {
      if (!left.length) problems.push(`${lang}: complete, take it off pending.json`)
      continue
    }
    for (const entry of left)
      problems.push(
        `${lang} ${entry.kind} ${entry.id}: ${'previous' in entry ? 'stale' : 'missing'}`,
      )
  }
  return problems
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`

function writePending(pending, dir) {
  const path = join(dir, 'pending.json')
  const file = JSON.parse(readFileSync(path, 'utf8'))
  writeFileUnshared(path, json({ ...file, pending: [...pending].sort() }))
}

/** `export <dir>`: the batches written; `{ [lang]: entries }` */
export function exportTo(
  out,
  { catalogue = readCatalogue(), dir = TRANSLATIONS, rules = RULES } = {},
) {
  mkdirSync(out, { recursive: true })
  const counts = {}
  for (const [lang, batch] of Object.entries(batches(catalogue, readTranslations(dir), rules))) {
    writeFileSync(join(out, `${lang}.json`), json(batch))
    counts[lang] = batch.entries.length
  }
  return counts
}

/** `merge <dir>`: `{ merged: [lang…], problems }`; a batch with a problem is left out */
export function mergeFrom(from, { catalogue = readCatalogue(), dir = TRANSLATIONS } = {}) {
  const all = readTranslations(dir)
  let pending = readPending(dir)
  const merged = []
  const problems = []
  for (const name of readdirSync(from)
    .filter((file) => file.endsWith('.json'))
    .sort()) {
    const batch = JSON.parse(readFileSync(join(from, name), 'utf8'))
    if (!TARGETS.includes(batch.lang)) {
      problems.push(`${name}: not a batch of a translated language`)
      continue
    }
    const result = mergeBatch(catalogue, all[batch.lang], batch)
    if (result.problems.length) {
      problems.push(...result.problems)
      continue
    }
    all[batch.lang] = result.translations
    writeFileUnshared(join(dir, `${batch.lang}.json`), json(result.translations))
    if (!todo(catalogue, result.translations).length)
      pending = pending.filter((lang) => lang !== batch.lang)
    merged.push(batch.lang)
  }
  writePending(pending, dir)
  return { merged, problems }
}

/** What a command works on: `{ what, catalogue, dir, rules }` from its flags */
function setOf(flags) {
  const library = flags.find((flag) => /^--svg-library(=|$)/.test(flag))
  if (library) {
    const folder = library.includes('=')
      ? resolve(library.slice(library.indexOf('=') + 1))
      : SVG_LIBRARY
    if (!existsSync(join(folder, 'index.json'))) {
      console.error(`no SVG library at ${folder}: index.json is missing (bun run assets:fetch)`)
      process.exit(1)
    }
    const dir = join(folder, 'translations')
    return { what: 'SVG library', catalogue: readSvgLibrary(folder), dir, rules: SVG_LIBRARY_RULES }
  }
  if (flags.includes('--samples'))
    return {
      what: 'SVG sample',
      catalogue: readSamples(),
      dir: SAMPLE_TRANSLATIONS,
      rules: SAMPLE_RULES,
    }
  return { what: 'model library', catalogue: readCatalogue(), dir: TRANSLATIONS, rules: RULES }
}

function main(args) {
  const [command, dir] = args.filter((arg) => !arg.startsWith('--'))
  const set = setOf(args.filter((arg) => arg.startsWith('--')))
  if (command === 'export' && dir) {
    const counts = exportTo(dir, set)
    const list = Object.entries(counts)
    console.log(list.length ? list.map(([l, n]) => `${l} ${n}`).join(', ') : 'nothing to do')
    return
  }
  if (command === 'merge' && dir) {
    const { merged, problems } = mergeFrom(dir, set)
    for (const problem of problems) console.error(problem)
    console.log(`merged: ${merged.join(', ') || 'none'}`)
    if (merged.includes('zh'))
      execFileSync('node', [join(ROOT, 'tools/zh-tw.mjs')], { stdio: 'inherit' })
    if (problems.length) process.exitCode = 1
    return
  }
  if (command === 'check') {
    const pending = readPending(set.dir)
    const problems = checkProblems(set.catalogue, readTranslations(set.dir), pending)
    for (const problem of problems) console.error(problem)
    if (problems.length) process.exit(1)
    console.log(`${set.what} translations: complete except ${pending.join(', ') || 'none'}`)
    return
  }
  console.error(
    'usage: translate.mjs [--samples | --svg-library[=<folder>]] export <dir> | merge <dir> | check',
  )
  process.exit(2)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
