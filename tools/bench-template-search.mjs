// SPDX-License-Identifier: Apache-2.0
/**
 * The first template search in All, without a browser (docs/spec/editors/design.md,
 * Templates › search index): a fresh Node process per run reads the template package's
 * own files the way the CLI does (`packages/cli/src/formats/design-templates.ts`), then
 * answers one query with `searchCatalog` over every category, and prints the CPU time (user
 * plus system, of every thread) and wall time of what the search took, how much of it read
 * and parsed files, how many bytes it read, and the second query's time. CPU time is what a
 * loaded machine and a slow laptop pay for; wall time says little on a loaded machine.
 *
 *   node --import tsx tools/bench-template-search.mjs [--query word] [--runs N] [--lang en]
 *     [--then word] [--check] [--json]
 *
 * `--then` is the query asked after the first (default: the first with an "s" added).
 * `--check` prints the first 20 ids of the first query too, to compare two builds' results.
 * Without a Worker (Node) the index is staged on the main thread, in slices: the CPU time is
 * the whole of the work the browser spreads over its workers.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(name)
  return at < 0 ? fallback : args[at + 1]
}
const query = option('--query', 'birthday')
const then = option('--then', `${query}s`)
const lang = option('--lang', 'en')
const runs = Number(option('--runs', 3))
const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'templates', 'src')

const cpuMs = () => {
  const { user, system } = process.cpuUsage()
  return (user + system) / 1000
}

async function child() {
  const { decodeSummary } = await import('@gladoffice/templates/summary-core')
  const { CATEGORY_SYNONYMS } = await import('@gladoffice/templates/category-synonyms')
  const { searchCatalog, catalogCategories } = await import('@gladoffice/artboard/template-search')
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
  const library = {
    index: decodeSummary(readJson(join(src, 'index.json'))),
    loadCategory: async (category) => readJson(join(src, 'catalog', `${category}.json`)),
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
  reading = 0
  bytes = 0
  const categories = catalogCategories(library)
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
      ],
      { encoding: 'utf8', maxBuffer: 1 << 26 },
    )
    if (out.status !== 0) {
      console.error(out.stderr)
      process.exit(1)
    }
    results.push(JSON.parse(out.stdout.trim().split('\n').pop()))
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
