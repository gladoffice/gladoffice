// SPDX-License-Identifier: Apache-2.0
// Data › Consolidate by left-column labels, evaluated by the real formula engine:
// what the user sees, not the formula text (docs/spec/sheets-priority-parity.md).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ICellData } from '@univerjs/core'
import { handleCreateConsolidate } from '../src/renderer/data-tools-actions'
import { parityWorkbook } from './parity-workbook'

let books: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  for (const b of books) b.dispose()
  books = []
})

/** rows of [label, value]; consolidated into D1 by `fn` */
async function consolidate(
  rows: [unknown, unknown][],
  fn: 'sum' | 'average' | 'count',
  extra: Record<number, Record<number, ICellData>> = {},
  references = [`A1:B${rows.length}`],
) {
  const cells: Record<number, Record<number, ICellData>> = { ...extra }
  rows.forEach(([label, value], r) => {
    cells[r] = {
      ...cells[r],
      // a text label is a text cell, as in a saved file ("7" is not the number 7)
      ...(label === null
        ? {}
        : { 0: typeof label === 'string' ? { v: label, t: 1 } : { v: label as never } }),
      ...(value === null ? {} : { 1: (typeof value === 'object' ? value : { v: value }) as never }),
    }
  })
  const b = parityWorkbook(cells, true)
  books.push(b)
  b.select('D1')
  expect(handleCreateConsolidate(b.data, { fn, references, leftLabels: true })).toBeNull()
  return b
}
const out = (b: ReturnType<typeof parityWorkbook>, rows: number) =>
  b.sheet.getRange(`D1:E${rows}`).getValues()

describe('Consolidate by labels', () => {
  it('averages only the values there are: a blank is not a zero', async () => {
    const b = await consolidate(
      [
        ['group', 10],
        ['group', null],
      ],
      'average',
    )
    await vi.waitFor(() => expect(out(b, 1)).toEqual([['group', 10]]))
  })

  it('averages numbers only; counts every non-empty value, as COUNTA does', async () => {
    const rows: [unknown, unknown][] = [
      ['g', 10],
      ['g', 'n/a'],
      ['g', 0],
      ['g', null],
    ]
    const avg = await consolidate(rows, 'average')
    await vi.waitFor(() => expect(out(avg, 1)).toEqual([['g', 5]]))
    const count = await consolidate(rows, 'count')
    await vi.waitFor(() => expect(out(count, 1)).toEqual([['g', 3]]))
    const sum = await consolidate(rows, 'sum')
    await vi.waitFor(() => expect(out(sum, 1)).toEqual([['g', 10]]))
  })

  it('matches labels literally: wildcards and comparison signs are just text', async () => {
    const b = await consolidate(
      [
        ['A*', 10],
        ['AB', 20],
        ['A?', 1],
        ['A~', 2],
        ['>5', 3],
        ['9', 4],
      ],
      'sum',
    )
    await vi.waitFor(() =>
      expect(out(b, 6)).toEqual([
        ['A*', 10],
        ['AB', 20],
        ['A?', 1],
        ['A~', 2],
        ['>5', 3],
        ['9', 4],
      ]),
    )
  })

  it('keeps a number label apart from the same digits as text', async () => {
    const b = await consolidate(
      [
        [7, 1],
        ['7', 10],
        [7, 2],
      ],
      'sum',
    )
    await vi.waitFor(() =>
      expect(out(b, 2)).toEqual([
        [7, 3],
        ['7', 10],
      ]),
    )
  })

  it('adds up several source areas', async () => {
    const b = await consolidate(
      [
        ['x', 1],
        ['y', 2],
      ],
      'sum',
      { 0: { 6: { v: 'y' }, 7: { v: 5 } }, 1: { 6: { v: 'x' }, 7: { v: 7 } } },
      ['A1:B2', 'G1:H2'],
    )
    await vi.waitFor(() =>
      expect(out(b, 2)).toEqual([
        ['x', 8],
        ['y', 7],
      ]),
    )
  })

  it('keeps the values through the save and a reopen', async () => {
    const b = await consolidate(
      [
        ['group', 10],
        ['group', null],
      ],
      'average',
    )
    await vi.waitFor(() => expect(out(b, 1)).toEqual([['group', 10]]))
    const saved = await b.save()
    expect(saved.cells.D1?.value).toBe('group')
    // the saved formula, opened again and calculated
    const reopened = parityWorkbook(
      {
        0: {
          0: { v: 'group', t: 1 },
          1: { v: 10 },
          3: { v: 'group', t: 1 },
          4: { f: saved.cells.E1!.formula },
        },
        1: { 0: { v: 'group', t: 1 } },
      },
      true,
    )
    books.push(reopened)
    await vi.waitFor(() => expect(reopened.sheet.getRange('E1').getValue()).toBe(10))
  })
})
