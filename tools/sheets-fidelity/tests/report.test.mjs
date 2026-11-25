// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  formatGaps,
  functionGaps,
  groupStats,
  summarize,
  summaryMarkdown,
  writeReport,
} from '../report.mjs'

const file = (path, flags, formulas, text, extra = {}) => ({
  path,
  flags,
  load: { ok: true },
  errors: [],
  ms: { total: 1000 },
  formulas,
  text,
  ...extra,
})

const formulas = (functions, extra = {}) => ({
  total: 10,
  compared: 10,
  ok: 8,
  mismatch: 2,
  root: 2,
  inherited: 0,
  byKind: { ok: 8, name: 1, number: 1 },
  rootByKind: { name: 1, number: 1 },
  functions,
  unsupported: [],
  examples: [],
  ...extra,
})

const text = (formats, extra = {}) => ({
  cells: 10,
  exact: 7,
  space: 1,
  punct: 1,
  different: 1,
  missingLo: 0,
  missingOurs: 0,
  sheetsMissing: 0,
  formats,
  ...extra,
})

const results = [
  file(
    'xlsx/a.xlsx',
    ['formulas', 'cjk'],
    formulas(
      { FILTER: [3, 3, 3], SUM: [5, 0, 0], ROUND: [2, 1, 1] },
      {
        unsupported: ['FILTER'],
        examples: [{ formula: 'ROUND(A1,2)', expected: '1.23', ours: '1.2', kind: 'number' }],
      },
    ),
    text([
      {
        code: 'yyyy-mm-dd',
        kind: 'date',
        cells: 4,
        exact: 1,
        space: 0,
        punct: 0,
        different: 3,
        missingLo: 0,
        example: { raw: 45000, ours: '2023-03-15', lo: '15/03/2023' },
      },
    ]),
  ),
  file(
    'xlsx/b.xlsx',
    ['formulas'],
    formulas(
      { FILTER: [1, 1, 1], SUM: [9, 0, 0] },
      { unsupported: ['FILTER'], root: 0, ok: 10, mismatch: 0 },
    ),
    text(
      [
        {
          code: 'yyyy-mm-dd',
          kind: 'date',
          cells: 2,
          exact: 0,
          space: 0,
          punct: 0,
          different: 2,
          missingLo: 0,
        },
      ],
      { different: 2 },
    ),
  ),
  file('xlsx/c.xlsx', [], undefined, undefined, {
    load: { ok: false },
    errors: [{ stage: 'open', message: "cannot read 'x.xml' at /tmp/ab12" }],
  }),
  file('xlsx/d.xlsx', ['formulas'], { total: 4 }, undefined, {
    errors: [
      {
        stage: 'recalc',
        message: 'Formula engine import failed: Not Implemented Error: array formulas',
      },
    ],
  }),
]

test('functionGaps ranks the missing functions and the mismatching ones apart', () => {
  const gaps = functionGaps(results)
  assert.deepEqual(
    gaps.missing.map((e) => [e.name, e.files, e.cells]),
    [['FILTER', 2, 4]],
  )
  assert.deepEqual(
    gaps.mismatching.map((e) => [e.name, e.rootFiles, e.rootCells]),
    [['ROUND', 1, 1]],
  )
  assert.equal(gaps.mismatching[0].example.path, 'xlsx/a.xlsx')
  assert.equal(gaps.mismatching[0].example.formula, 'ROUND(A1,2)')
  assert.equal(gaps.functions, 3)
})

test('functionGaps tells the functions Univer has from the ones nobody has', () => {
  const gaps = functionGaps(results, 40, new Set(['FILTER', 'SUM']))
  assert.equal(gaps.missing[0].univer, true)
  assert.equal(functionGaps(results, 40, new Set(['SUM'])).missing[0].univer, false)
  assert.equal(functionGaps(results).missing[0].univer, null)
})

test('formatGaps groups by format code and by kind', () => {
  const gaps = formatGaps(results)
  assert.deepEqual(
    gaps.codes.map((e) => [e.code, e.files, e.cells, e.different]),
    [['yyyy-mm-dd', 2, 6, 5]],
  )
  assert.equal(gaps.codes[0].example.lo, '15/03/2023')
  assert.deepEqual(
    gaps.kinds.map((e) => e.code),
    ['date'],
  )
})

test('groupStats shares are over the cells compared', () => {
  const g = groupStats(results)
  assert.equal(g.files, 4)
  assert.equal(g.loadFailed, 1)
  assert.equal(g.engineRefused, 1)
  assert.equal(g.formulaFiles, 2)
  assert.equal(g.formulaCells, 20)
  // 8 equal and 2 root causes in a.xlsx, 10 equal in b.xlsx: 18 of 20
  assert.equal(g.formulaOkShare, 0.9)
  assert.equal(g.formulaCleanFiles, 1)
  assert.equal(g.textCells, 20)
  assert.equal(g.textExactShare, 0.7)
  assert.equal(g.textCosmeticShare, 0.2)
})

test('summarize groups by flag and lists errors by class', () => {
  const s = summarize(results)
  assert.equal(s.byFlag.formulas.files, 3)
  assert.equal(s.byFlag.cjk.files, 1)
  assert.equal(s.byFlag['(no flags)'].files, 1)
  assert.deepEqual(Object.keys(s.overall.loadErrors), ['open: cannot read … at /…'])
  assert.deepEqual(Object.keys(s.overall.engineRefusals), [
    'Formula engine import failed: Not Implemented Error: array formulas',
  ])
  assert.deepEqual(s.overall.formulaKinds, { ok: 16, name: 2, number: 2 })
  assert.deepEqual(s.overall.formulaUnreadable, {})
  assert.equal(s.worst.formulas[0].path, 'xlsx/a.xlsx')
  assert.deepEqual(s.worst.formulas[0].functions, ['FILTER', 'ROUND'])
  assert.equal(s.worst.text[0].path, 'xlsx/b.xlsx')
})

test('writeReport writes summary.json and summary.md from results.jsonl', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sheets-fidelity-'))
  try {
    writeFileSync(
      join(dir, 'results.jsonl'),
      results.map((r) => JSON.stringify(r)).join('\n') + '\n',
    )
    await writeReport(dir, { worst: 5, univer: new Set(['FILTER']) })
    const md = readFileSync(join(dir, 'summary.md'), 'utf8')
    assert.match(md, /# Sheets fidelity/)
    assert.match(md, /Functions IronCalc lacks/)
    assert.match(md, /Only IronCalc lacks them/)
    assert.match(md, /`FILTER`/)
    assert.match(md, /`yyyy-mm-dd`/)
    assert.equal(JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8')).overall.files, 4)
    assert.equal(summaryMarkdown(summarize([])).includes('0 files'), true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
