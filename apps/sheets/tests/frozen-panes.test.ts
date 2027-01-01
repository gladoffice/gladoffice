// SPDX-License-Identifier: Apache-2.0
// The frozen panes beside a view far from them (docs/spec/editors/spreadsheet.md, Open where the
// file was saved).
import { createEditJournal } from '../src/renderer/edit-journal'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadFrozenStrips } from '../src/renderer/univer-sync/range-loading'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

const { formatWindow } = vi.hoisted(() => ({ formatWindow: vi.fn() }))
vi.mock('../src/renderer/cf-formula-fold', async (original) => ({
  ...(await original<object>()),
  notifyCfStreamWindow: formatWindow,
}))

interface Area {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}

const SHEET = {
  id: 's1',
  name: 'Sheet1',
  rowCount: 40_000,
  columnCount: 200,
  tables: [],
  pivotTables: [],
  columnWidths: [],
  freeze: { frozenRows: 2, frozenColumns: 0 },
}
const HEADING = { startRow: 1, endRow: 1, startColumn: 51, endColumn: 54 }
const VIEW = { startRow: 919, endRow: 1079, startColumn: 43, endColumn: 70 }

let reads: Area[]
let merged: number[][]
let indexed: boolean
let state: LazyWorkbookState
const syncExecuteCommand = vi.fn()

const worksheet = {
  getSheetId: () => 's1',
  getSheet: () => ({
    getSheetId: () => 's1',
    getUnitId: () => 'book',
    getColumnCount: () => 200,
    getCellRaw: () => null,
    getRowManager: () => ({ getRow: () => undefined }),
  }),
  getRange: (...at: number[]) => ({
    setValues: () => undefined,
    merge: () => merged.push(at),
  }),
}
const runtime = { univerAPI: { syncExecuteCommand, getActiveWorkbook: () => null } }

const load = () =>
  loadFrozenStrips(runtime as never, { current: state }, worksheet as never, SHEET as never, VIEW)

beforeEach(() => {
  reads = []
  merged = []
  indexed = true
  formatWindow.mockClear()
  syncExecuteCommand.mockClear()
  const readWorkbookRange = async ({ range }: { range: Area }) => {
    reads.push(range)
    return {
      cells: [{ row: 1, column: 51, value: 'Heading', formula: 'A1' }],
      rows: [{ row: 0, hidden: true }],
      // the merges come at the end of the sheet's part
      merges: indexed ? [HEADING] : [],
      hyperlinks: [],
      indexedThroughRow: range.endRow,
      indexingComplete: indexed,
    }
  }
  vi.stubGlobal('window', { desktopApi: { readWorkbookRange } })
  state = {
    file: { sessionId: 'session-1', sha256: 'x', styles: [], sheets: [SHEET] },
    appliedMerges: new Map(),
    appliedRowKeys: new Map(),
    rowColStyleKeys: new Map(),
    decorationsPendingSheets: new Set(),
    hyperlinkTargets: new Map(),
    hiddenFileRows: new Map(),
    hiddenRowsCoveredThrough: new Map(),
    restoredFilterSpans: new Map(),
    frozenStripKeys: new Map(),
    formulaMode: false,
    formulaText: new Map(),
    editJournal: { ...createEditJournal(), structuralOps: new Map(), cells: new Map() },
    closure: { pinned: new Map() },
    recalc: { overlay: new Map() },
    flags: { preloadComplete: false },
  } as unknown as LazyWorkbookState
})
afterEach(() => vi.unstubAllGlobals())

it('frozen rows far from the view keep their merges, their hidden rows and their formulas', async () => {
  await load()
  expect(merged).toEqual([[1, 51, 1, 4]])
  expect(syncExecuteCommand).toHaveBeenCalledWith(
    'sheet.mutation.set-row-hidden',
    expect.objectContaining({ ranges: [expect.objectContaining({ startRow: 0, endRow: 0 })] }),
  )
  expect(state.formulaText.get('s1')?.get('1:51')).toBe('A1')
})

it('reading the frozen rows leaves the conditional formats with the rows in view', async () => {
  await load()
  expect(reads).toHaveLength(1)
  expect(formatWindow).not.toHaveBeenCalled()
})

it('frozen rows read while the sheet is indexed are read once more after it, for the merges', async () => {
  indexed = false
  state.decorationsPendingSheets.add('s1')
  await load()
  await load()
  expect([reads.length, merged.length]).toEqual([1, 0])
  indexed = true
  state.decorationsPendingSheets.delete('s1')
  await load()
  await load()
  expect([reads.length, merged.length]).toEqual([2, 1])
})
