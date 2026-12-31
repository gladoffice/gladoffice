// SPDX-License-Identifier: Apache-2.0
// Ops that read a formula's value on a file without stored results, and the merge's cleared
// cells (docs/spec/sheets-agent.md, Formula values headless).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, cells, part } from './xlsx-helpers'

const SHEET = 'xl/worksheets/sheet1.xml'
const rows = [
  ['item', 'qty', 'total'],
  ['pear', 3, '=B2*2'],
  ['apple', 1, '=B3*2'],
  ['apple', 1, '=B4*2'],
  ['kiwi', 5, '=B5*2'],
]

async function apply(file: string, ops: unknown[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['sheet', 'apply', file, '--ops', path, '--json'])
}

async function applied(file: string, ops: unknown[]) {
  const r = await apply(file, ops)
  expect(r.code, r.stdout).toBe(0)
  return { sheet: await cells(file, SHEET), warnings: JSON.stringify(r.json().warnings ?? []) }
}

it('removeDuplicates compares and moves the results of formulas', async () => {
  const file = await book(tempDir(), rows)
  const op = { op: 'removeDuplicates', range: 'A1:C5', hasHeader: true }
  const { sheet } = await applied(file, [op])
  expect(sheet.get('A4')).toEqual({ value: 'kiwi' })
  expect(sheet.get('C4')).toEqual({ value: 10 })
  expect(sheet.get('A5')).toBeUndefined()
  expect(sheet.get('C2')?.formula).toBe('B2*2')
  // four rows, three totals: only the row whose total repeats goes
  const byTotal = await book(tempDir(), rows)
  const kept = (await applied(byTotal, [{ ...op, columns: ['C'] }])).sheet
  expect(['A2', 'A3', 'A4', 'A5'].map((a) => kept.get(a)?.value)).toEqual([
    'pear',
    'apple',
    'kiwi',
    undefined,
  ])
})

it("a formula's value counts the batch's earlier edits", async () => {
  const file = await book(tempDir(), rows)
  const { sheet } = await applied(file, [
    { op: 'setCell', address: 'B4', value: 7 },
    { op: 'removeDuplicates', range: 'A1:C5', hasHeader: true, columns: ['C'] },
  ])
  expect(sheet.get('A5')).toEqual({ value: 'kiwi' })
})

it('an error and a text with its letters, copied in the batch, are what a formula reads', async () => {
  const dedupe = { op: 'removeDuplicates', range: 'C1:D3', hasHeader: true, columns: ['C'] }
  const kept = async (value: string, before: string | null, other: boolean, isError: boolean) => {
    const file = await book(tempDir(), [
      ['a', 'b', 'c', 'd'],
      [value, before, '=ISNA(B2)', 1],
      [0, 0, other, 456],
    ])
    if (isError) {
      const zip = unzipSync(readFileSync(file))
      const xml = strFromU8(zip[SHEET]!).replace(
        /<c r="A2".*?<\/c>/,
        '<c r="A2" t="e"><v>#N/A</v></c>',
      )
      writeFileSync(file, zipSync({ ...zip, [SHEET]: strToU8(xml) }))
    }
    const copy = { op: 'copyRange', source: 'A2', target: 'B2' }
    return (await applied(file, [copy, dedupe])).sheet.get('D3')?.value
  }
  expect(await kept('#N/A', '#N/A', false, true)).toBe(456)
  expect(await kept('#N/A', '#N/A', true, true)).toBeUndefined()
  expect(await kept('#N/A', null, true, false)).toBe(456)
})

it('a filtered copy, a subtotal and a filter read the results of formulas', async () => {
  const copied = await applied(await book(tempDir(), rows), [
    { op: 'copyRange', source: 'A1:C5', target: 'E1', filterColumn: 'A', filterValues: ['kiwi'] },
  ])
  expect([...copied.sheet].filter(([a]) => a.startsWith('G')).map(([, c]) => c.value)).toContain(10)
  const totals = await applied(await book(tempDir(), rows), [
    { op: 'subtotal', range: 'A1:C5', groupBy: 'C', columns: ['B'], function: 'sum' },
  ])
  expect(totals.sheet.get('C3')?.value).toBe('6 Total')
  const file = await book(tempDir(), rows)
  await applied(file, [
    { op: 'setFilter', range: 'A1:C5' },
    {
      op: 'setFilterCriteria',
      column: 'C',
      conditions: { filters: [{ operator: 'greaterThan', value: '5' }] },
    },
  ])
  const xml = await part(file, SHEET)
  const hidden = [...xml.matchAll(/<row\b[^>]*>/g)].filter(([r]) => /hidden="(1|true)"/.test(r))
  expect(hidden.map(([r]) => /\br="(\d+)"/.exec(r)![1])).toEqual(['3', '4'])
})

it('an op that cannot have a value of a formula is refused and writes nothing', async () => {
  const file = await book(tempDir(), [...rows, ['fig', 0, '=1/B6']])
  const dedupe = { op: 'removeDuplicates', range: 'A1:C6', hasHeader: true }
  const error = await apply(file, [dedupe])
  expect(error.code).toBe(1)
  expect(error.json().message).toMatch(
    /no value this op can use for the formulas in C6 \(#DIV\/0!\)/,
  )
  const moved = await apply(file, [{ op: 'insertRows', row: 1, count: 1 }, dedupe])
  expect(moved.code).toBe(1)
  expect(moved.json().message).toMatch(/send this op in a later batch/)
  expect((await cells(file, SHEET)).get('A4')).toEqual({ value: 'apple' })
})

it('mergeCells keeps the first value, clears the others and names them', async () => {
  const { sheet, warnings } = await applied(await book(tempDir(), rows), [
    { op: 'mergeCells', range: 'A2:B3' },
  ])
  expect(sheet.get('A2')).toEqual({ value: 'pear' })
  for (const address of ['B2', 'A3', 'B3']) expect(sheet.get(address)?.value ?? null).toBeNull()
  expect(warnings).toContain('A2:B3 keeps the first value only; cleared B2, A3, B3')
  // an empty corner takes the value, and nothing is lost
  const one = await applied(await book(tempDir(), [['a'], [null, 4]]), [
    { op: 'mergeCells', range: 'A2:B2' },
  ])
  expect(one.sheet.get('A2')).toEqual({ value: 4 })
  expect(one.sheet.get('B2')?.value ?? null).toBeNull()
  expect(one.warnings).not.toContain('mergeCells')
})

// The engine leaves a calculated array in AGGREGATE's functions 1 to 13 to Excel.
it('an op that decides by a formula the engine cannot compute is refused and names the cells', async () => {
  const file = await book(tempDir(), [
    ['k', 'n', 't'],
    ...['a', 'b', 'c'].map((k, i) => [
      k,
      3 - i,
      `=IFERROR(AGGREGATE(9,0,B${i + 2}:B${i + 2}*1),0)`,
    ]),
  ])
  // as Excel saves it: each formula with its result
  const zip = unzipSync(readFileSync(file))
  let n = 0
  zip[SHEET] = strToU8(
    strFromU8(zip[SHEET]!).replace(/(<\/f>)(<v>[^<]*<\/v>|<v\/>)?/g, () => `</f><v>${3 - n++}</v>`),
  )
  writeFileSync(file, zipSync(zip))
  expect(n).toBe(3)
  const range = 'A1:C4'
  const condition = { filters: [{ operator: 'greaterThan', value: '1' }] }
  const pivot = { rowFields: 'k', values: [{ field: 't', agg: 'sum' }] }
  for (const ops of [
    [{ op: 'removeDuplicates', range, hasHeader: true, columns: ['C'] }],
    [{ op: 'sortRange', range, byColumn: 'C', order: 'asc', hasHeader: true }],
    [{ op: 'copyRange', source: range, target: 'E1', filterColumn: 'C', filterValues: ['1'] }],
    [{ op: 'subtotal', range, groupBy: 'C', columns: ['B'], function: 'sum' }],
    [
      { op: 'setFilter', range },
      { op: 'setFilterCriteria', column: 'C', conditions: condition },
    ],
    [{ op: 'addPivot', sourceRange: range, targetCell: 'H1', ...pivot }],
    [{ op: 'addChart', chartType: 'column', dataRange: range, anchorCell: 'H1' }],
  ]) {
    const r = await apply(file, ops)
    expect(r.code, ops.at(-1)!.op).toBe(1)
    expect(r.json().message, ops.at(-1)!.op).toMatch(/\bC[234]\b/)
  }
  // convertToValues keeps such a formula, with its warning
  const kept = await applied(file, [{ op: 'convertToValues', range: 'C2:C4' }])
  expect(kept.warnings).toContain('keep their formula (C2, C3, C4)')
  expect(kept.sheet.get('C2')?.formula).toContain('AGGREGATE')
})

// t is 3, 2 and 1 in Excel; the engine must leave its dependants uncomputed too.
// The ranges leave t out: with it in, the op is refused for t itself
it('an op that decides by a formula that reads one the engine cannot compute is refused and names the cells', async () => {
  const rows = ['a', 'b', 'c'].map((k, i) => {
    const row = i + 2
    const total = `=IFERROR(AGGREGATE(9,0,B${row}:B${row}*1),0)`
    return [k, 3 - i, total, `=C${row}*2`, `=IFERROR(D${row}+1,0)`, `=B${row}*2`]
  })
  const file = await book(tempDir(), [['k', 'n', 't', 'twice', 'next', 'own'], ...rows])
  for (const column of ['D', 'E']) {
    const range = `${column}1:${column}4`
    for (const op of [
      { op: 'removeDuplicates', range, hasHeader: true, columns: [column] },
      { op: 'sortRange', range, byColumn: column, order: 'asc', hasHeader: true },
    ]) {
      const r = await apply(file, [op])
      expect(r.code, `${op.op} ${column}`).toBe(1)
      expect(r.json().message).toMatch(new RegExp(`\\b${column}[234]\\b`))
    }
  }
  // a formula of the batch itself reads one too
  const later = await apply(file, [
    ...[2, 3, 4].map((row) => ({ op: 'setFormula', address: `G${row}`, formula: `=D${row}` })),
    { op: 'removeDuplicates', range: 'G1:G4', hasHeader: true, columns: ['G'] },
  ])
  expect(later.code).toBe(1)
  expect(later.json().message).toMatch(/\bG[234]\b/)
  // one that reads none of them still counts
  const { sheet, warnings } = await applied(file, [{ op: 'convertToValues', range: 'D2:F4' }])
  expect(sheet.get('F2')).toEqual({ value: 6 })
  expect(sheet.get('D2')?.formula).toBe('C2*2')
  expect(warnings).toContain('keep their formula (D2, E2, D3, E3, D4)')
})

it('a filter takes the error of a formula as a value like any other', async () => {
  const file = await book(tempDir(), [...rows, ['fig', 0, '=1/B6']])
  const hiddenBy = async (criteria: object) => {
    await applied(file, [
      { op: 'setFilter', range: 'A1:C6' },
      { op: 'setFilterCriteria', column: 'C', ...criteria },
    ])
    const found = (await part(file, SHEET)).matchAll(/<row\b[^>]*>/g)
    return [...found].flatMap(([r]) =>
      /hidden="(1|true)"/.test(r) ? /\br="(\d+)"/.exec(r)![1] : [],
    )
  }
  const over5 = { conditions: { filters: [{ operator: 'greaterThan', value: '5' }] } }
  expect(await hiddenBy(over5)).toEqual(['3', '4', '6'])
  expect(await hiddenBy({ values: ['#DIV/0!'] })).toEqual(['2', '3', '4', '5'])
})

it('mergeCells clears a filled block of 3,000 cells in one step', async () => {
  const grid = Array.from({ length: 1000 }, (_, i) => [i, i + 1, i + 2])
  const { sheet, warnings } = await applied(await book(tempDir(), grid), [
    { op: 'mergeCells', range: 'A1:C1000' },
  ])
  expect([...sheet].filter(([, c]) => c.value !== null).map(([a]) => a)).toEqual(['A1'])
  expect(warnings).toContain('cleared B1, C1, A2, B2, C2 and 2994 more')
})
