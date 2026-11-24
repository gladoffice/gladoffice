// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compareFormula,
  compareTexts,
  formulaFeatures,
  functionsOf,
  loPairs,
  parseCsv,
  refsOf,
  rootCauses,
  summarizeFormulas,
  textClass,
} from '../score.mjs'

const answer = (formatted, extra = {}) => ({ formatted, isError: false, ...extra })
const error = (formatted) => ({ formatted, isError: true })

test('compareFormula: numbers within the tolerance are equal, others are not', () => {
  assert.equal(compareFormula(1.5, answer('1.5', { number: 1.5 })).kind, 'ok')
  assert.equal(compareFormula(1e12, answer('x', { number: 1e12 * (1 + 1e-12) })).kind, 'ok')
  assert.equal(compareFormula(1e-12, answer('x', { number: 3e-12 })).kind, 'ok')
  assert.equal(compareFormula(100, answer('101', { number: 101 })).kind, 'number')
  assert.equal(compareFormula(100, answer('101', { number: 101 }), 0.1).kind, 'ok')
})

test('compareFormula: text, logical values and types', () => {
  assert.equal(compareFormula('a\r\nb', answer('a\nb')).kind, 'ok')
  assert.equal(compareFormula('abc', answer('abd')).kind, 'text')
  assert.equal(compareFormula(true, answer('TRUE', { boolean: true })).kind, 'ok')
  assert.equal(compareFormula(true, answer('FALSE', { boolean: false })).kind, 'bool')
  assert.equal(compareFormula(true, answer('1', { number: 1 })).kind, 'type')
  assert.equal(compareFormula('1', answer('1', { number: 1 })).kind, 'type')
  assert.equal(compareFormula(1, answer('1', { boolean: true })).kind, 'type')
})

test("compareFormula: errors by kind, the engine's own answers, and a file without a value", () => {
  assert.equal(compareFormula('#N/A', error('#N/A')).kind, 'ok')
  assert.equal(compareFormula('#N/A', error('#VALUE!')).kind, 'error-kind')
  assert.equal(compareFormula(5, error('#VALUE!')).kind, 'error-for-value')
  assert.equal(compareFormula('#DIV/0!', answer('0', { number: 0 })).kind, 'value-for-error')
  assert.equal(compareFormula(5, error('#NAME?')).kind, 'name')
  assert.equal(compareFormula('#NAME?', error('#NAME?')).kind, 'ok')
  assert.equal(compareFormula(5, error('#ERROR!')).kind, 'unparsed')
  assert.equal(compareFormula(undefined, error('#NAME?')).kind, 'name')
  assert.equal(compareFormula(undefined, answer('7', { number: 7 })).kind, 'no-cache')
  assert.equal(compareFormula(null, answer('')).kind, 'ok')
  assert.equal(compareFormula('', answer('')).kind, 'ok')
  assert.equal(compareFormula(3, undefined).kind, 'not-returned')
})

test('functionsOf leaves out a cell address that stands before a parenthesis', () => {
  assert.deepEqual(functionsOf('SUM(A1)+F26 (B1:B2)+LOG10(2)'), ['SUM', 'LOG10'])
})

test('formulaFeatures names what an engine may not read', () => {
  assert.deepEqual(formulaFeatures('[1]Sheet1!A1+1'), ['external-reference'])
  assert.deepEqual(formulaFeatures('SUM(Table1[Total])'), ['structured-reference'])
  assert.deepEqual(formulaFeatures('SUM(A1#)'), ['spill-reference'])
  assert.deepEqual(formulaFeatures('"[1]"&A1'), [])
})

test('refsOf reads cells, ranges, whole columns and rows, with their sheets', () => {
  assert.deepEqual(refsOf('=SUM(A1:B2)+$C$3', 'S'), [
    { sheet: 'S', r0: 0, c0: 0, r1: 1, c1: 1 },
    { sheet: 'S', r0: 2, c0: 2, r1: 2, c1: 2 },
  ])
  assert.deepEqual(refsOf("'My ''Data'!B2+Other!C1:C3", 'S'), [
    { sheet: "My 'Data", r0: 1, c0: 1, r1: 1, c1: 1 },
    { sheet: 'Other', r0: 0, c0: 2, r1: 2, c1: 2 },
  ])
  assert.deepEqual(refsOf('SUM(B:C)', 'S'), [{ sheet: 'S', r0: 0, c0: 1, r1: 1048575, c1: 2 }])
  assert.deepEqual(refsOf('SUM(2:3)', 'S'), [{ sheet: 'S', r0: 1, c0: 0, r1: 2, c1: 16383 }])
  assert.deepEqual(refsOf('AA10', 'S'), [{ sheet: 'S', r0: 9, c0: 26, r1: 9, c1: 26 }])
})

test('refsOf ignores function names and strings, and gives up on references the text hides', () => {
  assert.deepEqual(refsOf('LOG10(A1)&"B2"', 'S'), [{ sheet: 'S', r0: 0, c0: 0, r1: 0, c1: 0 }])
  assert.equal(refsOf('SUM(Table1[Total])', 'S'), null)
  assert.equal(refsOf('INDIRECT("A"&B1)', 'S'), null)
  assert.equal(refsOf('OFFSET(A1,1,1)', 'S'), null)
  assert.deepEqual(refsOf('1+2', 'S'), [])
})

const at = (sheet, row, column, formula, kind) => ({ sheet, row, column, formula, kind })

test('rootCauses keeps the mismatches that name no other differing cell', () => {
  const cells = [
    at('S', 0, 0, 'FOO(1)', 'name'),
    at('S', 1, 0, 'A1+1', 'number'),
    at('S', 2, 0, 'SUM(A1:A2)', 'number'),
    at('S', 0, 3, 'BAR(Z9)', 'text'),
    at('T', 0, 0, 'S!A1*2', 'number'),
    at('S', 5, 5, 'NOW()+1', 'volatile'),
    at('S', 6, 5, 'F6+1', 'number'),
    at('S', 7, 0, 'INDIRECT("A1")', 'number'),
  ]
  const roots = rootCauses(cells).map((c) => `${c.sheet}${c.row},${c.column}`)
  assert.deepEqual(roots, ['S0,0', 'S0,3', 'S7,0'])
})

test('rootCauses: a cell that calls a function the engine lacks is a cause whatever it names', () => {
  const cells = [
    at('S', 0, 0, 'FOO(1)', 'name'),
    at('S', 1, 0, 'FOO(A1)', 'name'),
    at('S', 2, 0, 'A2+1', 'name'),
  ]
  const lacking = (cell) => cell.formula.startsWith('FOO')
  assert.deepEqual(
    rootCauses(cells, lacking).map((c) => c.row),
    [0, 1],
  )
  assert.deepEqual(
    rootCauses(cells).map((c) => c.row),
    [0],
  )
})

test('summarizeFormulas counts kinds, functions and root causes, and leaves volatile cells out', () => {
  const cell = (row, formula, kind, extra = {}) => ({
    sheet: 'S',
    row,
    column: 0,
    formula,
    kind,
    expected: 1,
    ours: '2',
    ...extra,
  })
  const { summary: s, derived } = summarizeFormulas(
    [
      cell(0, 'SUM(B1:B2)', 'ok'),
      cell(1, 'FOO(B1)', 'name'),
      cell(2, 'IF(A2>0,1,SUM(B1))', 'number'),
      cell(3, 'TODAY()', 'number'),
      cell(4, 'A1', 'no-cache'),
    ],
    new Set(['FOO']),
  )
  assert.equal(s.total, 5)
  assert.equal(s.compared, 3)
  assert.equal(s.ok, 1)
  assert.equal(s.mismatch, 2)
  assert.equal(s.root, 1)
  assert.equal(s.inherited, 1)
  assert.deepEqual(s.byKind, { ok: 1, name: 1, number: 1, volatile: 1, 'no-cache': 1 })
  assert.deepEqual(s.rootByKind, { name: 1 })
  assert.deepEqual(s.functions.SUM, [2, 1, 0])
  assert.deepEqual(s.functions.FOO, [1, 1, 1])
  assert.deepEqual(s.unreadable, {})
  assert.deepEqual(s.unsupported, ['FOO'])
  assert.equal(s.examples[0].cell, 'A2')
  assert.equal(s.examples[0].kind, 'name')
  // the volatile cell, and the cell that inherits a wrong value (A3 names A2)
  assert.deepEqual(derived.map((c) => c.row).sort(), [2, 3])
})

test('summarizeFormulas blames a missing function, not the formula around it, and counts the unreadable', () => {
  const cell = (row, formula, kind) => ({
    sheet: 'S',
    row,
    column: 0,
    formula,
    kind,
    expected: 1,
    ours: '#NAME?',
  })
  const { summary: s } = summarizeFormulas(
    [
      cell(0, 'IF(A9>0,FOO(1),0)', 'name'),
      cell(1, 'IF(MyName>0,1,0)', 'name'),
      cell(2, "SUM('[1]Other'!A1)", 'unparsed'),
      cell(3, 'IF(1,SUM(Table1[Total]),0)', 'unparsed'),
      cell(4, 'IF(2>1,ROUND(1.5,0),0)', 'number'),
    ],
    new Set(['FOO']),
  )
  assert.deepEqual(s.functions.IF, [4, 4, 1])
  assert.deepEqual(s.functions.FOO, [1, 1, 1])
  assert.deepEqual(s.functions.ROUND, [1, 1, 1])
  assert.deepEqual(s.functions.SUM, [2, 2, 0])
  assert.deepEqual(s.unreadable, { other: 1, 'external-reference': 1, 'structured-reference': 1 })
})

test('summarizeFormulas: the editor keeps a value or falls back from an error, and both show the right one', () => {
  const cell = (row, formula, kind) => ({
    sheet: 'S',
    row,
    column: 0,
    formula,
    kind,
    expected: 1,
    ours: '#NAME?',
  })
  const { summary: s, derived } = summarizeFormulas(
    [
      cell(0, 'FOO(1)', 'kept'),
      cell(1, 'BAR(MyName)', 'fallback'),
      cell(2, 'IF(A2,1,0)', 'fallback'),
      cell(3, 'ROUND(1.5,0)', 'number'),
      cell(4, 'SUM(1,2)', 'ok'),
    ],
    new Set(['FOO']),
  )
  assert.equal(s.kept, 1)
  assert.equal(s.fallback, 2)
  assert.equal(s.masked, 1)
  assert.equal(s.root, 1)
  assert.equal(s.mismatch, 1)
  assert.equal(s.inherited, 0)
  assert.deepEqual(s.maskedFunctions, { BAR: 1 })
  assert.deepEqual(s.rootByKind, { fallback: 1, number: 1 })
  assert.deepEqual(
    derived.map((c) => c.row),
    [2],
  )
})

test('textClass tells cosmetic differences from real ones', () => {
  assert.equal(textClass('1,234', '1,234'), 'exact')
  assert.equal(textClass('$ 1,234', '$\u00a01,234'), 'space')
  assert.equal(textClass('1,234.5 ', '1,234.5'), 'space')
  assert.equal(textClass('-1,234', '(1,234)'), 'punct')
  assert.equal(textClass('Jan', 'jan'), 'punct')
  assert.equal(textClass('3/15/2023', '2023-03-15'), 'different')
})

test('textClass: General shortened to the column is the same number, a fixed format is not', () => {
  assert.equal(textClass('22669992.57', '22669992.5731273', { general: true }), 'precision')
  assert.equal(textClass('0.785398163', '0.785398163397448', { general: true }), 'precision')
  assert.equal(textClass('5', '5.0000001', { general: true }), 'precision')
  assert.equal(textClass('1.5', '2.5', { general: true }), 'different')
  assert.equal(textClass('22669992.57', '22669992.5731273'), 'different')
  assert.equal(textClass('#NAME?', '0', { general: true }), 'different')
})

test('textClass: what LibreOffice does on its own is not a finding about us', () => {
  assert.equal(textClass('06:30', '6:30'), 'punct')
  assert.equal(textClass('00:00:18', '0:00:18'), 'punct')
  assert.equal(textClass('TRUE', '1'), 'punct')
  assert.equal(textClass('FALSE', '1'), 'different')
  assert.equal(textClass('1900/01/01 00:00', '1899/12/31 00:00', { date: true, raw: 1 }), 'epoch')
  assert.equal(textClass('2023-03-15', '2023-03-16', { date: true, raw: 45000 }), 'different')
  assert.equal(textClass('3', '#NAME?'), 'loError')
  assert.equal(textClass('#REF!', '#NAME?'), 'loError')
})

test('compareTexts leaves out volatile cells and the rows of a sheet we did not read', () => {
  const ours = [
    {
      name: 'S',
      formats: ['General'],
      rows: 100,
      truncatedRows: 98,
      cells: [
        [0, 0, '1', 0, 1, 0],
        [1, 0, '2', 0, 2, 2],
      ],
    },
  ]
  const lo = new Map([['S', [['1'], ['9'], ['3'], ['4']]]])
  const t = compareTexts(ours, lo)
  assert.equal(t.cells, 1)
  assert.equal(t.skipped, 1)
  assert.equal(t.missingOurs, 0)
})

test('compareTexts counts classes by format and finds cells on one side only', () => {
  const ours = [
    {
      name: 'S',
      formats: ['General', '0.0%'],
      cells: [
        [0, 0, 'x', 0, null, 0],
        [0, 1, '93.8%', 1, 0.938, 0],
        [1, 0, '1,234', 0, 1234, 0],
        [1, 1, '12', 0, 12, 1],
        [2, 0, 'only ours', 0, null, 0],
        [2, 1, '1.5', 0, 1.5, 0],
      ],
    },
    { name: 'Gone', formats: [], cells: [[0, 0, 'a', 0, null, 0]] },
  ]
  const lo = new Map([
    [
      'S',
      [
        ['x', '93.8%', 'extra lo'],
        ['1234', '13'],
        ['', '###'],
      ],
    ],
  ])
  const t = compareTexts(ours, lo, (code) => (code === '0.0%' ? 'percent' : 'general'))
  assert.equal(t.cells, 5)
  assert.equal(t.exact, 2)
  assert.equal(t.punct, 1)
  assert.equal(t.missingLo, 1)
  assert.equal(t.different, 1)
  assert.equal(t.missingOurs, 1)
  assert.equal(t.sheetsCompared, 1)
  assert.equal(t.sheetsMissing, 1)
  const general = t.formats.find((f) => f.code === 'General')
  assert.equal(general.kind, 'general')
  assert.equal(general.cells, 4)
  assert.equal(general.punct, 1)
  assert.equal(t.formats.find((f) => f.code === '0.0%').exact, 1)
  assert.deepEqual(
    t.examples.map((e) => [e.cell, e.ours, e.lo]),
    [
      ['B2', '12', '13'],
      ['A3', 'only ours', ''],
    ],
  )
})

test('parseCsv reads quotes, doubled quotes, line breaks inside fields and both row endings', () => {
  assert.deepEqual(parseCsv('a,"b,""c""\nd",e\r\nf,g\n'), [
    ['a', 'b,"c"\nd', 'e'],
    ['f', 'g'],
  ])
  assert.deepEqual(parseCsv(',,\n'), [['', '', '']])
  assert.deepEqual(parseCsv(''), [])
  assert.deepEqual(parseCsv('x'), [['x']])
})

test('loPairs reads the sheet names and files soffice prints', () => {
  const output = [
    'convert /a/b.xlsx -> /o/b-Sheet 1.csv using filter : Text - txt - csv (StarCalc)',
    'Writing sheet Sheet 1 -> /o/b-Sheet 1.csv',
    'Writing sheet R&D -> /o/b-R&D.csv',
    'Overwriting: /o/x.csv',
  ].join('\n')
  assert.deepEqual(loPairs(output), [
    { name: 'Sheet 1', path: '/o/b-Sheet 1.csv' },
    { name: 'R&D', path: '/o/b-R&D.csv' },
  ])
})
