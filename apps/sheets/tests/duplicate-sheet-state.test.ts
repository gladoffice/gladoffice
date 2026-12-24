// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { FileFormat } from '../src/renderer/format-rules'

import { createEditJournal } from '../src/renderer/edit-journal'
import { inheritDuplicateFileState, type LazyWorkbookState } from '../src/renderer/univer-state'

function emptyState(): LazyWorkbookState {
  return {
    editJournal: createEditJournal(),
    sheetProtections: new Map(),
    sheetPageBreaks: new Map(),
    sheetFilePageSetups: new Map(),
    sheetProtectedRanges: new Map(),
    filterOrigins: new Map(),
    restoredFilterSpans: new Map(),
    showFormulaSheets: new Set(),
    appliedCfSheets: new Map(),
    appliedFilterSheets: new Set(),
    appliedDvSheets: new Set(),
  } as unknown as LazyWorkbookState
}

describe('inheritDuplicateFileState', () => {
  it("gives the copy its source's file-side sheet state", () => {
    const state = emptyState()
    const range = { startRow: 0, endRow: 9, startColumn: 0, endColumn: 3 }
    state.sheetProtections.set('sheet-1', { protected: true, hasPassword: false })
    state.sheetPageBreaks.set('sheet-1', { rowBreaks: [5], colBreaks: [] })
    state.sheetFilePageSetups.set('sheet-1', { orientation: 'landscape' } as never)
    state.sheetProtectedRanges.set('sheet-1', [{ name: 'A', sqref: 'A1:B2', hasPassword: false }])
    state.filterOrigins.set('sheet-1', { origin: 'worksheet', range })
    state.restoredFilterSpans.set('sheet-1', { startRow: 1, endRow: 9 })
    state.showFormulaSheets.add('sheet-1')
    const format = { n: 0, type: 'expression', priority: 1, dxfId: 0 } as FileFormat
    state.appliedCfSheets.set('sheet-1', [format])
    state.appliedFilterSheets.add('sheet-1')
    state.appliedDvSheets.add('sheet-1')

    inheritDuplicateFileState(state, 'u-copy', 'sheet-1')

    expect(state.sheetProtections.get('u-copy')).toEqual({ protected: true, hasPassword: false })
    expect(state.sheetPageBreaks.get('u-copy')).toEqual({ rowBreaks: [5], colBreaks: [] })
    expect(state.sheetFilePageSetups.get('u-copy')).toEqual({ orientation: 'landscape' })
    expect(state.sheetProtectedRanges.get('u-copy')).toEqual([
      { name: 'A', sqref: 'A1:B2', hasPassword: false },
    ])
    expect(state.filterOrigins.get('u-copy')).toEqual({ origin: 'worksheet', range })
    expect(state.restoredFilterSpans.get('u-copy')).toEqual({ startRow: 1, endRow: 9 })
    expect(state.showFormulaSheets.has('u-copy')).toBe(true)
    expect(state.appliedCfSheets.get('u-copy')).toEqual([format])
    expect(state.appliedFilterSheets.has('u-copy')).toBe(true)
    expect(state.appliedDvSheets.has('u-copy')).toBe(true)

    // Later edits to the source's live sets must not reach the copy.
    state.sheetProtectedRanges.get('sheet-1')?.push({ name: 'B', sqref: 'C1', hasPassword: false })
    state.sheetPageBreaks.get('sheet-1')?.rowBreaks.push(8)
    state.appliedCfSheets.get('sheet-1')?.push(format)
    expect(state.appliedCfSheets.get('u-copy')).toHaveLength(1)
    expect(state.sheetProtectedRanges.get('u-copy')).toHaveLength(1)
    expect(state.sheetPageBreaks.get('u-copy')?.rowBreaks).toEqual([5])
  })

  it('leaves the copy unknown where the source is still unknown', () => {
    const state = emptyState()
    inheritDuplicateFileState(state, 'u-copy', 'sheet-1')
    expect(state.sheetProtections.has('u-copy')).toBe(false)
    expect(state.sheetPageBreaks.has('u-copy')).toBe(false)
    expect(state.sheetProtectedRanges.has('u-copy')).toBe(false)
    expect(state.filterOrigins.has('u-copy')).toBe(false)
    expect(state.showFormulaSheets.has('u-copy')).toBe(false)
    expect(state.appliedCfSheets.has('u-copy')).toBe(false)
  })
})
