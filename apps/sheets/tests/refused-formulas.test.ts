// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A formula that is not entered (docs/spec/editors/spreadsheet.md, Limits) is neither in the grid
// nor in the file, whichever way it comes.
import { afterEach, expect, it } from 'vitest'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

const box = (r0: number, r1: number) => ({ r0, r1, c0: 10, c1: 10 })
const typed = (row: number, text: string) =>
  ({ kind: 'type', sheet: 'Ledger', row, column: 10, text }) as const

it('a formula that is refused when filled is in neither the grid nor the file, and Undo gives back what was there', async () => {
  const b = await liveWorkbook(trickyBook({}))
  // the largest that is computed; one row down it is too large
  await perform(b, typed(0, '=SUMPRODUCT(1/COUNTIF(A$1:A2000,A$1:A2000))'))
  await perform(b, typed(1, 'kept'))
  await perform(b, { kind: 'fill', sheet: 'Ledger', box: box(0, 2) })
  await b.settle()
  expect(b.messages.join('\n')).toMatch(/would freeze/)
  const cells = () => ['K2', 'K3'].map((a1) => b.cell('Ledger', a1))
  // a fill empties the cells before it writes
  expect(cells()).toEqual([null, null])
  await b.run('univer.command.undo')
  expect(cells()).toEqual(['kept', null])
  await b.run('univer.command.redo')
  expect(cells()).toEqual([null, null])
  expect(b.edits().filter(({ row, formula }) => row > 0 && formula)).toEqual([])
  const saved = await liveWorkbook(await b.save())
  expect(['K2', 'K3'].map((a1) => saved.cell('Ledger', a1))).toEqual([null, null])
}, 60_000)

it('a pasted formula that is refused does not keep the others out', async () => {
  const b = await liveWorkbook(trickyBook({}))
  const at = b.at('Ledger')
  const long = `=SUM(${'1,'.repeat(4_200)}1)`
  await b.run('sheet.mutation.set-range-values', {
    ...at,
    cellValue: { 20: { 10: { f: long }, 11: { f: '=1+1' }, 12: { v: 5 } } },
  })
  await b.settle()
  expect(b.messages.join('\n')).toMatch(/8,192/)
  expect(['K21', 'L21', 'M21'].map((a1) => b.cell('Ledger', a1))).toEqual([null, '=1+1 → 2', 5])
  expect(b.edits().map(({ column }) => column)).toEqual([11, 12])
}, 60_000)
