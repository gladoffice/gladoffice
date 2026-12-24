// SPDX-License-Identifier: Apache-2.0
// The file's conditional formats, validations and filter, put into the grid once a sheet is
// read to its end. Rows and columns changed since then have moved them already.
import type { IRange } from '@univerjs/core'
import type { WorkbookRangeResult } from '../../shared/desktop-api'
import { changesStructure } from '../edit-journal'
import type { LazyWorkbookState, UniverRuntime, UniverWorksheet } from '../univer-state'
import { applyConditionalRules } from './conditional-format'
import { applyDataValidations } from './data-validation'
import { applySheetFilter, learnFileCriteria } from './filters'

export async function installDecorations(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  sheetId: string,
  result: WorkbookRangeResult,
  loaded: Omit<IRange, 'rangeType'>,
): Promise<void> {
  if (result.indexingComplete || result.conditionalRules.length > 0)
    await applyConditionalRules(worksheet, state, sheetId, result.conditionalRules)
  if (!result.indexingComplete) {
    state.decorationsPendingSheets.add(sheetId)
    return
  }
  // a filter of the file on a sheet changed before it was read stays the file's only
  if (!changesStructure(state.editJournal.structuralOps.get(sheetId)))
    applySheetFilter(runtime, worksheet, state, sheetId, result.autoFilter, [
      ...result.autoFilterColumns,
      ...(result.autoFilterFileCriteria ?? []),
    ])
  learnFileCriteria(runtime, worksheet, loaded)
  applyDataValidations(runtime, state, sheetId, result.dataValidations)
  state.decorationsPendingSheets.delete(sheetId)
}
