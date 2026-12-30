// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { AddRangeThemeMutation, RemoveRangeThemeMutation } from '@univerjs/sheets'
import { SetSheetTableMutation } from '@univerjs/sheets-table'
import { describe, expect, it } from 'vitest'

import {
  dropLoadArtifacts,
  isLoadArtifact,
  type UndoItem,
} from '../src/renderer/load-undo-artifacts'
import type { UniverRuntime } from '../src/renderer/univer-state'

const UNIT = 'file-sha'

function cellItem(value: unknown): UndoItem {
  return {
    unitID: UNIT,
    undoMutations: [
      { id: 'sheet.mutation.set-range-values', params: { unitId: UNIT, cellValue: value } },
    ],
    redoMutations: [
      { id: 'sheet.mutation.set-range-values', params: { unitId: UNIT, cellValue: value } },
    ],
  }
}

function tableArtifact(): UndoItem {
  return {
    unitID: UNIT,
    undoMutations: [{ id: 'sheet.mutation.delete-table', params: { unitId: UNIT } }],
    redoMutations: [{ id: 'sheet.mutation.add-table', params: { unitId: UNIT } }],
  }
}

function fakeService(undo: UndoItem[], redo: UndoItem[] = []) {
  const service = {
    _undoStacks: new Map([[UNIT, undo]]),
    _redoStacks: new Map([[UNIT, redo]]),
    cleared: [] as string[],
    pushed: [] as unknown[],
    failPush: false,
    _updateStatus() {},
    clearUndoRedo(unitId: string) {
      service.cleared.push(unitId)
      service._undoStacks.set(unitId, [])
      service._redoStacks.get(unitId)?.splice(0)
    },
    pushUndoRedo(item: unknown) {
      if (service.failPush) throw new Error('boom')
      service.pushed.push(item)
      // Mirror the real service: every push empties the unit's redo stack.
      service._redoStacks.get((item as UndoItem).unitID)?.splice(0)
    },
  }
  const runtime = {
    univer: { __getInjector: () => ({ get: () => service }) },
  } as unknown as UniverRuntime
  return { service, runtime }
}

describe('isLoadArtifact', () => {
  it('classifies decoration-only entries as artifacts', () => {
    expect(isLoadArtifact(tableArtifact())).toBe(true)
  })

  it('takes the plain look an opened table is given for an artifact', () => {
    const look = [AddRangeThemeMutation, SetSheetTableMutation, RemoveRangeThemeMutation]
    const [add, set, remove] = look.map(({ id }) => ({ id, params: { unitId: UNIT } }))
    expect(
      isLoadArtifact({
        unitID: UNIT,
        undoMutations: [set!, remove!],
        redoMutations: [add!, set!],
      }),
    ).toBe(true)
  })

  it('keeps cell edits and mixed entries as user history', () => {
    expect(isLoadArtifact(cellItem('x'))).toBe(false)
    expect(
      isLoadArtifact({
        unitID: UNIT,
        undoMutations: [...tableArtifact().undoMutations, ...cellItem('x').undoMutations],
        redoMutations: [],
      }),
    ).toBe(false)
    expect(isLoadArtifact({ unitID: UNIT, undoMutations: [], redoMutations: [] })).toBe(false)
  })
})

describe('dropLoadArtifacts', () => {
  it('drops the decoration entries of a fresh open', () => {
    const { service, runtime } = fakeService([tableArtifact()])
    dropLoadArtifacts(runtime, UNIT)
    expect(service.cleared).toEqual([UNIT])
    expect(service.pushed).toEqual([])
  })

  it('keeps an edit made while the decoration settled', () => {
    const raced = cellItem('typed-during-open')
    const { service, runtime } = fakeService([tableArtifact(), raced])
    dropLoadArtifacts(runtime, UNIT)
    expect(service.pushed).toEqual([raced])
  })

  it('keeps an edit made and undone while the decoration settled as redo', () => {
    const undone = cellItem('undone-during-open')
    const { service, runtime } = fakeService([tableArtifact()], [tableArtifact(), undone])
    dropLoadArtifacts(runtime, UNIT)
    expect(service.pushed).toEqual([])
    expect(service._redoStacks.get(UNIT)).toEqual([undone])
  })

  it('falls back to an empty history when rebuilding fails, and never throws', () => {
    const { service, runtime } = fakeService([cellItem('x')])
    service.failPush = true
    dropLoadArtifacts(runtime, UNIT)
    expect(service.cleared).toEqual([UNIT, UNIT])
    const broken = {
      univer: {
        __getInjector: () => {
          throw new Error('disposed')
        },
      },
    } as unknown as UniverRuntime
    expect(() => dropLoadArtifacts(broken, UNIT)).not.toThrow()
  })
})
