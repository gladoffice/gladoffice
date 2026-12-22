// SPDX-License-Identifier: Apache-2.0
// Template data, stylepick picker and engine, and image library index checks, split out of
// tools/check-web-build.mjs.
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import { brotliCompress, constants, gzipSync } from 'node:zlib'
import { promisify } from 'node:util'
import { categoryFileBudget } from '../../packages/templates/scripts/catalog-files.mjs'
import { KEYWORD_SHARD_GZIP } from '../../packages/templates/scripts/picture-records.mjs'
import {
  TEMPLATE_FOLDER,
  TEMPLATE_SHARDS,
  templateShards,
} from '../../packages/templates/scripts/shards.mjs'

/** quality.md (Budgets): stylepick's picker data per language and its entry, gzip */
export const PICKER_BROWSE_GZIP = 80 * 1024
export const PICKER_SEARCH_GZIP = 320 * 1024
export const PICKER_NAMES_GZIP = 32 * 1024
export const PICKER_GZIP = 20 * 1024
export const PROMPT_GZIP = 20 * 1024
const promptModule = /packages\/stylepick\/src\/prompt\//
const pickerModule = /packages\/stylepick\/src\/picker\//
// stylepick itself, and the picker dialog with the modules only it uses (loaded on demand)
const stylepickOrPicker =
  /packages\/stylepick\/|packages\/artboard\/src\/stylepicker\/(?:StylePicker|StyleCardView|search|filter|virtual|storage)\b/
/** quality.md (Budgets): stylepick's engine chunk, gzip */
export const ENGINE_GZIP = 42 * 1024
// its data hash is shared with the picker entry, so it may be a chunk of its own
const engineModule = /packages\/stylepick\/src\/engine\/(?!data-hash\.)/
// Start blank (stylepick.md 5.8.13): its own entry, loaded on the first Start blank
const blankModule = /packages\/stylepick\/src\/engine\/blank\./
const catalogueIndex = /packages\/templates\/src\/index\.json(?:$|\?)/

/**
 * quality.md (Budgets): each file of the template catalogue and search data within its
 * own ceiling (`categoryFileBudget`), counted per category. Binary indexes use their
 * served gzip size, JSON its Brotli size. No ceiling covers
 * every category: Template library is their sum (`templateDataSizes`). `categories` are the
 * categories whose files must all be there.
 * @param {Iterable<string>} [categories]
 */
export function templateDataErrors(files, categories = []) {
  const errors = []
  const have = new Set(files.map((file) => file.path))
  if (!files.some((file) => file.path.startsWith('catalog/')))
    errors.push('Missing the template catalogue (catalog/<category>.json)')
  for (const category of categories) {
    for (const path of [
      `catalog/${category}.json`,
      `search/${category}.json`,
      `search/${category}.idx`,
      `search/${category}.cjk`,
    ])
      if (!have.has(path)) errors.push(`Missing template ${path}`)
  }
  for (const { path, brotli, gzip } of files) {
    const budget = categoryFileBudget(path)
    if (budget === undefined) continue
    const binary = /\.(idx|cjk)$/.test(path)
    const size = binary ? gzip : brotli
    if (binary ? size > budget : size >= budget)
      errors.push(
        `${path} is ${(size / 1024).toFixed(1)} KiB ${binary ? 'gzip' : 'Brotli'}, over its budget of ${budget / 1024} KiB.`,
      )
  }
  return errors
}

/**
 * Each category's catalogue and search file sizes (`{ brotli, gzip }`), the totals that
 * Template library fetches (every category's catalogue, then every category's search file),
 * and the per-language lexicon shards; names files are left out (one language's at a time).
 */
export function templateDataSizes(files) {
  const zero = () => ({ brotli: 0, gzip: 0 })
  const byCategory = new Map()
  const totals = () => ({ catalogue: zero(), search: zero(), idx: 0, cjk: 0 })
  const all = totals()
  const shards = { count: 0, brotli: 0, largest: 0 }
  for (const { path, brotli, gzip } of files) {
    if (/^search\/lexicon\.[a-zA-Z-]+\.\d+\.json$/.test(path)) {
      shards.count++
      shards.brotli += brotli
      shards.largest = Math.max(shards.largest, brotli)
      continue
    }
    const match = path.match(/^(catalog|search)\/([a-z-]+)\.(json|idx|cjk)$/)
    if (!match) continue
    const kind = match[1] === 'catalog' ? 'catalogue' : 'search'
    const category = match[2]
    if (!byCategory.has(category)) byCategory.set(category, { category, ...totals() })
    const row = byCategory.get(category)
    const ext = match[3]
    if (ext !== 'json') {
      row[ext] = gzip
      all[ext] += gzip
      continue
    }
    row[kind] = { brotli, gzip }
    all[kind].brotli += brotli
    all[kind].gzip += gzip
  }
  const categories = [...byCategory.values()].sort((a, b) => (a.category < b.category ? -1 : 1))
  return { categories, all, shards }
}

export const brotli11 = promisify(brotliCompress)

/**
 * docs/spec/architecture.md, Templates, Template shards: the templates are exactly the fixed
 * set of shards, so a new template adds no file. `paths` are the template files' paths
 * (the template site's, or `dist/templates/`'s), `/`-separated.
 */
export function templateShardErrors(paths) {
  const errors = []
  const names = new Set(templateShards().map((shard) => `${TEMPLATE_FOLDER}${shard}.json`))
  let count = 0
  for (const path of paths)
    if (!path.includes('/') && path.endsWith('.json'))
      errors.push(`${path}: templates belong in their shards (${TEMPLATE_FOLDER}<xxx>.json)`)
    else if (path.startsWith(TEMPLATE_FOLDER))
      if (names.has(path)) count++
      else errors.push(`${path}: not one of the template shards`)
  if (count !== TEMPLATE_SHARDS)
    errors.push(
      `${count.toLocaleString('en')} template shards, not ${TEMPLATE_SHARDS.toLocaleString('en')}`,
    )
  return errors
}

/** The category data files below `root` with their Brotli (quality 11) and gzip sizes. */
export async function measureTemplateData(root) {
  const paths = ['catalog', 'search'].flatMap((folder) =>
    existsSync(resolve(root, folder))
      ? readdirSync(resolve(root, folder))
          .filter((name) => /\.(json|idx|cjk)$/.test(name))
          .map((name) => `${folder}/${name}`)
      : [],
  )
  // the thread pool compresses several files at once
  return Promise.all(
    paths.map(async (path) => {
      const bytes = readFileSync(resolve(root, path))
      if (!path.endsWith('.json')) return { path, gzip: bytes.length }
      const brotli = await brotli11(bytes, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: 11,
          [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
        },
      })
      return { path, brotli: brotli.length, gzip: gzipSync(bytes, { level: 9 }).length }
    }),
  )
}

/**
 * The style picker's rules (quality.md, Budgets: stylepick picker): the chunk with the picker
 * entry within 20 KB gzip; no stylepick or picker UI in the initial JavaScript or the
 * template catalogue index's chunk.
 */
export function pickerErrors(report) {
  const errors = []
  const gzip = new Map((report.sizes ?? []).map((entry) => [entry.file, entry.gzip]))
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const ids = modules.map((id) => id.replaceAll('\\', '/'))
    const size = gzip.get(chunk)
    if (ids.some((id) => pickerModule.test(id)) && size !== undefined && size > PICKER_GZIP)
      errors.push(
        `${chunk} (stylepick's picker) is ${size} bytes gzip, over its budget of ${PICKER_GZIP / 1024} KB.`,
      )
    if (ids.some((id) => promptModule.test(id)) && size !== undefined && size > PROMPT_GZIP)
      errors.push(
        `${chunk} (stylepick's prompt) is ${size} bytes gzip, over its budget of ${PROMPT_GZIP / 1024} KB.`,
      )
    const styled = ids.find((id) => stylepickOrPicker.test(id))
    if (styled && initial.has(chunk))
      errors.push(`Style picker code entered the initial shell: ${styled}`)
    if (styled && ids.some((id) => catalogueIndex.test(id)))
      errors.push(`Style picker code entered the template catalogue index's chunk: ${styled}`)
  }
  return errors
}

/** quality.md (Budgets): each file of the image library's browser index, gzip */
export const PICTURE_INDEX_GZIP = 48 * 1024
const pictureLibraryModule = /packages\/templates\/src\/picture-(?:library|rank)\.ts/

/**
 * The image library (quality.md, Budgets; editors.md, Library pictures): its module
 * stays out of the initial JavaScript and the template catalogue index's chunk.
 */
export function pictureLibraryErrors(report) {
  const errors = []
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const ids = modules.map((id) => id.replaceAll('\\', '/'))
    const found = ids.find((id) => pictureLibraryModule.test(id))
    if (!found) continue
    if (initial.has(chunk)) errors.push(`The picture library entered the initial shell: ${found}`)
    if (ids.some((id) => catalogueIndex.test(id)))
      errors.push(`The picture library entered the template catalogue index's chunk: ${found}`)
  }
  return errors
}

/**
 * The image library's browser index (IMAGES.md §12), `files` as `{ path, gzip }` below
 * the template files' `library/` folder: each within 48 KB gzip (the shards, the extra
 * shards, the sentence files and the names files alike), each keyword shard
 * (`keywords-<n>.json`) within its own 24 KB; an error without `index.json` and, given its
 * content `head`, for each file it lists (every part of a shard, every extra shard, each with
 * its sentence file, every keyword shard it counts) that is missing.
 */
export function pictureIndexErrors(files, head) {
  const errors = []
  if (!files.some(({ path }) => path === 'index.json'))
    errors.push('Missing the picture index (library/index.json)')
  const have = new Set(files.map(({ path }) => path))
  const listed = [...(head?.parts ?? []).flat(), ...(head?.extra ?? [])].flatMap((stem) => [
    `${stem}.json`,
    `${stem}.text.json`,
  ])
  const keywordFiles = Array.from(
    { length: head?.keywordShards ?? 0 },
    (_, n) => `keywords-${n}.json`,
  )
  for (const path of [...listed, ...keywordFiles])
    if (!have.has(path)) errors.push(`Missing library/${path}, which library/index.json lists`)
  for (const { path, gzip } of files) {
    const keywords = /^keywords-\d+\.json$/.test(path)
    const budget = keywords ? KEYWORD_SHARD_GZIP : PICTURE_INDEX_GZIP
    if (gzip > budget)
      errors.push(
        `library/${path} is ${gzip} bytes gzip, over the ${keywords ? 'keyword shard' : 'picture index'} budget of ${budget / 1024} KB.`,
      )
  }
  return errors
}

/**
 * The picker's data files (quality.md, Budgets; stylepick.md 7.1), `files` as
 * `{ path, gzip }` below the template files' `stylepick/` folder: each language's
 * `browse-<lang>.json` within 80 KB gzip, `search-<lang>.json` within 320 KB and
 * `style-names-<lang>.json` within 32 KB; an error when the English browse or names file is
 * missing.
 */
export function pickerDataErrors(files) {
  const errors = []
  const budgets = {
    browse: PICKER_BROWSE_GZIP,
    search: PICKER_SEARCH_GZIP,
    'style-names': PICKER_NAMES_GZIP,
  }
  const picker = files.flatMap(({ path, gzip }) => {
    const kind = /(?:^|\/)picker\/(browse|search|style-names)-[\w-]+\.json$/.exec(path)?.[1]
    return kind ? [{ path, gzip, kind }] : []
  })
  for (const kind of ['browse', 'style-names'])
    if (!picker.some(({ path }) => path.endsWith(`picker/${kind}-en.json`)))
      errors.push(`Missing stylepick's picker data (picker/${kind}-en.json)`)
  for (const { path, gzip, kind } of picker) {
    const budget = budgets[kind]
    if (gzip > budget)
      errors.push(
        `stylepick/${path} is ${gzip} bytes gzip, over the picker ${kind} budget of ${budget / 1024} KB.`,
      )
  }
  return errors
}

/**
 * The preview worker loads the page's engine chunk, so nothing that chunk imports, at any
 * depth, may touch `document` as it loads: errors for each engine chunk that reaches Vite's
 * modulepreload polyfill (in a site-links chunk, da3da37574, it failed every preview in the
 * worker of a production build). Static imports are read from the built files in `dist`.
 */
export function engineWorkerLoadErrors(report, dist) {
  const errors = []
  const engines = Object.entries(report.modules).filter(
    ([chunk, modules]) =>
      !chunk.startsWith('worker:') &&
      modules.some((id) => engineModule.test(id) && !blankModule.test(id)),
  )
  for (const [engine] of engines) {
    const seen = new Set([engine])
    for (const chunk of seen) {
      const path = resolve(dist, chunk)
      if (!existsSync(path)) continue
      for (const [, spec] of readFileSync(path, 'utf8').matchAll(
        /\bimport\s*(?:[\w${},\s*]+from\s*)?["'](\.{1,2}\/[^"']+)["']/g,
      ))
        seen.add(posix.join(posix.dirname(chunk), spec))
      if ((report.modules[chunk] ?? []).some((id) => id.includes('modulepreload-polyfill')))
        errors.push(
          `${engine} (stylepick's engine, loaded by the preview worker) imports ${chunk}, which holds Vite's modulepreload polyfill: it reads document as it loads`,
        )
    }
  }
  return errors
}

/**
 * stylepick's engine (quality.md, Budgets: the engine chunk): errors when a worker bundles
 * its own copy (the preview worker imports the page's chunk, so the second load is a cache
 * hit), when more than one chunk holds it (Start blank, `engine/blank.ts`, may be one chunk of
 * its own beside the entry), or when a chunk is over 42 KB gzip (the entry is code only; the
 * style data is static files); `sizes` for the build's summary.
 */
export function engineChecks(report) {
  const errors = []
  const sizes = []
  const gzip = new Map((report.sizes ?? []).map((entry) => [entry.file, entry]))
  const chunks = Object.entries(report.modules).filter(([, modules]) =>
    modules.some((id) => engineModule.test(id.replaceAll('\\', '/'))),
  )
  for (const [chunk] of chunks) {
    if (chunk.startsWith('worker:')) {
      errors.push(`${chunk} bundles stylepick's engine; the worker must import the page's chunk`)
      continue
    }
    const size = gzip.get(chunk)
    if (!size) continue
    sizes.push(size)
    if (size.gzip > ENGINE_GZIP)
      errors.push(
        `${chunk} (stylepick's engine) is ${(size.gzip / 1024).toFixed(1)} KB gzip, over its budget of ${ENGINE_GZIP / 1024} KB.`,
      )
  }
  // a chunk whose only engine module is Start blank's may stand beside the entry's
  const page = chunks.filter(([chunk]) => !chunk.startsWith('worker:'))
  const onlyBlank = ([, modules]) =>
    modules
      .map((id) => id.replaceAll('\\', '/'))
      .every((id) => !engineModule.test(id) || blankModule.test(id))
  const blank = page.filter(onlyBlank).length
  const entry = page.length - blank
  if (entry > 1 || blank > 1)
    errors.push(
      `stylepick's engine is in ${entry} chunks besides Start blank (${blank}): ${page.map(([c]) => c).join(', ')}`,
    )
  return { errors, sizes }
}
