// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The bridge parses every save through workbookSaveRequestSchema, so its
 * "at least one edit" refine must exempt explicit Save As — a clean workbook
 * saved to a new path is a valid request with nothing to apply.
 */
import { describe, expect, it } from 'vitest'
import { workbookSaveRequestSchema } from '../src/shared/desktop-api/save-schema'

function emptyRequest(mode: 'save' | 'save-as') {
  return {
    sessionId: '5d4f6f7a-1c2b-4e3d-9a8f-0b1c2d3e4f5a',
    mode,
    edits: [],
    structuralOps: [],
    chartEdits: [],
    visualEdits: [],
    visualAdditions: [],
    tableAdditions: [],
    pivotAdditions: [],
    sheetOps: [],
    sheetOrder: [],
    filterStates: [],
    hyperlinkEdits: [],
    cfStates: [],
    dvStates: [],
    pageSetupStates: [],
    noteStates: [],
    pivotCacheRefreshPaths: [],
    pivotRefreshUpdates: [],
    sheetProtections: [],
    sparklineAdditions: [],
    definedNamesState: null,
  }
}

describe('workbookSaveRequestSchema', () => {
  it('accepts an empty save-as request', () => {
    expect(() => workbookSaveRequestSchema.parse(emptyRequest('save-as'))).not.toThrow()
  })

  it('still rejects an empty ordinary save', () => {
    expect(() => workbookSaveRequestSchema.parse(emptyRequest('save'))).toThrow(/at least one edit/)
  })

  it("carries the reopen flag of a split save's first phase", () => {
    const request = {
      ...emptyRequest('save'),
      reopen: true,
      structuralOps: [{ sheetId: 'sheet-1', kind: 'insert-rows', index: 0, count: 1 }],
    }
    expect(workbookSaveRequestSchema.parse(request).reopen).toBe(true)
  })

  // spreadsheet.md, Limits: it is the app's own data for its own worker
  it('takes any number of changes, and rows and columns only at Excel\u2019s limits', () => {
    const many = <T>(count: number, one: (index: number) => T) =>
      Array.from({ length: count }, (_, i) => one(i))
    const area = (row: number) => ({ startRow: row, endRow: row, startColumn: 0, endColumn: 2 })
    const sheetId = 'sheet-1'
    const request = {
      ...emptyRequest('save'),
      structuralOps: [
        { sheetId, kind: 'remove-rows', index: 0, count: 500_000 },
        { sheetId, kind: 'set-rows-hidden', start: 0, end: 1_048_575, hidden: true },
        ...many(3_000, (row) => ({ sheetId, kind: 'merge-cells', range: area(row) })),
      ],
      sheetOps: many(150, (i) => ({ kind: 'add-sheet', sheetId: `s${i}`, name: `S${i}` })),
      sheetOrder: [sheetId, ...many(150, (i) => `s${i}`)],
      hyperlinkEdits: many(3_000, (row) => ({ sheetId, row, column: 0, target: '#Data!A1' })),
      filterStates: [
        {
          sheetId,
          filter: { range: area(0), columns: [{ colId: 0, values: many(20_000, String) }] },
          hiddenRows: many(200_000, (row) => row),
          visibilityRange: { ...area(0), endRow: 200_000 },
        },
      ],
      cfStates: [
        {
          sheetId,
          rules: many(600, () => ({ ranges: many(200, area), stopIfTrue: false, rule: {} })),
          shown: many(600, (n) => ({ n, type: 'expression', priority: n })),
        },
      ],
      noteStates: [
        { sheetId, notes: many(2_000, (row) => ({ row, column: 0, author: '', text: 'n' })) },
      ],
    }
    expect(() => workbookSaveRequestSchema.parse(request)).not.toThrow()
    const size = (points: number) => ({
      ...emptyRequest('save'),
      structuralOps: [{ sheetId, kind: 'set-row-size', start: 0, end: 0, size: points }],
    })
    expect(workbookSaveRequestSchema.safeParse(size(409.5)).success).toBe(true)
    expect(workbookSaveRequestSchema.safeParse(size(409.6)).success).toBe(false)
  })

  it("cuts a PivotTable's captions at 255 characters, never half a character, and keeps its items whole", () => {
    const long = `${'x'.repeat(254)}😀 and more`
    const cut = 'x'.repeat(254)
    const area = { startRow: 0, endRow: 3, startColumn: 0, endColumn: 1 }
    const pivot = {
      sheetId: 'sheet-1',
      sourceSheetId: 'sheet-1',
      sourceArea: area,
      location: area,
      name: 'PivotTable1',
      fieldNames: [long, 'b'],
      rowFieldIndices: [0],
      pageFieldIndices: [1],
      pageLevelItems: [[long, 'y']],
      rowItems: [long],
      rowLevelItems: [[long]],
      columnItems: [long],
      colLevelItems: [[long]],
      filters: [{ kind: 'label', field: 0, op: 'equal', value: long }],
      values: [{ fieldIndex: 1, agg: 'sum', name: long }],
    }
    const refresh = {
      path: 'xl/pivotTables/pivotTable1.xml',
      cachePath: 'xl/pivotCache/pivotCacheDefinition1.xml',
      sheetId: 'sheet-1',
      newOutputRef: 'A1:B4',
      relayout: pivot,
    }
    const { pivotAdditions, pivotRefreshUpdates } = workbookSaveRequestSchema.parse({
      ...emptyRequest('save'),
      pivotAdditions: [pivot],
      pivotRefreshUpdates: [refresh],
    })
    const expected = {
      ...pivot,
      fieldNames: [cut, 'b'],
      filters: [{ ...pivot.filters[0], value: cut }],
      values: [{ ...pivot.values[0], name: cut }],
    }
    expect(pivotAdditions[0]).toEqual(expected)
    expect(pivotRefreshUpdates[0]!.relayout).toEqual(expected)
  })
})
