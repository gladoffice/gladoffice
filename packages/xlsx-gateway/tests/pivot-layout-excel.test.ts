// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'

import { buildPivotLayout, pivotOutputArea } from '../src/domain/pivot-layout'
import { buildPivotTableXml } from '../src/gateway/xlsx-pivot-add'

const GRID = [
  ['Month', 'Category', 'Actual'],
  ['2027-01', 'Staff', 10],
  ['2027-01', 'Goods', 5],
  ['2027-02', 'Staff', 12],
]

function locationOf(spec: Parameters<typeof buildPivotLayout>[1], grid = GRID) {
  const layout = buildPivotLayout(grid, spec)
  const location = pivotOutputArea({ row: 13, column: 0 }, layout)
  const xml = buildPivotTableXml(1, {
    worksheetPath: 'xl/worksheets/sheet3.xml',
    sourceSheetName: 'Expenses',
    sourceArea: { startRow: 0, startColumn: 0, endRow: 3, endColumn: 2 },
    location,
    name: 'P',
    ...layout.definition,
  })
  return { layout, location: /<location [^>]*\/>/.exec(xml)?.[0], xml }
}

describe('pivot layout as Excel writes it', () => {
  it('a pivot with a column field has the caption row Excel writes', () => {
    const { layout } = locationOf({
      rowFields: 'Category',
      columnField: 'Month',
      values: [{ field: 'Actual', agg: 'sum', numFmt: '#,##0' }],
    })
    expect(layout.matrix).toEqual([
      ['Sum of Actual', 'Month', null, null],
      ['Category', '2027-01', '2027-02', 'Grand Total'],
      ['Staff', 10, 12, 22],
      ['Goods', 5, null, 5],
      ['Grand Total', 15, 12, 27],
    ])
    expect(layout.headerRows).toBe(2)
    expect(layout.numberFormats).toEqual([
      { columnOffset: 1, format: '#,##0' },
      { columnOffset: 2, format: '#,##0' },
      { columnOffset: 3, format: '#,##0' },
    ])
  })

  it('the location and first rows match the baked cells', () => {
    const columns = locationOf({
      rowFields: 'Category',
      columnField: 'Month',
      values: [{ field: 'Actual', agg: 'sum' }],
    })
    expect(columns.location).toBe(
      '<location ref="A14:D18" firstHeaderRow="1" firstDataRow="2" firstDataCol="1"/>',
    )
    expect(columns.xml).toContain('rowHeaderCaption="Category"')
    expect(columns.xml).toContain('colHeaderCaption="Month"')

    const rowsOnly = locationOf({
      rowFields: 'Category',
      values: [{ field: 'Actual', agg: 'sum' }],
    })
    expect(rowsOnly.layout.matrix[0]).toEqual(['Category', 'Sum of Actual'])
    expect(rowsOnly.location).toBe(
      '<location ref="A14:B17" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/>',
    )

    const twoValues = locationOf({
      rowFields: 'Category',
      values: [
        { field: 'Actual', agg: 'sum' },
        { field: 'Actual', agg: 'max' },
      ],
    })
    expect(twoValues.location).toBe(
      '<location ref="A14:C17" firstHeaderRow="0" firstDataRow="1" firstDataCol="1"/>',
    )

    const tabular = locationOf(
      {
        rowFields: ['Month', 'Category'],
        columnField: 'Site',
        values: [{ field: 'Actual', agg: 'sum' }],
      },
      GRID.map((row, i) => [...row, i === 0 ? 'Site' : 'North']),
    )
    expect(tabular.layout.matrix[0]).toEqual(['Sum of Actual', null, 'Site', null])
    expect(tabular.location).toMatch(/firstHeaderRow="1" firstDataRow="2" firstDataCol="2"/)
    expect(tabular.xml).not.toContain('rowHeaderCaption')
  })
})
