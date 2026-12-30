// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Opening a workbook decorates it (file-table registration, notes, defined
 * names), and each decoration pushes its own undo entry. Those are load
 * artifacts, not edits: undoing a table registration would silently strip its
 * filter dropdowns. They are dropped once the decoration settles, keeping any
 * real edit the user managed to make in that window.
 */
import { IUndoRedoService } from '@univerjs/core'

import type { UniverRuntime } from './univer-state'

interface UndoMutation {
  id: string
  params?: unknown
}

export interface UndoItem {
  unitID: string
  undoMutations: readonly UndoMutation[]
  redoMutations: readonly UndoMutation[]
}

/// Mutations pushed by openLazyWorkbook's load-time decoration. An undo entry
/// made of nothing else is a load artifact.
const DECORATION_MUTATIONS = new Set([
  'sheet.mutation.add-table',
  'sheet.mutation.delete-table',
  'sheet.mutation.set-sheet-table',
  'sheet.mutation.set-table-filter',
  'sheet.mutation.add-range-theme',
  'sheet.mutation.remove-range-theme',
  'sheet.mutation.update-note',
  'sheet.mutation.update-note-position',
  'sheet.mutation.remove-note',
  'sheet.mutation.toggle-note-popup',
  'formula.mutation.set-defined-name',
  'formula.mutation.remove-defined-name',
])

export function isLoadArtifact(item: UndoItem): boolean {
  const mutations = [...item.undoMutations, ...item.redoMutations]
  return (
    mutations.length > 0 && mutations.every((mutation) => DECORATION_MUTATIONS.has(mutation.id))
  )
}

interface UndoRedoServiceInternals {
  _undoStacks?: Map<string, UndoItem[]>
  _redoStacks?: Map<string, UndoItem[]>
  _updateStatus?: () => void
  clearUndoRedo(unitId: string): void
  pushUndoRedo(item: unknown): void
}

/// Drops the load artifacts from the unit's undo and redo stacks. An edit the
/// user made (or made and undid) while the decoration settled stays.
export function dropLoadArtifacts(runtime: UniverRuntime, unitId: string): void {
  let service: UndoRedoServiceInternals
  try {
    service = runtime.univer.__getInjector().get<UndoRedoServiceInternals>(IUndoRedoService)
  } catch {
    return
  }
  try {
    const notArtifact = (item: UndoItem): boolean => !isLoadArtifact(item)
    const undo = (service._undoStacks?.get(unitId) ?? []).filter(notArtifact)
    const redo = (service._redoStacks?.get(unitId) ?? []).filter(notArtifact)
    service.clearUndoRedo(unitId)
    for (const item of undo) service.pushUndoRedo(item)
    // pushUndoRedo empties the redo stack on every call, so the redo items go
    // in last, straight into the service's stack map.
    const stacks = service._redoStacks
    if (redo.length > 0 && stacks) {
      const stack = stacks.get(unitId) ?? []
      stack.length = 0
      stack.push(...redo)
      stacks.set(unitId, stack)
      // Private, but the only way to light up the QAT redo button; the stack
      // itself is already consistent if this is ever removed.
      service._updateStatus?.()
    }
  } catch {
    // A partially rebuilt stack could replay out of order; an empty history is safe.
    try {
      service.clearUndoRedo(unitId)
    } catch {
      // The service itself is broken; leave whatever state it holds.
    }
  }
}
