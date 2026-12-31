// SPDX-License-Identifier: Apache-2.0
// Each place of src/domain/in-memory-workbook.ts where ours runs (UPSTREAM.md): an update that
// loses one fails here.
import { describe, expect, it } from 'vitest'
import { InMemoryWorkbookAdapter } from '../src/domain/in-memory-workbook'
import type { CellState } from '../src/domain/workbook.types'
import { renameSheetInFormula } from '../src/gateway/xlsx-sheets'
import type { WorkbookOptions } from '../src/glad/in-memory-operations'

const value = (of: string | number | null): CellState => ({ value: of })
const CELLS = {
  A1: value('name'),
  B1: value('n'),
  A2: value('x'),
  B2: value(1),
  A3: value('X'),
  B3: value(1),
  A4: value('y'),
  B4: { value: null, formula: '=B2*2' },
}

function workbook(options?: WorkbookOptions) {
  const sheet = (n: number, cells: Record<string, CellState>) => ({
    id: `sheet-${n}`,
    name: n === 1 ? 'Data' : 'Other',
    revision: 0,
    cells,
  })
  const adapter = new InMemoryWorkbookAdapter(
    {
      revision: 0,
      sheets: [sheet(1, CELLS), sheet(2, { A1: { value: null, formula: '=Data!A1' } })],
    },
    options,
  )
  let count = 0
  const plan = (...operations: object[]) =>
    adapter.plan({
      dslVersion: 1,
      transactionId: `transaction-${(count += 1)}`,
      baseRevision: adapter.revision,
      summary: 'a test',
      operations: operations.map((operation) => ({ sheetId: 'sheet-1', ...operation })),
    })
  return { adapter, plan, apply: (...operations: object[]) => adapter.apply(plan(...operations)) }
}

const changed = (changes: readonly { address: string; after: CellState }[]) =>
  changes.map(({ address, after }) => [address, after.formula ?? after.value])

describe('operations of ours', () => {
  it('Remove Duplicates moves the kept rows up as values and clears the rest', () => {
    const { plan } = workbook()
    const operation = { op: 'remove_duplicates', range: 'A1:B4', hasHeader: true }
    const { cellChanges, warnings } = plan({ ...operation, columns: ['A'] })
    expect(changed(cellChanges)).toEqual([
      ['A3', 'y'],
      ['B3', null],
      ['A4', null],
      ['B4', null],
    ])
    expect(warnings.join()).not.toContain('no duplicate rows')
    expect(plan({ ...operation, range: 'A3:B4', hasHeader: false }).warnings.join()).toContain(
      'remove_duplicates A3:B4: no duplicate rows',
    )
  })

  it.each([
    { op: 'text_to_columns', range: 'A1:A4', delimiter: 'comma' },
    { op: 'goal_seek', setCell: 'B4', toValue: 4, byCell: 'B2' },
    { op: 'insert_cells', range: 'A1:A2', shift: 'down' },
    { op: 'delete_cells', range: 'A1:A2', shift: 'up' },
    { op: 'subtotal', range: 'A1:B4', groupBy: 'A', function: 'sum', columns: ['B'] },
    { op: 'duplicate_sheet', newName: 'Copy' },
  ])('$op asks for an imported file', (operation) => {
    expect(() => workbook().plan(operation)).toThrow(`${operation.op} needs an imported xlsx file`)
  })

  it('transpose swaps relative offsets and keeps anchored ranges on their axes', () => {
    const { plan, apply } = workbook()
    const copy = { op: 'copy_range', source: 'A3:B4', target: 'D10', transpose: true }
    expect(changed(plan(copy).cellChanges)).toEqual([
      ['D10', 'X'],
      ['D11', 1],
      ['E10', 'y'],

      ['E11', '=C11*2'],
    ])
    apply({ op: 'set_formula', address: 'B4', formula: '=SUM(A2:B3,$A2:B3,B$2,$B2,B20000)' })
    expect(changed(plan(copy).cellChanges).at(-1)).toEqual([
      'E11',
      '=SUM(C10:D11,$A9:E10,E$2,$B9,#REF!)',
    ])
  })

  it('a copy of values refuses a formula, whose result is not here, and copies what has none', () => {
    const { plan } = workbook()
    const copy = { op: 'copy_range', source: 'A2:B3', target: 'D1' }
    expect(changed(plan({ ...copy, paste: 'values' }).cellChanges)).toHaveLength(4)
    expect(() => plan({ ...copy, source: 'A3:B4', paste: 'values' })).toThrow('the formula in B4')
    expect(() => plan({ ...copy, paste: 'formats' })).toThrow(
      'needs a workbook opened in the editor',
    )
  })

  it('a copy too large for this workbook is refused as upstream refuses it', () => {
    const copy = { op: 'copy_range', source: 'A1:B3000', target: 'D1', transpose: true }
    expect(() => workbook().plan(copy)).toThrow('copy_range on an in-memory workbook is limited to')
  })
})

describe('sheets', () => {
  it('no two names differ only by their capitals; a tab may change its own', () => {
    const { plan } = workbook()
    expect(() => plan({ op: 'rename_sheet', name: 'OTHER' })).toThrow('already exists')
    expect(() => plan({ op: 'add_sheet', name: 'other' })).toThrow('already exists')
    expect(plan({ op: 'rename_sheet', name: 'DATA' }).sheetRenames).toHaveLength(1)
  })

  it('a new tab never takes the id of a deleted one, in one batch or later', () => {
    const { adapter, apply } = workbook()
    apply({ op: 'delete_sheet', sheetId: 'sheet-2' }, { op: 'add_sheet', name: 'New' })
    expect(adapter.getSnapshot().sheets.map(({ id }) => id)).toEqual(['sheet-1', 'sheet-3'])
    apply({ op: 'delete_sheet', sheetId: 'sheet-3' })
    // the plan gives the id the workbook will give
    apply(
      { op: 'add_sheet', name: 'Newer' },
      { op: 'insert_rows', sheetId: 'sheet-4', row: 1, count: 1 },
    )
    expect(adapter.getSnapshot().sheets.map(({ id }) => id)).toEqual(['sheet-1', 'sheet-4'])
  })

  it('a rename rewrites the formulas when it is asked to', () => {
    const formula = (options?: WorkbookOptions) => {
      const { adapter, apply } = workbook(options)
      apply({ op: 'rename_sheet', name: 'New' })
      return adapter.getSnapshot().sheets[1]?.cells.A1?.formula
    }
    expect(formula()).toBe('=Data!A1')
    expect(formula({ renameInFormula: renameSheetInFormula })).toBe('=New!A1')
  })
})

describe('charts', () => {
  const chart = {
    op: 'add_chart',
    chartType: 'bar',
    title: 'T',
    dataRange: 'A1:B3',
    anchorCell: 'D2',
  }

  it('a new chart is placed by the widths of the columns', () => {
    const { adapter, apply } = workbook()
    apply({ op: 'set_col_width', column: 'D', count: 1, widthPx: 400 }, chart)
    const [visual] = adapter.getSnapshot().sheets[0]?.visuals ?? []
    const plain = workbook()
    plain.apply(chart)
    const [other] = plain.adapter.getSnapshot().sheets[0]?.visuals ?? []
    expect(visual?.anchor).not.toEqual(other?.anchor)
  })

  it('adding or removing a series asks for an imported workbook', () => {
    const { adapter, apply, plan } = workbook()
    apply(chart)
    const chartPath = adapter.getSnapshot().sheets[0]?.visuals?.[0]?.id
    const edit = { op: 'edit_chart', chartPath }
    for (const entry of [
      { index: 0, remove: true },
      { index: 5, name: 'New' },
    ])
      expect(() => plan({ ...edit, seriesData: [entry] })).toThrow('needs an imported workbook')
  })
})

it('writes leave the snapshots taken before them as they were', () => {
  const { adapter, plan } = workbook()
  const before = adapter.getSnapshot()
  const made = plan(
    { op: 'set_cell', address: 'B2', value: 10 },
    { op: 'set_cell', address: 'B2', value: 20 },
    { op: 'copy_range', source: 'B2:B3', target: 'D2' },
  )
  expect(adapter.getSnapshot()).toEqual(before)
  adapter.apply(made)
  expect(before.sheets[0]!.cells).toEqual(CELLS)
  expect(adapter.getSnapshot().sheets[0]!.cells).toEqual({
    ...CELLS,
    B2: value(20),
    D2: value(20),
    D3: value(1),
  })
})

it('a workbook without Undo writes the next steps into its own cells, never into a snapshot given out', () => {
  const { adapter, apply } = workbook({ forgets: true })
  const cells = () => adapter['snapshot'].sheets[0]!.cells
  apply({ op: 'set_cell', address: 'B2', value: 10 })
  const own = cells()
  apply({ op: 'set_cell', address: 'B3', value: 20 })
  expect(cells()).toBe(own)
  expect(CELLS.B2).toEqual(value(1))

  const given = adapter.getSnapshot().sheets[0]!.cells
  apply({ op: 'set_cell', address: 'B2', value: 30 })
  expect(given).toEqual({ ...CELLS, B2: value(10), B3: value(20) })
  expect(cells()).toEqual({ ...CELLS, B2: value(30), B3: value(20) })
})
