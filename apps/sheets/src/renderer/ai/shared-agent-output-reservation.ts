// SPDX-License-Identifier: Apache-2.0
import { ICommandService } from '@univerjs/core'
import type { EditorOutputReservation, Reply } from '@gladoffice/platform'
import type { OpExecutorContext } from '../op-executor'
import { journalSize } from '../edit-journal'
import { reserveSheetsMutations } from './shared-agent-mutation-authority'

/**
 * The editor-level output reservation (`EditorHandle.reserveAgentOutput`) for a
 * workbook opened as an AI output. It is the existing private mutation authority
 * with no permitted mutation: every Univer command and every journal helper is
 * rejected, and its source hold refuses save, recovery, close-save, lazy loading
 * and replacement until release. Acquisition requires quiescence and refuses a
 * workbook that already holds edits, even before their dirty report reached the
 * shell.
 */
export function reserveSheetsOutput(options: {
  ctx: OpExecutorContext | null
  /** False while the in-cell editor is open or a save is in flight. */
  canStart(): boolean
}): Reply<EditorOutputReservation> {
  const conflict = (message: string): Reply<EditorOutputReservation> => ({
    ok: false,
    code: 'conflict',
    message,
  })
  const ctx = options.ctx
  if (!ctx) return conflict('The workbook is still opening')
  const { state, workbook, runtime } = ctx
  if (state.flags.preloadRunning || state.loadingKeys.size || state.recalc.running)
    return conflict('Workbook loading or recalculation is still active')
  if (!options.canStart()) return conflict('A cell edit or save is still active')
  if (journalSize(state.editJournal) > 0) return conflict('The workbook has unsaved edits')
  const commands = runtime.univer.__getInjector().get(ICommandService)
  const isCurrent = () =>
    ctx.lazyWorkbookRef.current === state &&
    runtime.univerAPI.getActiveWorkbook()?.getId() === workbook.getId()
  let lease: ReturnType<typeof reserveSheetsMutations>
  try {
    lease = reserveSheetsMutations({
      commands,
      journal: state.editJournal,
      unitId: workbook.getId(),
      mutations: [],
      isCurrent,
      assertCurrent() {
        if (!isCurrent()) throw new Error('The workbook was replaced')
      },
    })
  } catch {
    return conflict('Workbook save, loading or another reservation is still active')
  }
  let held = true
  return {
    ok: true,
    value: {
      release() {
        if (!held) return
        held = false
        lease.release()
      },
    },
  }
}
