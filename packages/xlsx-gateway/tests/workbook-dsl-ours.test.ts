// SPDX-License-Identifier: Apache-2.0
// The operation list built from upstream's and ours (src/glad/workbook-dsl.ts), and each place of
// upstream's file where ours runs instead (UPSTREAM.md): an update that loses one fails here.
import { describe, expect, it } from 'vitest'

import {
  copyTargetBounds,
  describeOperationErrors,
  expandToPrimitiveOps,
  formatOpLabel,
  layoutOpLabel,
  parseWorkbookCommandBatch,
  replaceOccurrences,
  workbookOperationSchema,
  type CopyRangeOperation,
  type WorkbookOperation,
} from '../src/glad/workbook-dsl'

const sheetId = 's'
const message = (op: object) => workbookOperationSchema.safeParse(op).error?.issues[0]?.message
const cells = (count: number): WorkbookOperation[] =>
  Array.from({ length: count }, () => ({ op: 'clear_cell', sheetId, address: 'A1' }))

describe('the list', () => {
  it('has every operation once, in the order the catalogue prints them', () => {
    expect(workbookOperationSchema.options.map((option) => option.shape.op.value).join(' ')).toBe(
      'set_cell set_formula clear_cell set_range clear_range fill_range copy_range move_range ' +
        'convert_to_values format_range sort_range merge_cells unmerge_cells set_row_height ' +
        'set_col_width autofit_row_height autofit_col_width edit_chart add_chart add_shape ' +
        'edit_shape add_image set_alt_text add_table add_table_row add_table_column delete_table_row ' +
        'delete_table_column add_pivot edit_pivot delete_pivot set_rows_hidden set_cols_hidden ' +
        'set_hyperlink protect_sheet set_filter clear_filter reapply_filter set_filter_criteria ' +
        'add_conditional_format clear_conditional_formats set_data_validation add_defined_name delete_defined_name ' +
        'set_page_setup set_freeze set_note refresh_pivot insert_rows delete_rows insert_cols ' +
        'delete_cols add_sheet delete_sheet duplicate_sheet set_sheet_hidden move_sheet ' +
        'rename_sheet delete_visual delete_table find_replace add_sparkline remove_duplicates ' +
        'text_to_columns insert_cells delete_cells group_rows group_cols subtotal ' +
        'protect_workbook set_allow_edit_ranges apply_cell_style set_tab_color set_theme ' +
        'set_calculation_mode calculate goal_seek',
    )
  })

  it("holds Excel's limit of a formula in a new name, a cell and a block", () => {
    const long = `=${'1'.repeat(8_192)}`
    expect(message({ op: 'add_defined_name', name: 'n', ref: '1'.repeat(8_192) })).toBeUndefined()
    expect(message({ op: 'add_defined_name', name: 'n', ref: `"${'x'.repeat(8_150)}"` })).toMatch(
      /8,192/,
    )
    expect(message({ op: 'set_cell', sheetId, address: 'A1', value: long })).toMatch(/8,192/)
    expect(message({ op: 'set_range', sheetId, start: 'A1', values: [[1, long]] })).toMatch(/8,192/)
  })

  it('keeps the rule of whole rows and says what an address looks like', () => {
    const row = { op: 'insert_rows', sheetId, row: 1_048_576 }
    expect(message({ ...row, count: 1 })).toBeUndefined()
    expect(message({ ...row, count: 2 })).toMatch(/Rows must end/)
    expect(message({ op: 'set_cell', sheetId, address: 'b2', value: 1 })).toMatch(/such as B2/)
    expect(message({ op: 'merge_cells', sheetId, range: 'b2' })).toMatch(/such as A1:E10/)
    expect(message({ op: 'rename_sheet', sheetId, name: "'x" })).toBeDefined()
  })

  it('names the fields of an operation of ours when one is misspelt', () => {
    const op = { op: 'group_rows', sheetId, row: 1, rows: 2 }
    const { error } = workbookOperationSchema.array().safeParse([op])
    expect(describeOperationErrors([op], error!)).toContain(
      'unknown field(s) rows — group_rows takes: sheetId, row, count, action',
    )
  })

  it('keeps an operation of ours that shifts cells out of a batch that addresses them', () => {
    const batch =
      (...operations: object[]) =>
      () =>
        parseWorkbookCommandBatch({
          dslVersion: 1,
          transactionId: 't',
          baseRevision: 0,
          summary: 's',
          operations,
        })
    const shift = { op: 'insert_cells', sheetId, range: 'A1', shift: 'down' }
    const seek = { op: 'goal_seek', sheetId, setCell: 'A1', toValue: 1, byCell: 'B1' }
    expect(batch(shift, seek)).toThrow(/separate batches/)
    expect(batch(shift, { op: 'calculate' })).toThrow(/separate batches/)
    expect(batch({ op: 'delete_sheet', sheetId }, seek)).toThrow(/separate batches/)
    expect(batch(shift, { op: 'delete_sheet', sheetId })).not.toThrow()
  })
})

describe('the expansion', () => {
  const copy: CopyRangeOperation = {
    op: 'copy_range',
    sheetId,
    source: 'A1:C2',
    target: 'E5',
    transpose: true,
  }

  it('counts the cells of a batch over all its operations', () => {
    const tab: WorkbookOperation = { op: 'set_tab_color', sheetId, color: null }
    const theme: WorkbookOperation = { op: 'set_theme', theme: 'x' }
    expect(expandToPrimitiveOps([...cells(1999), tab, theme])).toHaveLength(2001)
    expect(() => expandToPrimitiveOps([...cells(2000), tab])).toThrow(/more than 2000/)
    const clear: WorkbookOperation = { op: 'clear_range', sheetId, range: 'A1:A2' }
    expect(() => expandToPrimitiveOps([...cells(1999), clear])).toThrow(/more than 2000/)
  })

  it('a transposed copy lands on as many columns as it has rows', () => {
    const at = { startRow: 4, endRow: 6, startColumn: 4, endColumn: 5 }
    expect(copyTargetBounds(copy)).toEqual(at)
    expect(expandToPrimitiveOps([{ ...copy, target: 'E5:F7' }])).toHaveLength(1)
    expect(() => expandToPrimitiveOps([{ ...copy, target: 'E5:G6' }])).toThrow(/transposed source/)
  })

  it('rows that tie are sorted by the next key', () => {
    const grid: Record<string, number> = { A1: 1, B1: 2, A2: 1, B2: 1 }
    const thenBy = [{ column: 'B', order: 'asc' as const }]
    const sort = { op: 'sort_range', sheetId, range: 'A1:B2', byColumn: 'A', order: 'asc' } as const
    const read = (address: string) => ({ value: grid[address] ?? null })
    expect(expandToPrimitiveOps([sort], read)).toEqual([])
    expect(expandToPrimitiveOps([{ ...sort, thenBy }], read)).toMatchObject([
      { address: 'B1', value: 1 },
      { address: 'B2', value: 2 },
    ])
  })

  it('a replaced text is found however its accents are stored, and read as typed', () => {
    expect(replaceOccurrences('Cafe\u0301 cafe', 'caf\u00e9', 'x', false)).toBe('x cafe')
    const op: WorkbookOperation = {
      op: 'find_replace',
      sheetId,
      range: 'A1',
      find: 'a',
      replace: '1',
    }
    expect(expandToPrimitiveOps([op], () => ({ value: 'a' }))).toEqual([
      { op: 'set_cell', sheetId, address: 'A1', value: '1', typed: true },
    ])
  })

  it("an edited pivot is held to a new one's guards", () => {
    const pivot = {
      op: 'edit_pivot',
      sheetId,
      cell: 'A1',
      rowFields: 'Region',
      values: [{ field: 'Amount', agg: 'sum' }],
    } as const
    const plain = { ...pivot, values: [...pivot.values] }
    expect(expandToPrimitiveOps([plain])).toEqual([{ ...plain, rowFields: ['Region'] }])
    expect(() => expandToPrimitiveOps([{ ...plain, columnField: 'Region' }])).toThrow(
      /both a row and a column/,
    )
  })
})

describe('the labels', () => {
  it('say what ours can do more beside what upstream says', () => {
    const border = { type: 'outline', style: 'medium', color: '#112233' } as const
    expect(formatOpLabel({ op: 'format_range', sheetId, range: 'A1', format: { border } })).toBe(
      'A1: border outline medium #112233',
    )
    const chart = { op: 'edit_chart', chartPath: 'added-chart-1' } as const
    expect(layoutOpLabel({ ...chart, seriesAxis: { '0': 'secondary' } })).toBe(
      'Edit chart added-chart-1: series 0 on the secondary axis',
    )
    expect(
      layoutOpLabel({
        ...chart,
        title: 'T',
        valueAxis: { min: 0 },
        seriesData: [{ index: 1, remove: true }],
      }),
    ).toBe('Edit chart added-chart-1: title "T", value axis min 0, remove series #1')
    const clear = { op: 'clear_filter', sheetId } as const
    expect(layoutOpLabel(clear)).toBe('Remove auto-filter')
    expect(layoutOpLabel({ ...clear, tableName: 'T' })).toBe('Clear the filter of table "T"')
  })
})
