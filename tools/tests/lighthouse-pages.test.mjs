// SPDX-License-Identifier: Apache-2.0
// The release check's Lighthouse table (tools/lighthouse-pages.mjs, quality.md, Release checks).
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PAGES,
  below,
  median,
  medianScores,
  parsePages,
  scores,
  table,
} from '../lighthouse-pages.mjs'

const report = {
  categories: {
    performance: { score: 0.94, auditRefs: [{ id: 'total-blocking-time', weight: 30 }] },
    accessibility: { score: 1, auditRefs: [{ id: 'color-contrast', weight: 7 }] },
    'best-practices': { score: 0.96, auditRefs: [] },
    seo: { score: 1, auditRefs: [] },
  },
  audits: {
    'total-blocking-time': { score: 0.5, displayValue: '600 ms' },
    'color-contrast': { score: 0 },
  },
}

test('scores lists the audits that hold a category under 95', () => {
  const { scores: s, failing } = scores(report)
  assert.deepEqual(s, { performance: 94, accessibility: 100, 'best-practices': 96, seo: 100 })
  // only performance is under 95: an accessibility audit in a passing category is left out
  assert.deepEqual(failing, ['performance: total-blocking-time (600 ms)'])
})

test('the table marks every score under 95', () => {
  const rows = [{ page: 'home', preset: 'mobile', scores: scores(report).scores }]
  assert.match(table(rows), /\| home \| mobile \| \*\*94\*\* \| 100 \| 96 \| 100 \|/)
})

test('Home and every editor the default build ships are measured, each on its first open', () => {
  // every Home create card but those behind a switch that is off by default (3D)
  assert.deepEqual(PAGES, [
    ['home', '/'],
    ['docs', '/#/new/doc'],
    ['sheets', '/#/new/sheet'],
    ['slides', '/#/new/slides'],
    ['design', '/#/new/design'],
    ['web', '/#/new/site'],
    ['movie', '/#/new/video'],
    ['pdf', '/#/new/pdf'],
    ['image', '/#/new/image'],
    ['svg', '/#/new/svg'],
    ['code', '/#/new/text'],
    ['music', '/#/new/music'],
    ['audio', '/#/new/audio'],
  ])
})

test('each score is the median of the runs, and a median under 95 fails the check', () => {
  assert.equal(median([94, 60, 99]), 94)
  assert.equal(median([90, 100]), 95)
  assert.equal(median([null, 97, 98, 99]), 98)
  assert.equal(median([null]), null)
  const runs = [
    { performance: 96, accessibility: 100, 'best-practices': 100, seo: 100 },
    { performance: 80, accessibility: 100, 'best-practices': 100, seo: 100 },
    { performance: 97, accessibility: 100, 'best-practices': 96, seo: 100 },
  ]
  assert.deepEqual(medianScores(runs), {
    performance: 96,
    accessibility: 100,
    'best-practices': 100,
    seo: 100,
  })
  const rows = [
    { page: 'home', preset: 'mobile', scores: medianScores(runs) },
    { page: 'docs', preset: 'mobile', scores: { ...medianScores(runs), seo: 94 } },
    { page: 'pdf', preset: 'desktop', scores: { ...medianScores(runs), performance: null } },
  ]
  assert.deepEqual(below(rows), ['docs mobile seo 94', 'pdf desktop performance ?'])
})

test('--pages measures other pages, such as the style and Knowledge sites', () => {
  assert.deepEqual(parsePages('styles=/styles/,bauhaus=/styles/bauhaus'), [
    ['styles', '/styles/'],
    ['bauhaus', '/styles/bauhaus'],
  ])
  assert.throws(() => parsePages('styles'), /name=\/path/)
})
