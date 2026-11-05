// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { rangeCellCount } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { ensureLazyRangeLoaded } from '../univer-sync'
import { proposeOperations, type PlanContext } from '../plan-operations'
import { aggregateWorkbookRange } from './aggregate-range'
import { MAX_READ_RANGE_CELLS, type SheetsSkillDeps } from './tools'
import { findWorkbookCells, selectWorkbookRange } from './workbook-search'
import { traceWorkbookDependents, traceWorkbookPrecedents } from './formula-audit'
import {
  getActiveSheetInfo,
  readCells,
  readFormats,
  readSheetFeatures,
  type WorkbookReadContext,
} from './workbook-readers'
export { createSheetsAgentSurface } from './shared-agent'

export function createSheetsSkillDeps(
  ctx: WorkbookReadContext,
  plan: PlanContext,
  setMessage: (message: string) => void,
): SheetsSkillDeps {
  return {
    getActiveSheetInfo: () => getActiveSheetInfo(ctx),
    aggregateRange: (sheetId, bounds, where) =>
      aggregateWorkbookRange(ctx, sheetId, bounds, where ? { where } : {}),
    ensureRangeLoaded: async (range, sheetId) => {
      const state = ctx.lazyWorkbookRef.current
      if (!state) return true
      // Fully-loaded workbooks (formula mode) have every cell in the grid.
      if (state.flags.preloadComplete) return true
      const runtime = ctx.univerRef.current
      const workbook = runtime?.univerAPI.getActiveWorkbook()
      const worksheet =
        sheetId === undefined ? workbook?.getActiveSheet() : workbook?.getSheetBySheetId(sheetId)
      if (!runtime || !worksheet) return false
      // A sheet added this session has no file part to stream from — the
      // grid already holds everything.
      if (!state.file.sheets.some((sheet) => sheet.id === worksheet.getSheetId())) return true
      // Anything reaching here genuinely streams; refuse blocks too large
      // to load in one request.
      if (rangeCellCount(range) > MAX_READ_RANGE_CELLS) return false
      return ensureLazyRangeLoaded(runtime, ctx.lazyWorkbookRef, worksheet, range, setMessage)
    },
    readCells: (addresses, sheetId) => readCells(ctx, addresses, sheetId),
    readFormats: (addresses, sheetId) => readFormats(ctx, addresses, sheetId),
    readSheetFeatures: (sheetId) => readSheetFeatures(ctx, sheetId),
    findCells: (options) => findWorkbookCells(ctx, options),
    selectRange: (sheetId, bounds) => selectWorkbookRange(ctx, sheetId, bounds, setMessage),
    tracePrecedents: (sheetId, address) => traceWorkbookPrecedents(ctx, sheetId, address),
    traceDependents: (sheetId, address) => traceWorkbookDependents(ctx, sheetId, address),
    proposeOperations: (operations, summary) => proposeOperations(plan, operations, summary),
  }
}
