// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  applicationMatches,
  NEUTRAL_FLAGS,
  parseManifest,
  sampleRows,
  xlsxRows,
} from '../select.mjs'

const HEAD =
  'sha256\tpath\tsource\tlicence\tapplication\tappVersion\tsize\tflags\tkind\tcategory\tconfidence\tclass'
const line = (
  name,
  flags,
  { application = 'Microsoft Excel', confidence = 'high', folder = 'xlsx', kind = 'xlsx' } = {},
) =>
  [
    '0'.repeat(64),
    `${folder}/${name}`,
    'src',
    'MIT',
    application,
    '16.0',
    '100',
    flags.join(','),
    kind,
    'excel',
    confidence,
    '-',
  ].join('\t')

test('xlsxRows keeps the corpus xlsx folder at the confidence, application and flags', () => {
  const rows = parseManifest(
    [
      HEAD,
      line('a.xlsx', ['formulas']),
      line('b.xlsx', ['formulas'], { confidence: 'medium' }),
      line('c.xlsx', [], { application: 'Microsoft Macintosh Excel' }),
      line('d.xlsx', [], { application: 'Microsoft Excel Online' }),
      line('e.xlsx', [], { application: 'LibreOffice/7.3' }),
      line('f.xlsx', [], { folder: 'other/xlsx/poi' }),
      line('g.docx', [], { folder: 'xlsx', kind: 'docx' }),
    ].join('\n'),
  )
  const paths = (list) => list.map((r) => r.path)
  assert.deepEqual(paths(xlsxRows(rows)), ['xlsx/a.xlsx', 'xlsx/c.xlsx', 'xlsx/d.xlsx'])
  assert.deepEqual(paths(xlsxRows(rows, { confidence: 'any' })), [
    'xlsx/a.xlsx',
    'xlsx/b.xlsx',
    'xlsx/c.xlsx',
    'xlsx/d.xlsx',
  ])
  assert.deepEqual(paths(xlsxRows(rows, { confidence: 'any', application: 'any' })), [
    'xlsx/a.xlsx',
    'xlsx/b.xlsx',
    'xlsx/c.xlsx',
    'xlsx/d.xlsx',
    'xlsx/e.xlsx',
  ])
  assert.deepEqual(paths(xlsxRows(rows, { application: 'libreoffice', confidence: 'any' })), [
    'xlsx/e.xlsx',
  ])
  assert.deepEqual(paths(xlsxRows(rows, { flags: ['formulas'] })), ['xlsx/a.xlsx'])
})

test('applicationMatches: excel means Microsoft Excel in any edition', () => {
  assert.equal(applicationMatches('Microsoft Excel', 'excel'), true)
  assert.equal(applicationMatches('Microsoft Macintosh Excel', 'excel'), true)
  assert.equal(applicationMatches('Microsoft Access', 'excel'), false)
  assert.equal(applicationMatches('Microsoft Excel Compatible / Openpyxl 3.1.5', 'excel'), true)
  assert.equal(applicationMatches('', 'any'), true)
})

test('sampleRows: every feature is in, neutral flags pick no stratum, and the seed decides', () => {
  const flagged = [
    ['formulas'],
    ['formulas', 'fileVersion'],
    ['formulas', 'charts', 'sharedStrings'],
  ]
  const rows = []
  for (let i = 0; i < 60; i++) rows.push({ path: `xlsx/f${i}.xlsx`, flags: flagged[i % 3] })
  for (let i = 0; i < 60; i++)
    rows.push({ path: `xlsx/p${i}.xlsx`, flags: ['fileVersion', 'sharedStrings'] })
  for (let i = 0; i < 3; i++) rows.push({ path: `xlsx/c${i}.xlsx`, flags: ['cjk', 'formulas'] })
  rows.push({ path: 'xlsx/d.xlsx', flags: ['date1904'] })
  assert.ok(NEUTRAL_FLAGS.has('fileVersion') && !NEUTRAL_FLAGS.has('cjk'))
  const sample = sampleRows(rows, 20, 1)
  const has = (flag) => sample.filter((r) => r.flags.includes(flag)).length
  assert.equal(sample.length, 20)
  assert.equal(has('cjk'), 3)
  assert.equal(has('date1904'), 1)
  // strata: cjk 3, date1904 1, formulas (the rest of the formula files), (plain) – the plain files get a share
  assert.ok(sample.filter((r) => r.path.startsWith('xlsx/p')).length >= 5)
  assert.deepEqual(sampleRows(rows, 20, 1), sample)
  assert.notDeepEqual(sampleRows(rows, 20, 2), sample)
})

test('the harness starts under Node, whatever the sources it loads import', () => {
  const run = fileURLToPath(new URL('../run.mjs', import.meta.url))
  assert.match(execFileSync(process.execPath, [run, '--help'], { encoding: 'utf8' }), /^usage/)
})
