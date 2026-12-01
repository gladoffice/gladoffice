// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { InMemoryWorkbookAdapter } from '../src/domain/in-memory-workbook'
import { computeSortedRowOrder } from '../src/domain/sort-range'

describe('computeSortedRowOrder non-finite keys', () => {
  it('sorts finite numbers deterministically around non-finite keys', () => {
    const rows = [[3], [NaN], [1], [Infinity], [2], [-Infinity]] as const
    const first = computeSortedRowOrder(
      rows.map((r) => [...r]),
      0,
      true,
    )
    // finite ascending first, then non-finite, blanks last per Excel order
    expect(first.slice(0, 3).map((i) => rows[i]![0])).toEqual([1, 2, 3])
    // repeated runs are identical (no NaN-comparator flakiness)
    for (let k = 0; k < 10; k++) {
      expect(
        computeSortedRowOrder(
          rows.map((r) => [...r]),
          0,
          true,
        ),
      ).toEqual(first)
    }
  })

  it('keeps normal numeric order unchanged', () => {
    const rows = [[3], [1], [2]] as const
    expect(
      computeSortedRowOrder(
        rows.map((r) => [...r]),
        0,
        true,
      ),
    ).toEqual([1, 2, 0])
    expect(
      computeSortedRowOrder(
        rows.map((r) => [...r]),
        0,
        false,
      ),
    ).toEqual([0, 2, 1])
  })
})

describe('sort_range over formatted cells', () => {
  it('guards each cell on its display value, so a currency sort plans', () => {
    const adapter = new InMemoryWorkbookAdapter({
      revision: 0,
      sheets: [
        {
          id: 'sheet-1',
          name: 'Sheet1',
          cells: {
            A1: { value: 'Amount' },
            A2: { value: '$30.00', rawValue: 30 },
            A3: { value: '$10.00', rawValue: 10 },
            A4: { value: '$20.00', rawValue: 20 },
          },
        },
      ],
    })
    // The precondition used to carry the raw serial, which the CAS then
    // compared against the "$30.00" display text — the whole sort threw.
    const plan = adapter.plan({
      dslVersion: 1,
      transactionId: 'tx-1',
      baseRevision: 0,
      summary: 'sort by amount',
      operations: [
        {
          op: 'sort_range',
          sheetId: 'sheet-1',
          range: 'A1:A4',
          byColumn: 'A',
          order: 'asc',
          hasHeader: true,
        },
      ],
    })
    // Raw values move, so the number format is not corrupted into text.
    expect(plan.cellChanges.map((change) => change.after.value)).toEqual([10, 20, 30])
  })
})

describe('sort_range with thenBy keys (docs/spec/sheets-agent.md, Editor operations)', () => {
  const regions = () =>
    new InMemoryWorkbookAdapter({
      revision: 0,
      sheets: [
        {
          id: 'sheet-1',
          name: 'Sheet1',
          cells: {
            A1: { value: 'Region' },
            B1: { value: 'Rep' },
            C1: { value: 'Amount' },
            A2: { value: 'West' },
            B2: { value: 'ann' },
            C2: { value: 10 },
            A3: { value: 'East' },
            B3: { value: 'bob' },
            C3: { value: 20 },
            A4: { value: 'West' },
            B4: { value: 'cy' },
            C4: { value: 30 },
            A5: { value: 'East' },
            B5: { value: 'dee' },
            C5: { value: 20 },
          },
        },
      ],
    })
  const sort = (extra: Record<string, unknown>) => ({
    dslVersion: 1 as const,
    transactionId: 'tx-1',
    baseRevision: 0,
    summary: 'sort',
    operations: [
      {
        op: 'sort_range',
        sheetId: 'sheet-1',
        range: 'A1:C5',
        byColumn: 'A',
        order: 'asc',
        hasHeader: true,
        ...extra,
      },
    ],
  })

  it('sortRange sorts ties on byColumn by the thenBy keys in order', () => {
    const adapter = regions()
    adapter.apply(
      adapter.plan(
        sort({
          thenBy: [
            { column: 'C', order: 'desc' },
            { column: 'B', order: 'desc' },
          ],
        }),
      ),
    )
    const cells = adapter.getSnapshot().sheets[0]!.cells
    const column = (letter: string) => [2, 3, 4, 5].map((row) => cells[`${letter}${row}`]?.value)
    // East first (Amount 20 tie broken by Rep descending), then West by Amount descending
    expect(column('A')).toEqual(['East', 'East', 'West', 'West'])
    expect(column('B')).toEqual(['dee', 'bob', 'cy', 'ann'])
    expect(column('C')).toEqual([20, 20, 30, 10])
  })

  it('sortRange refuses a thenBy key outside the range or used twice', () => {
    const adapter = regions()
    expect(() => adapter.plan(sort({ thenBy: [{ column: 'D', order: 'asc' }] }))).toThrow(
      'Sort column D is outside the range A1:C5.',
    )
    expect(() => adapter.plan(sort({ thenBy: [{ column: 'A', order: 'desc' }] }))).toThrow(
      'Sort column A is a key twice.',
    )
  })

  it('orders rows by every key through computeSortedRowOrder', () => {
    const rows = [
      ['b', 1],
      ['a', 2],
      ['b', 3],
      ['a', 1],
    ]
    expect(computeSortedRowOrder(rows, 0, true, [{ offset: 1, ascending: false }])).toEqual([
      1, 3, 2, 0,
    ])
  })
})
