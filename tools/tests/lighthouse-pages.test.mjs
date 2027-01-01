// SPDX-License-Identifier: Apache-2.0
// The release check's Lighthouse table (tools/lighthouse-pages.mjs, quality.md, Release checks).
import assert from 'node:assert/strict'
import test from 'node:test'
import { createContext, runInContext } from 'node:vm'
import { MEASURED_DAY } from '../../packages/templates/scripts/shelf-core.mjs'
import {
  LCP_TARGET,
  PAGES,
  REPORT_ONLY_IN_ALPHA,
  below,
  gated,
  lcpTable,
  median,
  medianMetrics,
  medianScores,
  metrics,
  overTarget,
  parsePages,
  scores,
  startOn,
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

test('a measured page always lives on the same day, and its clock runs', () => {
  const day = Date.parse(MEASURED_DAY)
  const page = createContext({})
  runInContext(`(${startOn})(${day})`, page)
  const now = runInContext('[new Date().getTime(), Date.now()]', page)
  for (const time of now) assert.ok(time >= day && time < day + 60_000)
  assert.equal(runInContext('new Date(5).getTime()', page), 5)
})

test('scores lists the audits that hold a category under 95', () => {
  const { scores: s, failing } = scores(report)
  assert.deepEqual(s, { performance: 94, accessibility: 100, 'best-practices': 96, seo: 100 })
  // only performance is under 95: an accessibility audit in a passing category is left out
  assert.deepEqual(failing, ['performance: total-blocking-time (600 ms)'])
})

test('a page that did not load says so beside its missing scores', () => {
  const message = 'The page could not be loaded. (Status code: 404)'
  const { failing } = scores({ runtimeError: { code: 'ERRORED_DOCUMENT_REQUEST', message } })
  assert.deepEqual(failing, [`the page did not load: ${message}`])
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
    ['subtitles', '/#/new/subtitles'],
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

test('--pages measures other pages, such as the style and Help sites', () => {
  assert.deepEqual(parsePages('styles=/styles/,bauhaus=/styles/bauhaus'), [
    ['styles', '/styles/'],
    ['bauhaus', '/styles/bauhaus'],
  ])
  assert.throws(() => parsePages('styles'), /name=\/path/)
})

test('during Alpha --perf-report-only prints performance but only the other three fail', () => {
  // owner, 2026-11-22: Alpha gates accessibility, best practices and SEO; Beta restores performance
  assert.deepEqual(REPORT_ONLY_IN_ALPHA, ['performance'])
  assert.deepEqual(gated(true), ['accessibility', 'best-practices', 'seo'])
  assert.deepEqual(gated(false), ['performance', 'accessibility', 'best-practices', 'seo'])
  const slow = { performance: 70, accessibility: 100, 'best-practices': 100, seo: 100 }
  const rows = [
    { page: 'docs', preset: 'mobile', scores: slow },
    { page: 'home', preset: 'mobile', scores: { ...slow, seo: 94 } },
  ]
  assert.deepEqual(below(rows, gated(true)), ['home mobile seo 94'])
  assert.deepEqual(below(rows), [
    'docs mobile performance 70',
    'home mobile performance 70',
    'home mobile seo 94',
  ])
  // the report-only score still shows in the table, marked as under 95
  assert.match(table(rows, gated(true)), /\| docs \| mobile \| \*\*70\*\* \| 100 \| 100 \| 100 \|/)
  assert.match(table(rows, gated(true)), /Performance is report-only/)
  assert.doesNotMatch(table(rows), /report-only/)
})

// the Lighthouse LCP check (owner, 2026-11-26; docs/RELEASE.md, Release checks still done by hand)
const audits = (lcp, tbt, cls) => ({
  audits: {
    'largest-contentful-paint': { numericValue: lcp },
    'total-blocking-time': { numericValue: tbt },
    'cumulative-layout-shift': { numericValue: cls },
  },
})

test('a report gives its LCP in seconds, TBT in milliseconds and CLS, and the median keeps them exact', () => {
  assert.deepEqual(metrics(audits(2345, 412.4, 0.0071)), { lcp: 2.345, tbt: 412.4, cls: 0.0071 })
  assert.deepEqual(metrics({ audits: {} }), { lcp: null, tbt: null, cls: null })
  assert.equal(
    median([2.4, 2.6], (x) => x),
    2.5,
  )
  assert.deepEqual(
    medianMetrics([
      { lcp: 2.1, tbt: 400, cls: 0.1 },
      { lcp: 2.9, tbt: 300, cls: 0.2 },
      { lcp: 2.5, tbt: 350, cls: 0.3 },
      { lcp: null, tbt: null, cls: null },
    ]),
    { lcp: 2.5, tbt: 350, cls: 0.2 },
  )
})

test('the LCP table gives each page both presets and marks a mobile LCP over the target', () => {
  assert.equal(LCP_TARGET, 3)
  const row = (page, preset, lcp, tbt, cls, performance) => ({
    page,
    preset,
    scores: { performance },
    metrics: { lcp, tbt, cls },
  })
  const rows = [
    row('home', 'mobile', 2.42, 613.4, 0.0008, 69),
    row('home', 'desktop', 0.781, 0, 0, 92),
    row('music', 'mobile', 3.074, 4031.2, 0.0071, 53),
    row('music', 'desktop', 1.09, 5, 0.01, 69),
    row('pdf', 'mobile', 3, 100, 0, 90),
  ]
  assert.equal(
    lcpTable(rows),
    [
      '| Page | Mobile LCP (s) | Mobile TBT (ms) | CLS (mobile) | Mobile score | Desktop LCP (s) | Desktop score |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| home | 2.42 | 613 | 0.001 | 69 | 0.78 | 92 |',
      '| music | **3.07** | 4031 | 0.007 | 53 | 1.09 | 69 |',
      '| pdf | 3.00 | 100 | 0.000 | 90 | - | - |',
    ].join('\n'),
  )
})

test('a mobile median LCP over the target fails the check, a desktop one never does', () => {
  const rows = [
    { page: 'home', preset: 'mobile', metrics: { lcp: 3, tbt: 0, cls: 0 } },
    { page: 'docs', preset: 'mobile', metrics: { lcp: 3.01, tbt: 0, cls: 0 } },
    { page: 'sheets', preset: 'mobile', metrics: { lcp: null, tbt: 0, cls: 0 } },
    { page: 'docs', preset: 'desktop', metrics: { lcp: 4, tbt: 0, cls: 0 } },
  ]
  assert.deepEqual(overTarget(rows, LCP_TARGET), ['docs 3.01', 'sheets ?'])
  assert.deepEqual(overTarget(rows.slice(0, 1), LCP_TARGET), [])
})
