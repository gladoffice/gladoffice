// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import test from 'node:test'
import { actionCost, actionsTable, COMMON_ACTIONS } from '../check-web-build/actions.mjs'
import { manifestGraph } from '../check-web-build/first-open-time.mjs'

const chartModule = 'packages/docs-core/src/editor/protected-render/chart-svg.ts'
const chart = COMMON_ACTIONS.find(({ name }) => name === 'first chart drawn')
const report = {
  modules: {
    'opening.js': ['apps/docs/src/web-svelte/Insert.svelte'],
    'chart.js': [chartModule],
    'extras.js': [`C:\\repo\\${chartModule.replaceAll('/', '\\')}?transform`],
    'worker:chart.js': [chartModule],
  },
  initialJavaScript: [{ file: 'shell.js' }],
  sizes: [
    ['shell-shared.js', 512],
    ['opening-shared.js', 1024],
    ['chart.js', 2048],
    ['chart.css', 512],
    ['helpers.js', 1024],
    ['extras.js', 512],
    ['later.js', 8192],
  ].map(([file, brotli]) => ({ file, raw: brotli * 3, gzip: brotli * 2, brotli })),
}
const preload = {
  opening: { docs: ['opening.js'] },
  likely: { docs: ['likely.js'] },
  onUse: { docs: ['chart.js', 'extras.js'] },
}
const graph = manifestGraph({
  shell: { file: 'shell.js', imports: ['shellShared'] },
  shellShared: { file: 'shell-shared.js' },
  opening: { file: 'opening.js', imports: ['openingShared'] },
  openingShared: { file: 'opening-shared.js' },
  chart: { file: 'chart.js', imports: ['helpers'], css: ['chart.css'], dynamicImports: ['later'] },
  helpers: { file: 'helpers.js', imports: ['shellShared', 'openingShared'] },
  extras: { file: 'extras.js', imports: ['helpers'], css: ['chart.css'] },
  likely: { file: 'likely.js', imports: ['chart', 'extras'] },
  later: { file: 'later.js' },
})

test("a lazy part's cost is its static closure minus the opening", () => {
  assert.deepEqual(actionCost(chart, { report, preload: { ...preload, likely: {} }, graph }), {
    files: 4,
    brotli: 4096,
    filesAfterLikely: 4,
    brotliAfterLikely: 4096,
    found: true,
  })
  const insert = COMMON_ACTIONS.find(({ name }) => name === 'Insert tab')
  assert.deepEqual(actionCost(insert, { report, preload, graph }), {
    files: 0,
    brotli: 0,
    filesAfterLikely: 0,
    brotliAfterLikely: 0,
    found: true,
  })
})

test('the likely list makes an action free once the idle prefetch has run', () => {
  assert.deepEqual(actionCost(chart, { report, preload, graph }), {
    files: 4,
    brotli: 4096,
    filesAfterLikely: 0,
    brotliAfterLikely: 0,
    found: true,
  })
  assert.match(
    actionsTable({ report, preload, graph })[1],
    /^docs +first chart drawn +4 +4\.0 +0 +0\.0$/,
  )
})

test('an action whose module is not in the build is reported, not failed', () => {
  const html = COMMON_ACTIONS.find(({ name }) => name === 'HTML export')
  assert.deepEqual(actionCost(html, { report, preload, graph }), {
    files: 0,
    brotli: 0,
    filesAfterLikely: 0,
    brotliAfterLikely: 0,
    found: false,
  })
  const table = actionsTable({ report, preload, graph })
  assert.equal(table.length, COMMON_ACTIONS.length + 1)
  assert.match(table[0], /Files +KiB Brotli +Files after likely +KiB Brotli after likely/)
  assert.ok(table.some((line) => /^docs +HTML export +not in this build$/.test(line)))
})
