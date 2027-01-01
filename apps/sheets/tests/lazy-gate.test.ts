// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { createEditJournal } from '../src/renderer/edit-journal'
import { describe, expect, it, vi } from 'vitest'

import {
  lazyGateError,
  lazyGateFailure,
  proposeOperations,
  type PlanContext,
} from '../src/renderer/plan-operations'
import { rewriteAfterWriteError } from '../src/renderer/plan-operations/gates'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'

/// The BeforeCommandExecute gates in App.tsx cancel these facade commands
/// silently; lazyGateError mirrors them so propose/apply fail loud instead.

function lazyState(overrides: Record<string, unknown> = {}): LazyWorkbookState {
  return {
    file: {
      sessionId: 'session-1',
      sheets: [
        {
          id: 'sh1',
          name: 'Data',
          rowCount: 10,
          columnCount: 5,
          pivotRanges: [],
          tables: [],
          cellImages: [],
        },
        {
          id: 'sh2',
          name: 'Pivot',
          pivotTables: [{ path: 'report', outputRef: 'A1:C5' }],
          cellImages: [],
          tables: [],
          rowCount: 10,
          columnCount: 5,
          pivotRanges: [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 2 }],
        },
      ],
      visuals: [],
    },
    pivotDefinitions: new Map([
      ['report', { sourceSheet: 'Other', sourceRef: 'A1:C5', pageFields: [] }],
    ]),
    editJournal: {
      ...createEditJournal(),
      cells: new Map(),
      structuralOps: new Map(),
      sheets: { added: new Map(), removed: new Set() },
      visualAdds: [],
      pivotAdds: [],
      tableAdds: [],
    },
    loadedRanges: new Map(),
    formulaMode: true,
    flags: { preloadComplete: true },
    filterOrigins: new Map(),
    appliedCfSheets: new Set(['sh1', 'sh2']),
    appliedDvSheets: new Set(['sh1', 'sh2']),
    ...overrides,
  } as unknown as LazyWorkbookState
}

/// sh1 carries a file table over A1:D6 (0-based rows 0-5, columns 0-3).
function tableState(): LazyWorkbookState {
  const state = lazyState()
  ;(state.file.sheets[0] as { tables?: unknown[] }).tables = [
    {
      name: 'Form_Responses',
      range: { startRow: 0, endRow: 5, startColumn: 0, endColumn: 3 },
      headerRowCount: 1,
      showRowStripes: true,
      showColumnStripes: false,
    },
  ]
  return state
}

describe('lazyGateError', () => {
  it.each(['insert_rows', 'delete_rows'] as const)(
    'blocks %s on a pivot sheet and names it',
    (op) => {
      const state = lazyState()
      const error = lazyGateError(state, { op, sheetId: 'sh2', row: 3, count: 1 })
      expect(error).toContain('Pivot')
      expect(error).toContain('PivotTable')
      expect(lazyGateError(state, { op, sheetId: 'sh1', row: 6, count: 1 })).toBeNull()
    },
  )

  it.each([
    { op: 'insert_cells', range: 'A2:A3', shift: 'down' },
    { op: 'subtotal', range: 'A1:C5', groupBy: 'A', columns: ['C'], function: 'sum' },
  ] as const)('blocks $op on the source sheet of a PivotTable, which the save refuses', (op) => {
    const state = lazyState({
      pivotDefinitions: new Map([['xl/pivotTables/pivotTable1.xml', { sourceSheet: 'data' }]]),
    })
    for (const lines of [
      { op: 'delete_rows', row: 20, count: 12 },
      { op: 'delete_cols', column: 'B', count: 1 },
      { op: 'insert_cols', column: 'B', count: 1 },
    ] as const)
      expect(lazyGateFailure(state, { ...lines, sheetId: 'sh1' })).toBeNull()
    const gate = lazyGateFailure(state, { ...op, sheetId: 'sh1' } as WorkbookOperation)
    expect(gate?.reason).toContain('PivotTable reads its source data from "Data"')
    expect(gate?.messageKey).toBe('appPivotSourceStays')
    // without loaded definitions, or on another sheet, nothing is blocked
    expect(lazyGateFailure(lazyState(), { ...op, sheetId: 'sh1' } as WorkbookOperation)).toBeNull()
  })

  it('blocks merges on a pivot sheet regardless of the pivot region', () => {
    const error = lazyGateError(lazyState(), {
      op: 'merge_cells',
      sheetId: 'sh2',
      range: 'D8:E9',
    })
    expect(error).toContain('PivotTable')
  })

  it('blocks merges that overlap a table and names it for the ribbon', () => {
    const state = tableState()
    const gate = lazyGateFailure(state, { op: 'merge_cells', sheetId: 'sh1', range: 'B2:C3' })
    expect(gate?.reason).toContain('table "Form_Responses"')
    expect(gate?.messageKey).toBe('appMergeOverTable')
    // touching the table's last row/column still counts as inside
    expect(lazyGateError(state, { op: 'merge_cells', sheetId: 'sh1', range: 'D6:E7' })).toContain(
      'Form_Responses',
    )
    expect(lazyGateError(state, { op: 'merge_cells', sheetId: 'sh1', range: 'F8:G9' })).toBeNull()
    expect(lazyGateError(state, { op: 'merge_cells', sheetId: 'sh1', range: 'A7:D8' })).toBeNull()
    expect(lazyGateError(state, { op: 'unmerge_cells', sheetId: 'sh1', range: 'B2:C3' })).toBeNull()
  })

  it('checks file tables at their post-structural-edit coordinates', () => {
    const state = tableState()
    state.editJournal.structuralOps.set('sh1', [{ kind: 'insert-rows', index: 0, count: 2 }])
    // the table now sits on A3:D8: its old top rows are plain cells
    expect(lazyGateError(state, { op: 'merge_cells', sheetId: 'sh1', range: 'A1:D2' })).toBeNull()
    expect(lazyGateError(state, { op: 'merge_cells', sheetId: 'sh1', range: 'B7:C8' })).toContain(
      'Form_Responses',
    )
    expect(lazyGateError(state, { op: 'merge_cells', sheetId: 'sh1', range: 'A9:D9' })).toBeNull()
  })

  it('keeps rows inserted inside a table in the gate after the original lines are deleted', () => {
    const state = tableState()
    // insert 2 rows inside the table (rows 2-3), then delete the original rows
    // 2-5 that now sit at 4-7: the table survives on A1:D4 with the inserted rows
    state.editJournal.structuralOps.set('sh1', [
      { kind: 'insert-rows', index: 2, count: 2 },
      { kind: 'remove-rows', index: 4, count: 4 },
    ])
    expect(lazyGateError(state, { op: 'merge_cells', sheetId: 'sh1', range: 'B3:C4' })).toContain(
      'Form_Responses',
    )
    expect(lazyGateError(state, { op: 'merge_cells', sheetId: 'sh1', range: 'A5:D5' })).toBeNull()
  })

  it('blocks merges over a table added this session', () => {
    const state = lazyState({
      editJournal: {
        ...createEditJournal(),
        cells: new Map(),
        structuralOps: new Map(),
        sheets: { added: new Map(), removed: new Set() },
        visualAdds: [],
        pivotAdds: [],
        tableAdds: [
          {
            sheetId: 'sh1',
            name: 'Added1',
            area: { startRow: 0, endRow: 3, startColumn: 0, endColumn: 1 },
            columnNames: ['a', 'b'],
          },
        ],
      },
    })
    expect(lazyGateError(state, { op: 'merge_cells', sheetId: 'sh1', range: 'A1:B1' })).toContain(
      'Added1',
    )
    expect(lazyGateError(state, { op: 'merge_cells', sheetId: 'sh1', range: 'C1:D1' })).toBeNull()
  })

  it('blocks filter ops until the workbook is fully loaded', () => {
    const loading = lazyState({ flags: { preloadComplete: false } })
    expect(lazyGateError(loading, { op: 'set_filter', sheetId: 'sh1', range: 'A1:B5' })).toContain(
      'still loading',
    )
    const streamed = lazyState({ formulaMode: false, flags: { preloadComplete: false } })
    expect(lazyGateError(streamed, { op: 'clear_filter', sheetId: 'sh1' })).toContain(
      'fully-loaded mode',
    )
    expect(
      lazyGateError(lazyState(), {
        op: 'set_filter_criteria',
        sheetId: 'sh1',
        column: 'A',
        values: null,
      }),
    ).toBeNull()
  })

  it('blocks sort_range in value mode or while loading, as the ribbon does', () => {
    const sort = {
      op: 'sort_range',
      sheetId: 'sh1',
      range: 'A1:B5',
      byColumn: 'A',
      order: 'asc',
    } as const
    const streamed = lazyState({ formulaMode: false, flags: { preloadComplete: true } })
    const gate = lazyGateFailure(streamed, sort as WorkbookOperation)
    expect(gate?.reason).toContain('sort_range needs the whole workbook loaded')
    expect(gate?.messageKey).toBe('appFullLoadFilterTitle')
    const loading = lazyState({ flags: { preloadComplete: false } })
    expect(lazyGateError(loading, sort as WorkbookOperation)).toContain('sort_range')
    expect(lazyGateError(lazyState(), sort as WorkbookOperation)).toBeNull()
    const added = lazyState({ formulaMode: false })
    added.editJournal.sheets.added.set('sh1', { name: 'Sheet1' })
    expect(lazyGateError(added, sort as WorkbookOperation)).toBeNull()
  })

  it('blocks writes on a sheet whose XML is above the save-patch cap', () => {
    const state = lazyState({
      file: {
        sessionId: 'session-1',
        sheets: [
          {
            id: 'sh1',
            name: 'Huge',
            rowCount: 10,
            columnCount: 5,
            pivotRanges: [],
            sourceXmlBytes: 501 * 1024 * 1024,
          },
        ],
        visuals: [],
      },
    })
    const error = lazyGateError(state, { op: 'set_cell', sheetId: 'sh1', address: 'A1', value: 1 })
    expect(error).toContain('read-only')
    expect(error).toContain('500MB')
    // workbook.xml-only ops stay allowed
    expect(lazyGateError(state, { op: 'rename_sheet', sheetId: 'sh1', name: 'X' })).toBeNull()
    expect(
      lazyGateError(state, { op: 'set_sheet_hidden', sheetId: 'sh1', hidden: true }),
    ).toBeNull()
    // at/below the cap: no gate
    const under = lazyState()
    expect(
      lazyGateError(under, { op: 'set_cell', sheetId: 'sh1', address: 'A1', value: 1 }),
    ).toBeNull()
  })

  it('gates add_pivot on its output sheet, not its source', () => {
    const state = lazyState({
      file: {
        sessionId: 'session-1',
        sheets: [
          { id: 'small', name: 'Small', rowCount: 10, columnCount: 5, pivotRanges: [] },
          {
            id: 'huge',
            name: 'Huge',
            rowCount: 10,
            columnCount: 5,
            pivotRanges: [],
            sourceXmlBytes: 501 * 1024 * 1024,
          },
        ],
        visuals: [],
      },
    })
    const pivot = (sheetId: string, targetSheetId?: string): WorkbookOperation => ({
      op: 'add_pivot',
      sheetId,
      ...(targetSheetId === undefined ? {} : { targetSheetId }),
      sourceRange: 'A1:B5',
      targetCell: 'D1',
      rowFields: 'h',
      values: [{ field: 'h', agg: 'count' }],
    })
    // small source → oversized output: blocked
    expect(lazyGateError(state, pivot('small', 'huge'))).toContain('read-only')
    // oversized source read → small output: allowed
    expect(lazyGateError(state, pivot('huge', 'small'))).toBeNull()
    // default output = the source sheet
    expect(lazyGateError(state, pivot('huge'))).toContain('read-only')
  })

  it('allows filter ops on sheets added this session even while streaming', () => {
    const state = lazyState({
      formulaMode: false,
      flags: { preloadComplete: false },
      editJournal: {
        ...createEditJournal(),
        cells: new Map(),
        structuralOps: new Map(),
        sheets: { added: new Map([['new1', { name: 'New' }]]), removed: new Set() },
        visualAdds: [],
        pivotAdds: [],
        tableAdds: [],
      },
    })
    expect(lazyGateError(state, { op: 'set_filter', sheetId: 'new1', range: 'A1:B5' })).toBeNull()
  })

  it("lets a table's filter be set and cleared", () => {
    const state = lazyState({
      filterOrigins: new Map([
        [
          'sh1',
          { origin: 'table', range: { startRow: 0, endRow: 5, startColumn: 0, endColumn: 3 } },
        ],
      ]),
    })
    expect(
      lazyGateError(state, {
        op: 'set_filter_criteria',
        sheetId: 'sh1',
        column: 'A',
        values: ['x'],
      }),
    ).toBeNull()
    expect(lazyGateError(state, { op: 'clear_filter', sheetId: 'sh1' })).toBeNull()
  })

  it('blocks set_data_validation until the sheet is indexed', () => {
    const state = lazyState({ appliedDvSheets: new Set() })
    expect(
      lazyGateError(state, {
        op: 'set_data_validation',
        sheetId: 'sh1',
        range: 'A1:A5',
        validation: null,
      }),
    ).toContain('still being indexed')
    expect(
      lazyGateError(lazyState(), {
        op: 'set_data_validation',
        sheetId: 'sh1',
        range: 'A1:A5',
        validation: null,
      }),
    ).toBeNull()
  })

  it('blocks changes of conditional formats until the file has given its own', () => {
    const change = { op: 'clear_conditional_formats', sheetId: 'sh1' } as const
    expect(lazyGateError(lazyState({ appliedCfSheets: new Set() }), change)).toContain(
      'still being indexed',
    )
    expect(lazyGateError(lazyState(), change)).toBeNull()
  })
})

describe('proposeOperations: gate rejection (lazy workbook)', () => {
  function lazyContext(
    state: LazyWorkbookState,
    rawValues: (string | number | null)[][] = [[null]],
  ): PlanContext {
    const worksheets = new Map(
      state.file.sheets.map((sheet) => [
        sheet.id,
        {
          getSheetId: () => sheet.id,
          getSheetName: () => sheet.name,
          getMaxRows: () => sheet.rowCount,
          getMaxColumns: () => sheet.columnCount,
          getRange: () => ({
            getValue: () => null,
            getRawValue: () => null,
            getRawValues: () => rawValues,
            getFormula: () => '',
            getCellDatas: () => [[null]],
          }),
        },
      ]),
    )
    const workbook = {
      getActiveSheet: () => worksheets.get('sh1'),
      getSheetBySheetId: (id: string) => worksheets.get(id) ?? null,
    }
    return {
      adapterRef: { current: { getSnapshot: () => ({ revision: 0, sheets: [] }) } },
      univerRef: { current: { univerAPI: { getActiveWorkbook: () => workbook } } },
      lazyWorkbookRef: { current: state },
      lazyPreviewRef: { current: null },
      autoApplySafePlan: vi.fn().mockResolvedValue({ ok: true }),
    } as unknown as PlanContext
  }

  function propose(state: LazyWorkbookState, operation: WorkbookOperation) {
    return proposeOperations(lazyContext(state), [operation], 'test')
  }

  it('rejects structural ops on a pivot sheet at propose time', () => {
    const outcome = propose(lazyState(), { op: 'insert_rows', sheetId: 'sh2', row: 3, count: 1 })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('PivotTable')
  })

  it('rejects merge_cells on a pivot sheet at propose time', () => {
    const outcome = propose(lazyState(), { op: 'merge_cells', sheetId: 'sh2', range: 'D8:E9' })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('PivotTable')
  })

  it('rejects the whole merge-and-center batch when the merge overlaps a table', () => {
    const outcome = proposeOperations(
      lazyContext(tableState()),
      [
        { op: 'merge_cells', sheetId: 'sh1', range: 'B2:C3' },
        { op: 'format_range', sheetId: 'sh1', range: 'B2', format: { horizontalAlign: 'center' } },
      ],
      'test',
    )
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('Form_Responses')
  })

  it('rejects filter ops while the workbook is still loading', () => {
    const state = lazyState({ formulaMode: false, flags: { preloadComplete: false } })
    const outcome = propose(state, { op: 'set_filter', sheetId: 'sh1', range: 'A1:B5' })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('fully-loaded mode')
  })

  it('rejects set_data_validation while the sheet is still indexing', () => {
    const state = lazyState({ appliedDvSheets: new Set() })
    const outcome = propose(state, {
      op: 'set_data_validation',
      sheetId: 'sh1',
      range: 'A1:A5',
      validation: { kind: 'checkbox' },
    })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('still being indexed')
  })

  it('rejects a copy_range whose source an earlier cell write in the batch changes', () => {
    const outcome = proposeOperations(
      lazyContext(lazyState()),
      [
        { op: 'set_cell', sheetId: 'sh1', address: 'A2', value: 'New' },
        { op: 'copy_range', sheetId: 'sh1', source: 'A1:A3', target: 'C1' },
      ],
      'test',
    )
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toMatch(/reads A2.*separate batch/)
    const elsewhere = proposeOperations(
      lazyContext(lazyState()),
      [
        { op: 'set_cell', sheetId: 'sh1', address: 'B2', value: 'New' },
        { op: 'copy_range', sheetId: 'sh1', source: 'A1:A3', target: 'C1' },
      ],
      'test',
    )
    expect(elsewhere.ok).toBe(true)
  })

  it('rejects a find_replace over cells an earlier op in the batch writes', () => {
    const outcome = proposeOperations(
      lazyContext(lazyState()),
      [
        { op: 'find_replace', sheetId: 'sh1', range: 'A1', find: 'Old', replace: 'New' },
        { op: 'find_replace', sheetId: 'sh1', range: 'A1:B2', find: 'West', replace: 'East' },
      ],
      'test',
    )
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toMatch(/find_replace on A1:B2 overlaps.*find_replace/)
    for (const earlier of [
      { op: 'clear_range', sheetId: 'sh1', range: 'B2:B3' },
      { op: 'fill_range', sheetId: 'sh1', source: 'D1', target: 'B1:B2' },
      { op: 'copy_range', sheetId: 'sh1', source: 'D1:E2', target: 'B2' },
    ] as const) {
      const after = proposeOperations(
        lazyContext(lazyState()),
        [
          earlier,
          { op: 'find_replace', sheetId: 'sh1', range: 'A1:B2', find: 'West', replace: 'East' },
        ],
        'test',
      )
      expect(!after.ok && after.error).toMatch(
        new RegExp(`overlaps cells an earlier ${earlier.op}`),
      )
    }
    const afterSetCell = proposeOperations(
      lazyContext(lazyState()),
      [
        { op: 'set_cell', sheetId: 'sh1', address: 'B2', value: 'Old West' },
        { op: 'find_replace', sheetId: 'sh1', range: 'A1:B2', find: 'Old', replace: 'New' },
      ],
      'test',
    )
    expect(afterSetCell.ok).toBe(false)
    const disjoint = proposeOperations(
      lazyContext(lazyState()),
      [
        { op: 'find_replace', sheetId: 'sh1', range: 'A1', find: 'Old', replace: 'New' },
        { op: 'find_replace', sheetId: 'sh1', range: 'B1', find: 'West', replace: 'East' },
      ],
      'test',
    )
    expect(disjoint.ok).toBe(true)
  })

  const rewrites = {
    replace: { op: 'find_replace', sheetId: 'sh1', range: 'A1:B9', find: 'Old', replace: 'New' },
    sort: { op: 'sort_range', sheetId: 'sh1', range: 'A1:B9', byColumn: 'A', order: 'asc' },
    dedupe: { op: 'remove_duplicates', sheetId: 'sh1', range: 'A1:B9' },
  } as const
  it.each<[string, WorkbookOperation, WorkbookOperation]>([
    ['fill', { op: 'fill_range', sheetId: 'sh1', source: 'D1', target: 'A1:A5' }, rewrites.replace],
    ['copy', { op: 'copy_range', sheetId: 'sh1', source: 'D1:D5', target: 'B2' }, rewrites.replace],
    ['clear', { op: 'clear_range', sheetId: 'sh1', range: 'B3:C4' }, rewrites.replace],
    ['clear', { op: 'clear_range', sheetId: 'sh1', range: 'B3:C4' }, rewrites.sort],
    ['fill', { op: 'fill_range', sheetId: 'sh1', source: 'D1', target: 'A1:A5' }, rewrites.sort],
    ['write', { op: 'set_cell', sheetId: 'sh1', address: 'A2', value: 'x' }, rewrites.sort],
    ['write', { op: 'set_cell', sheetId: 'sh1', address: 'A2', value: 'x' }, rewrites.dedupe],
  ])('refuses to rewrite cells that an earlier %s of the batch changes', (_name, first, then) => {
    const both = proposeOperations(lazyContext(lazyState()), [first, then], 'test')
    expect(both).toMatchObject({ ok: false, error: expect.stringMatching(/separate batch/) })
    const apart = { ...then, range: 'D1:E9', ...('byColumn' in then && { byColumn: 'D' }) }
    const elsewhere = proposeOperations(
      lazyContext(lazyState()),
      [first, apart as WorkbookOperation],
      'test',
    )
    expect(elsewhere).toMatchObject({ ok: true })
  })

  it('refuses a find_replace where a move puts cells that the batch filled before', () => {
    const fill: WorkbookOperation = {
      op: 'fill_range',
      sheetId: 'sh1',
      source: 'E1',
      target: 'D1:D2',
    }
    const move: WorkbookOperation = {
      op: 'move_range',
      sheetId: 'sh1',
      source: 'D1:D2',
      target: 'A1',
    }
    expect(rewriteAfterWriteError([fill, move, rewrites.replace])).toMatch(/earlier fill_range/)
    expect(rewriteAfterWriteError([move, rewrites.replace])).toBeNull()
  })

  it('lets two bulk steps over the same cells run in order', () => {
    const range = 'A1:A5000'
    expect(
      rewriteAfterWriteError([
        { op: 'fill_range', sheetId: 'sh1', source: 'D1', target: range },
        { ...rewrites.replace, range },
      ]),
    ).toBeNull()
    expect(
      rewriteAfterWriteError([
        { op: 'set_cell', sheetId: 'sh1', address: 'A2', value: 'x' },
        { ...rewrites.sort, range },
      ]),
    ).toMatch(/separate batch/)
  })

  it('refuses a picture placed in a cell whose content the same batch writes', () => {
    const picture = {
      op: 'add_image',
      sheetId: 'sh1',
      path: 'a.png',
      anchorCell: 'B2',
      placement: 'inCell',
    } as const
    const replace = { ...rewrites.replace, range: 'B2:B4' }
    expect(rewriteAfterWriteError([picture, replace])).toMatch(/separate batch/)
    const cell = { op: 'set_cell', sheetId: 'sh1', address: 'B2', value: 9 } as const
    expect(rewriteAfterWriteError([cell, picture])).toMatch(/separate batch/)
    expect(rewriteAfterWriteError([cell, { ...picture, placement: undefined }])).toBeNull()
  })

  it('still proposes the same ops on non-gated sheets', () => {
    const outcome = propose(lazyState(), { op: 'insert_rows', sheetId: 'sh1', row: 2, count: 1 })
    expect(outcome.ok).toBe(true)
  })

  it('rejects a copy_range source beyond the source sheet grid at propose time', () => {
    // Source sh1 is 10×5, target sh3 is 100×26: A1:A20 fits the target but
    // reads source rows that do not exist. This used to fail only at apply
    // time (the target-bounds check cannot catch it).
    const state = lazyState({
      file: {
        sessionId: 'session-1',
        sheets: [
          {
            id: 'sh1',
            name: 'Data',
            rowCount: 10,
            columnCount: 5,
            pivotRanges: [],
            cellImages: [],
          },
          {
            id: 'sh3',
            name: 'Big',
            rowCount: 100,
            columnCount: 26,
            pivotRanges: [],
            cellImages: [],
          },
        ],
        visuals: [],
      },
    })
    const outcome = propose(state, {
      op: 'copy_range',
      sheetId: 'sh3',
      sourceSheetId: 'sh1',
      source: 'A1:A20',
      target: 'C1',
    })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('source range')
  })

  it('rejects duplicate_sheet at propose when the source has sheet-scoped defined names', () => {
    // The save clones the part and fails closed on these — without the
    // propose gate the tool reported success and only ⌘S failed.
    const state = lazyState({
      file: {
        sessionId: 'session-1',
        sheets: [
          { id: 'sh1', name: 'Data', rowCount: 10, columnCount: 5, pivotRanges: [] },
          { id: 'sh2', name: 'Other', rowCount: 10, columnCount: 5, pivotRanges: [] },
        ],
        visuals: [],
        definedNames: [{ name: 'LocalName', formula: 'Data!$A$1', sheetIndex: 0 }],
      },
    })
    const outcome = propose(state, { op: 'duplicate_sheet', sheetId: 'sh1' })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('sheet-scoped defined names')
    // scoped to a different sheet: duplicating this one stays allowed
    expect(propose(state, { op: 'duplicate_sheet', sheetId: 'sh2' }).ok).toBe(true)
  })

  it('accepts duplicate_sheet when only hidden/_xlnm names are scoped to the source', () => {
    // A filtered Excel sheet always carries a hidden _xlnm._FilterDatabase;
    // the save clones those onto the copy, so the sidecar does not flag them.
    const state = lazyState({
      file: {
        sessionId: 'session-1',
        sheets: [
          {
            id: 'sh1',
            name: 'Data',
            rowCount: 10,
            columnCount: 5,
            pivotRanges: [],
            hasScopedDefinedNames: false,
          },
        ],
        visuals: [],
        definedNames: [],
      },
    })
    expect(propose(state, { op: 'duplicate_sheet', sheetId: 'sh1' }).ok).toBe(true)
  })

  it('rejects duplicate_sheet via the sidecar flag for a modeled name the scan misses', () => {
    // An empty visible scoped name never reaches file.definedNames; the
    // sidecar flag matches the save-side check exactly.
    const state = lazyState({
      file: {
        sessionId: 'session-1',
        sheets: [
          {
            id: 'sh1',
            name: 'Data',
            rowCount: 10,
            columnCount: 5,
            pivotRanges: [],
            hasScopedDefinedNames: true,
          },
        ],
        visuals: [],
        definedNames: [],
      },
    })
    const outcome = propose(state, { op: 'duplicate_sheet', sheetId: 'sh1' })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('sheet-scoped defined names')
  })

  it('accepts a copy_range whose source fits the source sheet grid', () => {
    const outcome = propose(lazyState(), {
      op: 'copy_range',
      sheetId: 'sh1',
      source: 'A1:A5',
      target: 'C1',
    })
    expect(outcome.ok).toBe(true)
  })

  it('allows add_chart over data an earlier fill in the same batch writes', () => {
    // fill/copy run in the same apply lane before the chart; the pre-apply
    // grid cannot show their data, so the numeric probe is skipped.
    const ctx = lazyContext(lazyState())
    const read = vi.spyOn(
      ctx.univerRef.current!.univerAPI.getActiveWorkbook()!.getActiveSheet(),
      'getRange',
    )
    const outcome = proposeOperations(
      ctx,
      [
        { op: 'set_cell', sheetId: 'sh1', address: 'A1', value: 7 },
        { op: 'fill_range', sheetId: 'sh1', source: 'A1:A1', target: 'A1:B3' },
        { op: 'add_chart', sheetId: 'sh1', chartType: 'column', dataRange: 'A1:B3' },
      ],
      'test',
    )
    expect(outcome.ok).toBe(true)
    expect(read).not.toHaveBeenCalledWith('A1:B3')
  })

  it('rejects add_chart over set_range data from the same batch', () => {
    // cell changes apply AFTER the visual lane — the chart would read an
    // empty grid, so this stays rejected with split-batch guidance.
    const outcome = proposeOperations(
      lazyContext(lazyState()),
      [
        {
          op: 'set_range',
          sheetId: 'sh1',
          range: 'A1:B3',
          values: [
            ['a', 1],
            ['b', 2],
            ['c', 3],
          ],
        },
        { op: 'add_chart', sheetId: 'sh1', chartType: 'column', dataRange: 'A1:B3' },
      ],
      'test',
    )
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('next')
  })

  it('accepts add_chart when only the mixed first column holds the numbers', () => {
    // Numbered-list layouts: the numeric probe used to hand the only numeric
    // column to the category axis and reject loaded, chartable data.
    const outcome = proposeOperations(
      lazyContext(lazyState(), [
        ['Checklist', null],
        ['No.', 'Task'],
        [1, 'alpha'],
        [2, 'beta'],
        [3, 'gamma'],
      ]),
      [{ op: 'add_chart', sheetId: 'sh1', chartType: 'line', dataRange: 'A1:B5' }],
      'test',
    )
    expect(outcome.ok).toBe(true)
  })

  it('rejects add_chart when nothing in the batch writes its empty range', () => {
    const outcome = propose(lazyState(), {
      op: 'add_chart',
      sheetId: 'sh1',
      chartType: 'column',
      dataRange: 'A1:B3',
    })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('numeric column')
  })
})

describe('proposeOperations: structural anchor bounds (10 rows × 5 columns grid)', () => {
  // Out-of-bounds anchors used to flow through to Univer, whose permission
  // interceptor rejects them AFTER the plan is accepted: the command silently
  // no-ops and the grid pops a misleading "range is protected" dialog.
  function lazyContext(state: LazyWorkbookState): PlanContext {
    const worksheets = new Map(
      state.file.sheets.map((sheet) => [
        sheet.id,
        {
          getSheetId: () => sheet.id,
          getSheetName: () => sheet.name,
          getMaxRows: () => sheet.rowCount,
          getMaxColumns: () => sheet.columnCount,
          getRange: () => ({
            getValue: () => null,
            getRawValue: () => null,
            getRawValues: () => [[null]],
            getFormula: () => '',
            getCellDatas: () => [[null]],
          }),
        },
      ]),
    )
    const workbook = {
      getActiveSheet: () => worksheets.get('sh1'),
      getSheetBySheetId: (id: string) => worksheets.get(id) ?? null,
    }
    return {
      adapterRef: { current: { getSnapshot: () => ({ revision: 0, sheets: [] }) } },
      univerRef: { current: { univerAPI: { getActiveWorkbook: () => workbook } } },
      lazyWorkbookRef: { current: state },
      lazyPreviewRef: { current: null },
      autoApplySafePlan: vi.fn().mockResolvedValue({ ok: true }),
    } as unknown as PlanContext
  }

  function propose(operation: WorkbookOperation) {
    return proposeOperations(lazyContext(lazyState()), [operation], 'test')
  }

  it('rejects insert_cols anchored beyond the last grid column', () => {
    const outcome = propose({ op: 'insert_cols', sheetId: 'sh1', column: 'F', count: 1 })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) {
      expect(outcome.error).toContain('beyond the sheet grid')
      expect(outcome.error).toContain('insert before the last column E')
    }
  })

  it('accepts insert_cols before the last column', () => {
    expect(propose({ op: 'insert_cols', sheetId: 'sh1', column: 'E', count: 1 }).ok).toBe(true)
  })

  it('rejects insert_rows anchored beyond the last grid row', () => {
    const outcome = propose({ op: 'insert_rows', sheetId: 'sh1', row: 11, count: 1 })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('beyond the sheet grid')
    expect(propose({ op: 'insert_rows', sheetId: 'sh1', row: 10, count: 1 }).ok).toBe(true)
  })

  it('rejects delete_cols spans that run past the last column', () => {
    const outcome = propose({ op: 'delete_cols', sheetId: 'sh1', column: 'D', count: 3 })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('extend beyond the sheet grid')
    expect(propose({ op: 'delete_cols', sheetId: 'sh1', column: 'D', count: 2 }).ok).toBe(true)
  })

  it('rejects delete_rows spans that run past the last row', () => {
    const outcome = propose({ op: 'delete_rows', sheetId: 'sh1', row: 9, count: 3 })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.error).toContain('extend beyond the sheet grid')
    expect(propose({ op: 'delete_rows', sheetId: 'sh1', row: 9, count: 2 }).ok).toBe(true)
  })
})
