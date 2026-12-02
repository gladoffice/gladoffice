// SPDX-License-Identifier: Apache-2.0
/**
 * The first template search in All, without a browser (docs/spec/editors/design.md,
 * Templates › search index): a fresh Node process per run reads the template package's
 * catalogue and the template site's generated search files, loads
 * the catalogue (the gallery has drawn its cards before a search is typed; ranked for today
 * as the app ranks it, so a category file's documents come in another order, as in the
 * browser), then answers
 * one query with `searchCatalog` over every category, and prints the CPU time (user plus
 * system, of every thread) and wall time of what the search took, how much of it read and
 * unzipped or parsed search files, how many bytes it read, and the second query's time. CPU time is what a
 * loaded machine and a slow laptop pay for; wall time says little on a loaded machine.
 *
 *   node --import tsx tools/bench-template-search.mjs [--query word] [--runs N] [--lang en]
 *     [--then word] [--text] [--check]
 *
 * `--then` is the query asked after the first (default: the first with an "s" added).
 * `--text` searches the search text, staging every word on the main thread, as a library
 * without `loadSearchIndex` does (and as the search did before the prebuilt files); without
 * it the parent builds the site's files in ../tmp/bench-template-search before the timed runs.
 * `--check` prints the first 20 ids of the first query, to compare two builds' results.
 */
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSearchIndexFiles } from '@gladoffice/templates/search-index'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(name)
  return at < 0 ? fallback : args[at + 1]
}
const query = option('--query', 'birthday')
const then = option('--then', `${query}s`)
const lang = option('--lang', 'en')
const fromText = args.includes('--text')
const runs = Number(option('--runs', 3))
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'packages', 'templates', 'src')
const cache = join(root, '..', 'tmp', 'bench-template-search')

function prepareFiles() {
  mkdirSync(cache, { recursive: true })
  const catalog = readdirSync(join(src, 'catalog'))
  const expected = new Set(
    catalog
      .filter((name) => /^[a-z-]+\.json$/.test(name))
      .flatMap((name) => ['.idx', '.cjk'].map((ext) => basename(name, '.json') + ext)),
  )
  const inputs = ['catalog', 'search'].flatMap((folder) => {
    const dir = join(src, folder)
    return [dir, ...readdirSync(dir).map((name) => join(dir, name))]
  })
  const newest = Math.max(...inputs.map((path) => statSync(path).mtimeMs))
  const cached = readdirSync(cache).filter((name) => /\.(idx|cjk)$/.test(name))
  if (
    cached.length === expected.size &&
    cached.every((name) => expected.has(name) && statSync(join(cache, name)).mtimeMs >= newest)
  )
    return

  const files = buildSearchIndexFiles(src)
  const temp = join(cache, `.${process.pid}.tmp`)
  for (const [name, bytes] of files) {
    writeFileSync(temp, bytes)
    renameSync(temp, join(cache, name))
  }
  for (const name of cached) if (!files.has(name)) rmSync(join(cache, name))
}

const cpuMs = () => {
  const { user, system } = process.cpuUsage()
  return (user + system) / 1000
}

async function child() {
  const { decodeSummary } = await import('@gladoffice/templates/summary-core')
  const { CATEGORY_SYNONYMS } = await import('@gladoffice/templates/category-synonyms')
  const { searchCatalog, catalogCategories, loadCatalog } =
    await import('@gladoffice/artboard/template-search')
  let reading = 0
  let bytes = 0
  const readJson = (path) => {
    const started = cpuMs()
    const text = readFileSync(path, 'utf8')
    bytes += text.length
    const value = JSON.parse(text)
    reading += cpuMs() - started
    return value
  }
  const lexicons = new Map()
  const catalogues = new Map()
  const readBytes = (path) => {
    const started = cpuMs()
    const unzipped = gunzipSync(readFileSync(path))
    bytes += unzipped.length
    reading += cpuMs() - started
    return unzipped
  }
  // ranked for today, as the app's library is: its order is not the index files' order
  const { rankTemplates } = await import('../packages/templates/src/importance.ts')
  const summary = decodeSummary(readJson(join(src, 'index.json')))
  const fileIds = (category) => summary.filter((m) => m.category === category).map((m) => m.id)
  const library = {
    index: rankTemplates(summary, new Date(), 'US'),
    // the browser keeps a category's catalogue once loaded
    loadCategory: (category) => {
      if (!catalogues.has(category))
        catalogues.set(
          category,
          Promise.resolve(readJson(join(src, 'catalog', `${category}.json`))),
        )
      return catalogues.get(category)
    },
    ...(fromText
      ? {}
      : {
          loadSearchIndex: async (category) => ({
            index: readBytes(join(cache, `${category}.idx`)),
            cjk: async () => readBytes(join(cache, `${category}.cjk`)),
            categoryTerms: CATEGORY_SYNONYMS,
            fileIds: fileIds(category),
          }),
        }),
    loadSearchResources: async (category) => ({
      ...readJson(join(src, 'search', `${category}.json`)),
      categoryTerms: CATEGORY_SYNONYMS,
    }),
    lexiconShards: readJson(join(src, 'lexicon-shards.json')),
    loadLexicon: async (language, n) => {
      const key = `${language}.${n}`
      if (!lexicons.has(key))
        lexicons.set(key, readJson(join(src, 'search', `lexicon.${key}.json`)))
      return lexicons.get(key)
    },
  }
  const categories = catalogCategories(library)
  // the gallery has drawn its cards before a search is typed: the catalogue is in
  await loadCatalog(library, categories)
  reading = 0
  bytes = 0
  const cpu0 = cpuMs()
  const wall0 = performance.now()
  const ids = await searchCatalog(library, query, lang, categories)
  const first = { cpu: cpuMs() - cpu0, wall: performance.now() - wall0, reading }
  const cpu1 = cpuMs()
  const wall1 = performance.now()
  const next = await searchCatalog(library, then, lang, categories)
  const second = { cpu: cpuMs() - cpu1, wall: performance.now() - wall1 }
  console.log(
    JSON.stringify({
      templates: library.index.length,
      categories: categories.length,
      hits: ids.length,
      thenHits: next.length,
      readMegabytes: bytes / 1e6,
      cpu: first.cpu,
      wall: first.wall,
      reading: first.reading,
      thenCpu: second.cpu,
      thenWall: second.wall,
      rssMegabytes: process.memoryUsage().rss / 1e6,
      top: ids.slice(0, 20),
    }),
  )
}

if (args.includes('--child')) await child()
else {
  if (!fromText) prepareFiles()
  const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
  const results = []
  for (let run = 0; run < runs; run++) {
    const out = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        fileURLToPath(import.meta.url),
        '--child',
        '--query',
        query,
        '--then',
        then,
        '--lang',
        lang,
        ...(fromText ? ['--text'] : []),
      ],
      { encoding: 'utf8', maxBuffer: 1 << 26 },
    )
    if (out.status !== 0) {
      console.error(out.stderr)
      process.exit(1)
    }
    results.push(JSON.parse(out.stdout.trim().split('\n').pop() ?? ''))
    const r = results.at(-1)
    console.log(
      `run ${run + 1}: "${query}" in All (${r.templates} templates), CPU ${Math.round(r.cpu)} ms of which reading files ${Math.round(r.reading)} ms, wall ${Math.round(r.wall)} ms, ${r.hits} hits, read ${r.readMegabytes.toFixed(1)} MB; then "${then}" CPU ${Math.round(r.thenCpu)} ms, wall ${Math.round(r.thenWall)} ms; RSS ${Math.round(r.rssMegabytes)} MB`,
    )
  }
  console.log(
    `median: CPU ${Math.round(median(results.map((r) => r.cpu)))} ms, wall ${Math.round(median(results.map((r) => r.wall)))} ms; then CPU ${Math.round(median(results.map((r) => r.thenCpu)))} ms`,
  )
  if (args.includes('--check')) console.log(`top: ${results[0].top.join(' ')}`)
}
