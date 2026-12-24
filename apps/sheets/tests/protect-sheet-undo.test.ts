// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'

import { sheetProtectionWrite } from '@gladoffice/xlsx-gateway/glad/sheet-protection-wish'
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

function fixture(file: { protected: boolean; hasPassword: boolean }) {
  const state = {
    formulaMode: true,
    flags: { preloadComplete: true },
    file: { sheets: [{ id: 's1', name: 'Data', rowCount: 10, columnCount: 5, pivotRanges: [] }] },
    sheetProtections: new Map([['s1', file]]),
    editJournal: createEditJournal(),
  } as unknown as LazyWorkbookState
  const run = {
    ctx: { runtime: {}, state, lazyWorkbookRef: { current: state } },
    markApplied: () => {},
    notices: [],
  } as unknown as OpRun
  return { state, run }
}

describe('protect_sheet undo', () => {
  it('pushes an undo step that restores the journal entry', async () => {
    const { state, run } = fixture({ protected: false, hasPassword: false })
    await executeOp({ op: 'protect_sheet', sheetId: 's1', protected: true }, run)
    expect(state.editJournal.sheetProtection.get('s1')).toBe(true)
    const step = vi.mocked(pushVisualUndo).mock.calls.at(-1)?.[1]
    expect(step).toBeDefined()
    step?.undo()
    expect(state.editJournal.sheetProtection.has('s1')).toBe(false)
    step?.redo()
    expect(state.editJournal.sheetProtection.get('s1')).toBe(true)
  })

  it('allow is recorded for the save and undone', async () => {
    const { state, run } = fixture({ protected: true, hasPassword: false })
    const op = { op: 'protect_sheet', sheetId: 's1', protected: true } as const
    await executeOp({ ...op, allow: { sort: true } }, run)
    const wish = { sort: true }
    expect(state.editJournal.sheetProtection.get('s1')).toEqual(wish)
    vi.mocked(pushVisualUndo).mock.calls.at(-1)?.[1].undo()
    expect(state.editJournal.sheetProtection.has('s1')).toBe(false)
    vi.mocked(pushVisualUndo).mock.calls.at(-1)?.[1].redo()
    await executeOp(op, run)
    expect(state.editJournal.sheetProtection.get('s1')).toEqual(wish)
    expect(sheetProtectionWrite(wish)).toEqual({ protected: true, allow: wish })
    await expect(
      executeOp({ ...op, protected: false, allow: { sort: true } }, run),
    ).rejects.toThrow('allow')
  })

  it('a sheet with a password keeps its protection and permissions', async () => {
    const { state, run } = fixture({ protected: true, hasPassword: true })
    const op = { op: 'protect_sheet', sheetId: 's1' } as const
    for (const change of [{ protected: false }, { protected: true, allow: { sort: true } }]) {
      await expect(executeOp({ ...op, ...change }, run)).rejects.toThrow(
        'protected with a password',
      )
    }
    expect(state.editJournal.sheetProtection.size).toBe(0)
  })
})
