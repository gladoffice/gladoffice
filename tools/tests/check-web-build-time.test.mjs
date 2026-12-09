// SPDX-License-Identifier: Apache-2.0
// The modelled first-open time of tools/check-web-build.mjs (quality.md, Budgets, First-open
// time): the network levels of an opening, the model and the time budgets.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  FIRST_OPEN_MS,
  REFERENCE_PROFILE,
  firstOpenModels,
  firstOpenTimeErrors,
  manifestGraph,
  modelFirstOpen,
  openingLevels,
} from '../check-web-build.mjs'

// editor.js imports a.js and b.js; it imports lazy.js with import(), which imports dep.js
// and imports later.js with import(); onuse.js is a part loaded on use (not in the opening)
const viteManifest = {
  'src/editor.ts': {
    file: 'assets/editor.js',
    imports: ['_a.js', '_b.js'],
    css: ['assets/editor.css'],
    dynamicImports: ['src/lazy.ts', 'src/onuse.ts'],
  },
  '_a.js': { file: 'assets/a.js' },
  '_b.js': { file: 'assets/b.js', imports: ['_a.js'] },
  'src/lazy.ts': {
    file: 'assets/lazy.js',
    imports: ['_dep.js'],
    dynamicImports: ['src/later.ts'],
  },
  '_dep.js': { file: 'assets/dep.js' },
  'src/later.ts': { file: 'assets/later.js' },
  'src/onuse.ts': { file: 'assets/onuse.js' },
}
const graph = manifestGraph(viteManifest)
const opening = [
  'assets/editor.js',
  'assets/a.js',
  'assets/b.js',
  'assets/editor.css',
  'assets/lazy.js',
  'assets/dep.js',
  'assets/later.js',
]

test('the manifest graph names output files, stylesheets among the static imports', () => {
  assert.deepEqual(graph.get('assets/editor.js'), {
    imports: ['assets/a.js', 'assets/b.js', 'assets/editor.css'],
    dynamicImports: ['assets/lazy.js', 'assets/onuse.js'],
  })
  assert.deepEqual(graph.get('assets/a.js'), { imports: [], dynamicImports: [] })
})

test('the files of the shell download share one level after the preload list', () => {
  // the shell fetches the whole opening at once (prefetch.ts, downloadEditor): level 2,
  // after editor-preload.json (level 1), whatever imports what
  const { depth, levels } = openingLevels(opening, graph)
  assert.equal(depth, 2)
  assert.deepEqual(
    [...levels.values()],
    opening.map(() => 2),
  )
  // a part loaded on use is not on the first-open path
  assert.equal(levels.has('assets/onuse.js'), false)
})

test('parallel chunks share a level: static imports load together with their importer', () => {
  // only the editor chunk in the download: its static imports are found when it is
  // imported, and fetched together, one level later (Vite's preload list)
  const { depth, levels } = openingLevels(opening, graph, ['assets/editor.js'])
  assert.equal(levels.get('assets/editor.js'), 2)
  assert.equal(levels.get('assets/a.js'), 3)
  assert.equal(levels.get('assets/b.js'), 3)
  assert.equal(levels.get('assets/editor.css'), 3)
  // the editor runs once its imports are in; its import() of lazy.js fetches lazy.js with
  // dep.js in one more round, and later.js waits for lazy.js to run
  assert.equal(levels.get('assets/lazy.js'), 4)
  assert.equal(levels.get('assets/dep.js'), 4)
  assert.equal(levels.get('assets/later.js'), 5)
  assert.equal(depth, 5)
})

test('a late dynamic import adds one level', () => {
  const all = opening.filter((file) => file !== 'assets/later.js')
  assert.equal(openingLevels(all, graph).depth, 2)
  // later.js left out of the download but awaited at the opening: one more round trip
  assert.equal(openingLevels(opening, graph, all).depth, 3)
  // a static import the download misses is one more round trip too
  const noDep = opening.filter((file) => file !== 'assets/dep.js')
  assert.equal(openingLevels(opening, graph, noDep).levels.get('assets/dep.js'), 3)
})

test('the model: round trips, the bytes on the wire and the JavaScript to parse', () => {
  const sizes = {
    'editor-opening/docs.json': { brotli: 4_800, raw: 40_000 },
    'assets/editor.js': { brotli: 100_000, raw: 400_000 },
    'assets/a.js': { brotli: 100_000, raw: 400_000 },
    'assets/editor.css': { brotli: 0, raw: 50_000 },
  }
  const sizeOf = (file) => sizes[file]
  const list = 'editor-opening/docs.json'
  const files = ['assets/editor.js', 'assets/a.js', 'assets/editor.css']
  // a.js imports b.js, which the first three files leave out
  const chain = manifestGraph({
    x: { file: 'assets/a.js', imports: ['y'] },
    y: { file: 'assets/b.js' },
  })
  const model = modelFirstOpen(list, files, manifestGraph({}), sizeOf)
  assert.equal(model.depth, 2)
  assert.equal(model.requests, 3)
  // the opening list's bytes are on the path too; CSS is not parsed as JavaScript
  assert.equal(model.transfer, 204_800)
  assert.equal(model.js, 800_000)
  const { rttMs, bytesPerSecond, parseMsPerByte } = REFERENCE_PROFILE
  assert.equal(rttMs, 150)
  assert.equal(bytesPerSecond, 204_800)
  assert.equal(parseMsPerByte, 1 / 10_000)
  // 2 × 150 ms + 204,800 B at 204,800 B/s + 800,000 B × 0.1 ms/KB
  assert.equal(model.ms, 300 + 1000 + 80)
  // a parallel extra chunk costs its bytes only; one more level costs a round trip
  sizes['assets/b.js'] = { brotli: 1_024, raw: 4_000 }
  const wider = modelFirstOpen(list, [...files, 'assets/b.js'], chain, sizeOf)
  assert.equal(wider.depth, 2)
  assert.equal(wider.requests, 4)
  // (whole milliseconds: 1,380 + 5 + 0.4)
  assert.equal(wider.ms, 1385)
  const deeper = modelFirstOpen(list, [...files, 'assets/b.js'], chain, sizeOf, files)
  assert.equal(deeper.depth, 3)
  assert.equal(deeper.ms, wider.ms + 150)
})

test('the time model takes the hash-normalised Brotli sizes of the build report', () => {
  const report = {
    sizes: [
      // an opening reads its own kind's list, not the whole preload list
      { file: 'editor-preload.json', raw: 110_000, gzip: 20_000, brotli: 11_000 },
      { file: 'editor-opening/docs.json', raw: 40_000, gzip: 6_000, brotli: 4_800 },
      { file: 'assets/editor.js', raw: 400_000, gzip: 120_000, brotli: 100_000 },
    ],
  }
  const models = firstOpenModels({ opening: { docs: ['assets/editor.js'] } }, graph, report)
  assert.equal(models.docs.transfer, 104_800)
  assert.equal(models.docs.js, 400_000)
})

test('each editor first open stays within its time budget', () => {
  const models = Object.fromEntries(
    Object.entries(FIRST_OPEN_MS)
      .filter(([, budget]) => budget !== undefined)
      .map(([kind, budget]) => [kind, { ms: budget, depth: 2, requests: 500 }]),
  )
  // the request count never fails a build
  assert.deepEqual(firstOpenTimeErrors(models), [])
  models.docs = { ...models.docs, ms: FIRST_OPEN_MS.docs + 1 }
  assert.match(
    firstOpenTimeErrors(models).join(),
    new RegExp(
      `docs first open is modelled at ${FIRST_OPEN_MS.docs + 1} ms, over ${FIRST_OPEN_MS.docs} ms`,
    ),
  )
  // a kind that opens without a budget asks for one (the 3D editor, off in every Alpha build)
  assert.match(
    firstOpenTimeErrors({ newkind: { ms: 1 } }, { newkind: undefined }).join(),
    /no first-open time budget/,
  )
  // every editor of an Alpha build has one
  for (const kind of [
    'docs',
    'sheets',
    'slides',
    'design',
    'pdf',
    'code',
    'music',
    'image',
    'svg',
    'hex',
  ])
    assert.ok(FIRST_OPEN_MS[kind] > 0, kind)
})
