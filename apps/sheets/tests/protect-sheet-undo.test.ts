// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'

import { createEditJournal } from '../src/renderer/edit-journal'
import { executeOp } from '../src/renderer/op-executor/execute-op'
import { pushVisualUndo } from '../src/renderer/univer-sync'
import type { OpRun } from '../src/renderer/op-executor/types'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

/// Undo run and a failed batch's rollback both replay the batch's undo
/// steps; protect_sheet changes the save journal, so it needs one too.

vi.mock('../src/renderer/univer-sync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/renderer/univer-sync')>()),
  pushVisualUndo: vi.fn(),
}))

describe('protect_sheet undo', () => {
  it('pushes an undo step that restores the journal entry', async () => {
    const state = {
      formulaMode: true,
      flags: { preloadComplete: true },
      file: { sheets: [{ id: 's1', name: 'Data', rowCount: 10, columnCount: 5, pivotRanges: [] }] },
      sheetProtections: new Map([['s1', { protected: false }]]),
      editJournal: createEditJournal(),
    } as unknown as LazyWorkbookState
    const setPendingEdits = vi.fn()
    const run = {
      ctx: { runtime: {}, state, lazyWorkbookRef: { current: state }, setPendingEdits },
      markApplied: () => {},
      notices: [],
    } as unknown as OpRun
    await executeOp({ op: 'protect_sheet', sheetId: 's1', protected: true }, run)
    expect(state.editJournal.sheetProtection.get('s1')).toBe(true)
    const step = vi.mocked(pushVisualUndo).mock.calls.at(-1)?.[1]
    expect(step).toBeDefined()
    step?.undo()
    expect(state.editJournal.sheetProtection.has('s1')).toBe(false)
    step?.redo()
    expect(state.editJournal.sheetProtection.get('s1')).toBe(true)
    expect(setPendingEdits).toHaveBeenCalled()
  })
})
