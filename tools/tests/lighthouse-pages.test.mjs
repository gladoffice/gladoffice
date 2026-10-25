// SPDX-License-Identifier: Apache-2.0
// The release check's Lighthouse table (tools/lighthouse-pages.mjs, quality.md, Release checks).
import assert from 'node:assert/strict'
import test from 'node:test'
import { PAGES, scores, table } from '../lighthouse-pages.mjs'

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

test('Home and the eight editors are measured', () => {
  assert.deepEqual(
    PAGES.map(([page]) => page),
    ['home', 'docs', 'sheets', 'slides', 'pdf', 'design', 'website', 'code', 'music'],
  )
})
