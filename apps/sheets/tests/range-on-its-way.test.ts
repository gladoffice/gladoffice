// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, A document still opening: a range read already on its way.
import { createEditJournal } from '../src/renderer/edit-journal'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
import {
  clearLazyState,
  ensureLazyRangeLoaded,
  loadVisibleRange,
} from '../src/renderer/univer-sync'

// filters and rules need a live Univer
vi.mock('../src/renderer/univer-sync/decorations', () => ({ installDecorations: async () => {} }))

type Read = { resolve(result: unknown): void; reject(error: Error): void }
let reads: Read[]
let state: LazyWorkbookState
let ref: { current: LazyWorkbookState | null }
const setMessage = vi.fn()
const RANGE = { startRow: 0, endRow: 9, startColumn: 0, endColumn: 4 }
const EMPTY = {
  cells: [],
  rows: [],
  merges: [],
  hyperlinks: [],
  conditionalRules: [],
  autoFilter: null,
  autoFilterColumns: [],
  dataValidations: [],
  protectedRanges: [],
  rowBreaks: [],
  colBreaks: [],
  indexedThroughRow: 9,
  indexingComplete: true,
}

const worksheet = {
  getSheetId: () => 'sheet-1',
  getVisibleRange: () => RANGE,
  getSheet: () => ({ getRowManager: () => ({ getRow: () => undefined }) }),
  getRange: () => ({ setValues: () => undefined }),
}
const runtime = { univerAPI: { getActiveWorkbook: () => null } }

const load = (wait: boolean) =>
  loadVisibleRange(runtime as never, ref, worksheet as never, setMessage, undefined, wait)
/** Whether the promise has settled once everything already due has run. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false
  void promise.then(() => (done = true))
  await new Promise((resolve) => setTimeout(resolve, 0))
  return done
}

beforeEach(() => {
  reads = []
  setMessage.mockClear()
  vi.stubGlobal('window', {
    desktopApi: {
      readWorkbookRange: () =>
        new Promise((resolve, reject) => {
          reads.push({ resolve, reject })
        }),
    },
  })
  state = {
    file: {
      sessionId: 'session-1',
      sha256: 'x',
      name: 'Book',
      styles: [],
      sheets: [
        {
          id: 'sheet-1',
          name: 'Sheet1',
          rowCount: 10,
          columnCount: 5,
          tables: [],
          pivotTables: [],
          columnWidths: [],
          freeze: null,
        },
      ],
    },
    loadedRanges: new Map(),
    loadingKeys: new Map(),
    retryTimers: new Map(),
    appliedMerges: new Map(),
    appliedRowKeys: new Map(),
    measuredWrapRows: new Map(),
    rowColStyleKeys: new Map(),
    sheetProtections: new Map(),
    sheetPageBreaks: new Map(),
    sheetFilePageSetups: new Map(),
    sheetProtectedRanges: new Map(),
    appliedCfSheets: new Map(),
    appliedFilterSheets: new Set(),
    appliedDvSheets: new Set(),
    decorationsPendingSheets: new Set(),
    hyperlinkTargets: new Map(),
    hiddenFileRows: new Map(),
    hiddenRowsCoveredThrough: new Map(),
    outline: new Map(),
    formulaMode: true,
    formulaText: new Map(),
    cachedFormulaValues: new Map(),
    editJournal: { ...createEditJournal(), structuralOps: new Map(), cells: new Map() },
    closure: { status: 'idle', pinned: new Map() },
    recalc: { overlay: new Map(), follow: new Map() },
    flags: { preloadComplete: false, preloadRunning: false },
  } as unknown as LazyWorkbookState
  ref = { current: state }
})
afterEach(() => vi.unstubAllGlobals())

it('the opening waits for the read a scroll has on its way; another scroll does not', async () => {
  const first = load(false)
  const opening = load(true)
  expect(await settled(load(false))).toBe(true)
  expect(await settled(opening)).toBe(false)
  reads[0]!.resolve(EMPTY)
  await Promise.all([first, opening])
  expect(state.loadedRanges.get('sheet-1')).toEqual(RANGE)
  expect(reads).toHaveLength(1)
})

it('a read that ends after the full load leaves the status line to it', async () => {
  const active = { getActiveWorkbook: () => ({ getActiveSheet: () => worksheet }) }
  const shown = { univerAPI: active } as never
  const scroll = () => loadVisibleRange(shown, ref, worksheet as never, setMessage)
  const early = scroll()
  reads[0]!.resolve(EMPTY)
  await early
  expect(setMessage.mock.calls).toEqual([['Streaming Book: 10 rows available.']])

  setMessage.mockClear()
  state.loadedRanges.clear()
  const late = scroll()
  state.flags.preloadComplete = true
  reads[1]!.resolve(EMPTY)
  await late
  expect(setMessage).not.toHaveBeenCalled()
})

it('a failed read ends the wait', async () => {
  void load(false)
  const opening = load(true)
  expect(await settled(opening)).toBe(false)
  reads[0]!.reject(new Error('gone'))
  await opening
  expect(reads).toHaveLength(1)
})

it('closing the workbook ends the wait for a read that never comes back', async () => {
  void load(false)
  const opening = load(true)
  const asked = ensureLazyRangeLoaded(runtime as never, ref, worksheet as never, RANGE, setMessage)
  expect(await settled(opening)).toBe(false)
  ref.current = null
  clearLazyState(state)
  await opening
  expect(await asked).toBe(false)
  expect(reads).toHaveLength(1)
})

it('an assistant’s read of a range on its way is answered, and asks again if that read fails', async () => {
  const ask = () =>
    ensureLazyRangeLoaded(runtime as never, ref, worksheet as never, RANGE, setMessage)
  void load(false)
  const asked = ask()
  expect(await settled(asked)).toBe(false)
  reads[0]!.reject(new Error('gone'))
  await vi.waitFor(() => expect(reads).toHaveLength(2))
  reads[1]!.resolve(EMPTY)
  expect(await asked).toBe(true)
})
