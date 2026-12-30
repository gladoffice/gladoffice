// SPDX-License-Identifier: Apache-2.0
// The Lighthouse gate (tools/check-web-performance.mjs) against quality.md, Budgets.
import assert from 'node:assert/strict'
import test from 'node:test'
import { checkLighthouse } from '../check-web-performance.mjs'

const build = { editors: { docs: ['assets/docs-abc.js'], sheets: ['assets/sheets-def.js'] } }

/** A report whose first contentful paint is 500 ms after the first request. */
const lighthouse = (urls, scores = {}) => ({
  categories: {
    performance: { score: scores.performance ?? 0.99 },
    accessibility: { score: scores.accessibility ?? 1 },
  },
  audits: {
    metrics: { details: { items: [{ observedFirstContentfulPaintTs: 1_000_500_000 }] } },
    'network-requests': {
      details: {
        debugData: { networkStartTimeTs: 1_000_000_000 },
        items: urls.map(([url, ms]) => ({ url, networkRequestTime: ms })),
      },
    },
  },
})

const shell = [
  ['https://gladoffice.test/', 0],
  ['https://gladoffice.test/assets/index-123.js', 50],
]

test('the shell alone before first paint passes', () => {
  assert.deepEqual(checkLighthouse(lighthouse(shell), build), [])
})

test('an editor chunk, font or WASM request before first contentful paint fails', () => {
  for (const [url, kind] of [
    ['https://gladoffice.test/assets/docs-abc.js', 'Editor chunk'],
    ['https://gladoffice.test/fonts/inter-latin.woff2', 'Font'],
    ['https://gladoffice.test/assets/engine.wasm', 'WASM'],
  ]) {
    const errors = checkLighthouse(lighthouse([...shell, [url, 100]]), build)
    assert.deepEqual(errors, [`${kind} requested before first contentful paint: ${url}`])
    // after the paint it is fine
    assert.deepEqual(checkLighthouse(lighthouse([...shell, [url, 900]]), build), [])
  }
})

test('what the page itself names and the shared interface code may load before first paint', () => {
  const shared = {
    editors: { docs: ['assets/docs-abc.js', 'assets/FileMenu-1.js', 'assets/brand-2.js'] },
    modules: {
      'assets/docs-abc.js': ['packages/ui/src/menu.ts', 'apps/docs/src/index.ts'],
      'assets/FileMenu-1.js': ['packages/ui/src/FileMenu.svelte'],
      'assets/brand-2.js': ['apps/web/src/brand.ts'],
    },
  }
  const html =
    '<link rel="modulepreload" href="/assets/brand-2.js"><link rel="preload" href="/assets/Inter-latin-3.woff2">'
  const early = ['docs-abc.js', 'FileMenu-1.js', 'brand-2.js', 'Inter-latin-3.woff2'].map(
    (file) => [`https://gladoffice.test/assets/${file}`, 100],
  )
  assert.deepEqual(checkLighthouse(lighthouse([...shell, ...early]), shared, html), [
    'Editor chunk requested before first contentful paint: https://gladoffice.test/assets/docs-abc.js',
  ])
})

test('accessibility below 100 fails, as does performance below 95', () => {
  assert.match(
    checkLighthouse(lighthouse(shell, { accessibility: 0.98 }), build).join(),
    /Accessibility/,
  )
  assert.match(
    checkLighthouse(lighthouse(shell, { performance: 0.9 }), build).join(),
    /performance/,
  )
})
