// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  groupStats,
  pageCounts,
  readResults,
  summarize,
  summaryMarkdown,
  worstFiles,
  wordPageCounts,
  worstHtml,
  worstPageCounts,
  writeReport,
} from '../report.mjs'

const result = (path, score, extra = {}) => ({
  path,
  score,
  ssim: 0.9,
  inkF1: 0.8,
  flags: [],
  loPages: 2,
  ourPages: 2,
  errors: [],
  ms: { total: 1000 },
  text: { recall: 0.9, samePage: 0.8, dxMed: 3, dyMed: 5 },
  ...extra,
})

const results = [
  result('docx/a.docx', 0.9, {
    flags: ['tables', 'images'],
    source: 'poi',
    application: 'Word',
    appVersion: '16',
  }),
  result('docx/b.docx', 0.5, { flags: ['tables'], source: 'poi', ourPages: 4 }),
  result('docx/c.docx', 0.7, { flags: ['images'], source: 'lo' }),
  {
    path: 'docx/d.docx',
    flags: ['tables'],
    errors: [{ stage: 'lo', message: 'soffice killed after 150000 ms' }],
    ms: { total: 9 },
  },
  {
    path: 'docx/e.docx',
    flags: [],
    errors: [{ stage: 'ours', message: 'the editor refused the file: "x"' }],
    ms: { total: 9 },
  },
]

test('pageCounts compares ours with LibreOffice over the files that have both', () => {
  const counts = pageCounts(results)
  assert.deepEqual(counts, {
    files: 3,
    exact: 2,
    offByOne: 0,
    oursMore: 1,
    oursFewer: 0,
    exactShare: 0.667,
  })
})

test('wordPageCounts compares both page counts with Word’s over the files that have all three', () => {
  const withWord = [
    result('docx/w1.docx', 0.9, { wordPages: 2, wordSource: 'markers' }),
    result('docx/w2.docx', 0.8, { wordPages: 5, wordSource: 'baseline', loPages: 6, ourPages: 5 }),
    result('docx/w3.docx', 0.7, { wordPages: 3, wordSource: 'markers', loPages: 3, ourPages: 7 }),
    result('docx/w4.docx', 0.6), // no Word count
    { path: 'docx/w5.docx', wordPages: 2, loPages: 2, errors: [], ms: {} }, // ours failed
  ]
  assert.deepEqual(wordPageCounts(withWord), {
    files: 3,
    fromBaseline: 1,
    fromMarkers: 2,
    ours: { exact: 2, offByOne: 0, exactShare: 0.667 },
    lo: { exact: 2, offByOne: 1, exactShare: 0.667 },
  })
  assert.equal(groupStats(withWord).wordFiles, 3)
  assert.equal(groupStats(withWord).oursWordExact, 0.667)
  assert.equal(wordPageCounts(results).files, 0)
  assert.equal(wordPageCounts(results).ours.exactShare, null)
})

test('the summary shows the Word pages, the deletions copies and the fonts LibreOffice used', () => {
  const rs = [
    result('docx/a.docx', 0.9, {
      wordPages: 2,
      wordSource: 'markers',
      loFonts: ['CarlitoGO', 'Caladea-Regular'],
    }),
    result('docx/b.docx', 0.5, { loDeletionsHidden: true, loFonts: ['CarlitoGO'] }),
  ]
  const summary = summarize(rs)
  assert.equal(summary.overall.deletionsHidden, 1)
  assert.deepEqual(summary.overall.loFonts, { CarlitoGO: 2, 'Caladea-Regular': 1 })
  const md = summaryMarkdown(summary, worstFiles(rs, 2))
  assert.ok(
    md.includes(
      "Page counts against Word's own (1 files with all three counts: 0 from the pagination corpus's Word baseline, 1 from the file's page-turn markers",
    ),
  )
  assert.ok(md.includes('CarlitoGO 2, Caladea-Regular 1'))
  assert.ok(md.includes('| Word pages | ours = Word | LO = Word |'))
  assert.ok(md.includes('| 0.5 | docx/b.docx | 2 / 2 /  |'))
  assert.ok(md.includes('| 0.9 | docx/a.docx | 2 / 2 / 2 |'))
  assert.ok(worstHtml([rs[0]], []).includes('/ Word 2 (markers)'))
})

test('groupStats averages the scored files and counts the failed ones', () => {
  const stats = groupStats(results.filter((r) => r.flags.includes('tables')))
  assert.equal(stats.files, 3)
  assert.equal(stats.scored, 2)
  assert.equal(stats.failed, 1)
  assert.equal(stats.scoreMean, 0.7)
  assert.equal(stats.scoreMedian, 0.9)
  assert.equal(stats.dyMedian, 5)
})

test('the summary header shows the font hinting recorded with the results', () => {
  const summary = summarize([
    result('docx/a.docx', 0.9, { fontHinting: 'none' }),
    { ...results[3], fontHinting: 'none' },
    result('docx/b.docx', 0.5, { fontHinting: 'full' }),
    result('docx/c.docx', 0.7),
  ])
  assert.deepEqual(summary.overall.fontHinting, { none: 2, full: 1, unrecorded: 1 })
  assert.match(
    summaryMarkdown(summary, []),
    /^# Docs fidelity summary\n\nChromium font hinting: none \(2\), full \(1\), unrecorded \(1\)\./,
  )
})

test('summarize groups by flag, lowest score first, and classes the errors', () => {
  const summary = summarize(results)
  assert.deepEqual(
    Object.keys(summary.byFlag),
    ['(no flags)', 'tables', 'images'].sort(
      (a, b) => (summary.byFlag[a].scoreMean ?? 2) - (summary.byFlag[b].scoreMean ?? 2),
    ),
  )
  assert.equal(summary.byFlag.tables.files, 3)
  assert.equal(summary.overall.files, 5)
  assert.deepEqual(summary.overall.errorsByStage, { lo: 1, ours: 1 })
  assert.deepEqual(Object.keys(summary.overall.errorClasses).sort(), [
    'lo: soffice killed after N ms',
    'ours: the editor refused the file: …',
  ])
  assert.ok(summary.bySource.lo)
  assert.ok(summary.byApplicationVersion['Word 16'])
})

test('worstFiles and worstPageCounts order the lists', () => {
  assert.deepEqual(
    worstFiles(results, 2).map((r) => r.path),
    ['docx/b.docx', 'docx/c.docx'],
  )
  assert.deepEqual(
    worstPageCounts(results, 5).map((r) => r.path),
    ['docx/b.docx'],
  )
})

test('worstHtml escapes the paths and shows a picture where there is one', () => {
  const html = worstHtml(
    [result('docx/<x>&.docx', 0.1, { image: 'images/a b.jpg', flags: ['<b>'] })],
    [],
  )
  assert.ok(html.includes('docx/&lt;x&gt;&amp;.docx'))
  assert.ok(html.includes('src="images/a b.jpg"'))
  assert.ok(!html.includes('<b>'))
  assert.ok(
    summaryMarkdown(summarize(results), worstFiles(results, 3)).includes('## By feature flag'),
  )
})

test('writeReport reads results.jsonl, a later line for a file replacing an earlier one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-fidelity-report-'))
  try {
    const lines = [
      result('docx/a.docx', 0.2),
      'not json {',
      result('docx/a.docx', 0.8),
      result('docx/b.docx', 0.4),
    ]
    writeFileSync(
      join(dir, 'results.jsonl'),
      lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n',
    )
    assert.equal(readResults(dir).length, 2)
    const summary = writeReport(dir, { worst: 5 })
    assert.equal(summary.overall.files, 2)
    assert.ok(readFileSync(join(dir, 'summary.md'), 'utf8').includes('docx/b.docx'))
    assert.ok(readFileSync(join(dir, 'worst.html'), 'utf8').includes('<h1>'))
    assert.equal(JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8')).overall.scoreMean, 0.6)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
