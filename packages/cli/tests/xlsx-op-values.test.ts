// SPDX-License-Identifier: Apache-2.0
// Ops that read a formula's value on a file without stored results, and the merge's cleared
// cells (docs/spec/sheets-agent.md, Formula values headless).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
  expect(error.json().message).toMatch(/the formula in C6 gives #DIV\/0! in the local engine/)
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

it('mergeCells clears a filled block of 3,000 cells in one step', async () => {
  const grid = Array.from({ length: 1000 }, (_, i) => [i, i + 1, i + 2])
  const { sheet, warnings } = await applied(await book(tempDir(), grid), [
    { op: 'mergeCells', range: 'A1:C1000' },
  ])
  expect([...sheet].filter(([, c]) => c.value !== null).map(([a]) => a)).toEqual(['A1'])
  expect(warnings).toContain('cleared B1, C1, A2, B2, C2 and 2994 more')
})
