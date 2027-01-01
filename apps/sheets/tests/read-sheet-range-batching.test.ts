// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { createEditJournal } from '../src/renderer/edit-journal'
import { pushOperation } from '../src/renderer/edit-journal-moves'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { readSheetRangeMapped } from '../src/renderer/univer-sync'
import { loadFrozenStrips } from '../src/renderer/univer-sync/range-loading'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

type RangeCall = { sessionId: string; sheetId: string; range: Record<string, number> }

const readWorkbookRange = vi.fn(async (call: RangeCall) => ({
  cells: [],
  rows: [],
  merges: [],
  hyperlinks: [],
  conditionalRules: [],
  dataValidations: [],
  indexedThroughRow: call.range.endRow,
}))

function state(): LazyWorkbookState {
  return {
    file: { sessionId: 'session-1', sheets: [] },
    generation: 1,
    loadedRanges: new Map(),
    loadingKeys: new Map(),
    retryTimers: new Map(),
    appliedMerges: new Map(),
    appliedRowKeys: new Map(),
    sheetProtections: new Map(),
    sheetPageBreaks: new Map(),
    sheetProtectedRanges: new Map(),
    uninstalledDefinedNames: new Set(),
    appliedCfSheets: new Map(),
    appliedFilterSheets: new Set(),
    appliedDvSheets: new Set(),
    decorationsPendingSheets: new Set(),
    hyperlinkTargets: new Map(),
    frozenStripKeys: new Map(),
    filterOrigins: new Map(),
    showFormulaSheets: new Set(),
    formulaMode: false,
    editJournal: { ...createEditJournal(), cells: new Map(), structuralOps: new Map() },
    flags: { preloadComplete: false },
    closure: { status: 'idle', pinned: new Map() },
    formulaText: new Map(),
    cachedFormulaValues: new Map(),
    pivotDefinitions: new Map(),
    outline: new Map(),
    recalc: {
      timer: null,
      generation: 0,
      failures: 0,
      formulaCells: new Map(),
      overlay: new Map(),
    },
  } as unknown as LazyWorkbookState
}

const sheetMeta = {
  id: 's1',
  name: 'Sheet1',
  rowCount: 100_000,
  columnCount: 200,
} as unknown as LazyWorkbookState['file']['sheets'][number]

describe('readSheetRangeMapped: over-cap reads are row-batched', () => {
  beforeEach(() => {
    readWorkbookRange.mockClear()
    vi.stubGlobal('window', { desktopApi: { readWorkbookRange } })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('splits a range that would exceed the sidecar cell budget', async () => {
    // 200 columns x 1500 rows = 300,000 cells; batches of floor(90_000/200)=450 rows.
    const result = await readSheetRangeMapped(
      state(),
      's1',
      { startRow: 0, endRow: 1_499, startColumn: 0, endColumn: 199 },
      sheetMeta,
    )
    expect(readWorkbookRange).toHaveBeenCalledTimes(4)
    const calls = readWorkbookRange.mock.calls.map(([call]) => call.range)
    expect(calls[0]).toMatchObject({ startRow: 0, endRow: 449 })
    expect(calls[1]).toMatchObject({ startRow: 450, endRow: 899 })
    expect(calls[2]).toMatchObject({ startRow: 900, endRow: 1_349 })
    expect(calls[3]).toMatchObject({ startRow: 1_350, endRow: 1_499 })
    expect(result?.fileEndRow).toBe(1_499)
    expect(result?.indexedThroughScreen).toBe(1_499)
  })

  it('stops early when indexing lags behind a batch', async () => {
    readWorkbookRange.mockImplementationOnce(async () => ({
      cells: [],
      rows: [],
      merges: [],
      hyperlinks: [],
      conditionalRules: [],
      dataValidations: [],
      // Indexing only reached row 20 of the requested 0..89 — later batches
      // cannot have data yet, so the read must not continue past this one.
      indexedThroughRow: 20,
    }))
    const result = await readSheetRangeMapped(
      state(),
      's1',
      { startRow: 0, endRow: 299, startColumn: 0, endColumn: 199 },
      sheetMeta,
    )
    expect(readWorkbookRange).toHaveBeenCalledTimes(1)
    expect(result?.indexedThroughScreen).toBe(20)
  })

  it('reads again when cells moved while the sidecar read', async () => {
    const lazy = state()
    lazy.file = { ...lazy.file, sheets: [sheetMeta] }
    const cells = [{ row: 2, column: 3, value: 'D3' }]
    const answer = { cells, rows: [], merges: [], hyperlinks: [], indexedThroughRow: 9 }
    let asked = 0
    const readWorkbookRange = async () => {
      const area = { startRow: 2, endRow: 2, startColumn: 1, endColumn: 1 }
      if ((asked += 1) === 1)
        pushOperation(lazy.editJournal, 's1', { kind: 'delete-cells', axis: 'column', area })
      return answer
    }
    vi.stubGlobal('window', { desktopApi: { readWorkbookRange } })
    const range = { startRow: 0, endRow: 9, startColumn: 0, endColumn: 9 }
    const read = await readSheetRangeMapped(lazy, 's1', range, sheetMeta)
    expect(read?.screen.cells).toEqual([{ row: 2, column: 2, value: 'D3' }])
  })

  it('a view far from the frozen panes reads the part of each that it shows', async () => {
    const worksheet = { getSheetId: () => 's1' } as never
    const read = async (
      startRow: number,
      startColumn: number,
      freeze = { frozenRows: 1, frozenColumns: 2 },
    ) => {
      const sheet = { ...sheetMeta, freeze }
      // nothing indexed yet, so that nothing is drawn
      const readWorkbookRange = vi.fn(async (_: RangeCall) => ({ indexedThroughRow: null }))
      vi.stubGlobal('window', { desktopApi: { readWorkbookRange } })
      const view = { startRow, endRow: startRow + 9, startColumn, endColumn: startColumn + 4 }
      await loadFrozenStrips({} as never, { current: state() }, worksheet, sheet, view)
      return readWorkbookRange.mock.calls.map(([{ range }]) => [
        range.startRow,
        range.endRow,
        range.startColumn,
        range.endColumn,
      ])
    }
    expect(await read(919, 51)).toEqual([
      [919, 928, 0, 1],
      [0, 0, 51, 55],
      [0, 0, 0, 1],
    ])
    expect(await read(919, 0)).toEqual([[0, 0, 0, 4]])
    expect(await read(0, 0)).toEqual([])
    // the rows read ahead of the view begin inside the frozen ones
    expect(await read(1, 0, { frozenRows: 2, frozenColumns: 0 })).toEqual([[0, 0, 0, 4]])
    expect(await read(919, 51, { frozenRows: 0, frozenColumns: 9 })).toEqual([[919, 928, 0, 8]])
  })

  it('keeps small ranges on a single request', async () => {
    const result = await readSheetRangeMapped(
      state(),
      's1',
      { startRow: 5, endRow: 20, startColumn: 0, endColumn: 9 },
      sheetMeta,
    )
    expect(readWorkbookRange).toHaveBeenCalledTimes(1)
    expect(readWorkbookRange.mock.calls[0]?.[0]?.range).toMatchObject({
      startRow: 5,
      endRow: 20,
      startColumn: 0,
      endColumn: 9,
    })
    expect(result?.indexedThroughScreen).toBe(20)
  })
})
