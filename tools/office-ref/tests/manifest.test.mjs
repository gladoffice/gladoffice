// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readWordReference } from '../../docs-fidelity/word-ref.mjs'
import { buildManifest, COLUMNS, manifestTsv } from '../manifest.mjs'

const SHA = (c) => c.repeat(64)
const corpus = [
  { path: 'docx/aaaaaaaaaaaa-one.docx', sha256: SHA('a'), kind: 'docx' },
  { path: 'other/docx/no-app/bbbbbbbbbbbb-two.docx', sha256: SHA('b'), kind: 'docx' },
  { path: 'xlsx/cccccccccccc-sheet.xlsx', sha256: SHA('c'), kind: 'xlsx' },
  { path: 'xlsx/dddddddddddd-big.xls.xlsx', sha256: SHA('d'), kind: 'xlsx' },
  { path: 'xlsx/eeeeeeeeeeee-huge.xlsx', sha256: SHA('e'), kind: 'xlsx' },
  { path: 'docx/ffffffffffff-not-run.docx', sha256: SHA('f'), kind: 'docx' },
]
const GOOD = '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n'
const result = (kind, file, ok, pages, note = '') => ({ kind, file, ok, pages, note, ms: 1 })

/** a set as export-pdf-parallel.ps1 leaves it (results.json with a BOM), plus one PDF by hand */
function makeSet(dir, { extra = [], files = {} } = {}) {
  for (const folder of ['docs', 'sheets', 'manual-timeouts']) mkdirSync(join(dir, folder))
  const results = [
    result('word', 'aaaaaaaaaaaa-one.docx', true, 3),
    result('word', 'bbbbbbbbbbbb-two.docx', false, null, 'The file appears to be corrupted.'),
    result('excel', 'cccccccccccc-sheet.xlsx', true, 0),
    result('excel', 'dddddddddddd-big.xls.xlsx', false, null, 'gave up after 180 s'),
    // a dialog that came and went before the time ran out is noted before the timeout
    result(
      'excel',
      'eeeeeeeeeeee-huge.xlsx',
      false,
      null,
      'Office dialog: [#32770] Please wait; gave up after 180 s',
    ),
    ...extra,
  ]
  writeFileSync(
    join(dir, 'results.json'),
    String.fromCharCode(0xfeff) + JSON.stringify({ office: '16.0', results }),
  )
  const pdfs = {
    'docs/aaaaaaaaaaaa-one.pdf': GOOD,
    'sheets/cccccccccccc-sheet.pdf': GOOD,
    'manual-timeouts/dddddddddddd-big.xls.pdf': GOOD,
    ...files,
  }
  for (const [name, text] of Object.entries(pdfs)) writeFileSync(join(dir, name), text)
}

test('the manifest maps every result to its corpus path, status and PDF', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'office-ref-'))
  try {
    makeSet(dir)
    const counted = []
    const { rows, problems, notRun } = await buildManifest(dir, corpus, {
      countPages: async (pdf) => (counted.push(pdf), 7),
    })
    assert.deepEqual(problems, [])
    assert.equal(notRun, 1)
    assert.deepEqual(
      rows.map((r) => [r.path, r.status, r.pages, r.pdf, r.pdfPages]),
      [
        ['docx/aaaaaaaaaaaa-one.docx', 'ok', 3, 'docs/aaaaaaaaaaaa-one.pdf', 7],
        ['other/docx/no-app/bbbbbbbbbbbb-two.docx', 'failed', '', '', ''],
        ['xlsx/cccccccccccc-sheet.xlsx', 'ok', 0, 'sheets/cccccccccccc-sheet.pdf', 7],
        // a timeout with a PDF made by hand keeps it apart (the extension of `.xls.xlsx` goes once)
        [
          'xlsx/dddddddddddd-big.xls.xlsx',
          'manual',
          '',
          'manual-timeouts/dddddddddddd-big.xls.pdf',
          7,
        ],
        ['xlsx/eeeeeeeeeeee-huge.xlsx', 'timeout', '', '', ''],
      ],
    )
    assert.equal(counted.length, 3)
    assert.equal(rows[0].sha256, SHA('a'))
    assert.equal(rows[0].kind, 'docx')
    assert.match(rows[3].note, /^gave up after 180 s; exported by hand/)

    const text = manifestTsv(rows)
    assert.equal(text.split('\n')[0], COLUMNS.join('\t'))
    assert.equal(text.split('\n').length, rows.length + 2)
    // the harness reads it: only ok counts, for a docx and for an xlsx
    writeFileSync(join(dir, 'manifest.tsv'), text)
    const reference = readWordReference(dir)
    assert.equal(reference.size, 2)
    assert.deepEqual(reference.pdfFor('docx/aaaaaaaaaaaa-one.docx'), {
      pdf: join(dir, 'docs/aaaaaaaaaaaa-one.pdf'),
      pages: 3,
      print: false,
    })
    assert.equal(
      reference.pdfFor('xlsx/cccccccccccc-sheet.xlsx')?.pdf,
      join(dir, 'sheets/cccccccccccc-sheet.pdf'),
    )
    assert.equal(reference.pdfFor('xlsx/dddddddddddd-big.xls.xlsx'), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the manifest refuses what does not add up', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'office-ref-bad-'))
  try {
    makeSet(dir, {
      extra: [
        result('word', 'zzzzzzzzzzzz-unknown.docx', true, 1),
        result('word', 'aaaaaaaaaaaa-one.docx', true, 3),
      ],
      files: {
        // cut off, not a PDF, a stray PDF and an Office temp file
        'docs/aaaaaaaaaaaa-one.pdf': '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n',
        'sheets/cccccccccccc-sheet.pdf': 'PK not a pdf at all, not a pdf\n',
        'docs/stray.pdf': GOOD,
        'docs/mso1234.tmp': 'x',
      },
    })
    const { problems } = await buildManifest(dir, corpus, { countPages: null })
    assert.deepEqual(problems.sort(), [
      'aaaaaaaaaaaa-one.docx: two results',
      'docs/aaaaaaaaaaaa-one.pdf: cut off (no %%EOF)',
      'docs/mso1234.tmp: no ok result',
      'docs/stray.pdf: no ok result',
      'sheets/cccccccccccc-sheet.pdf: not a PDF',
      'zzzzzzzzzzzz-unknown.docx: not in the corpus manifest',
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an unreadable PDF is a problem, and a value with a tab or a line break stays on one line', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'office-ref-note-'))
  try {
    makeSet(dir)
    const broken = await buildManifest(dir, corpus, {
      countPages: async () => {
        throw new Error('pdfinfo: Syntax Error')
      },
    })
    assert.equal(broken.problems.length, 3)
    assert.match(broken.problems[0], /^docs\/aaaaaaaaaaaa-one\.pdf: pdfinfo: Syntax Error$/)
    // a PDF of a workbook with nothing to print has no page: pdfinfo calls it invalid, it is 0
    const empty = await buildManifest(dir, corpus, {
      countPages: async () => {
        throw new Error('pdfinfo: Syntax Error: Invalid page count 0')
      },
    })
    assert.deepEqual(empty.problems, [])
    assert.deepEqual(
      empty.rows.map((row) => row.pdfPages),
      [0, '', 0, 0, ''],
    )
    const line = manifestTsv([{ ...broken.rows[1], note: 'a\tb\r\nc' }]).split('\n')[1]
    assert.equal(line.split('\t').length, COLUMNS.length)
    assert.match(line, /\ta b c\t/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
