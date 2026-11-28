// SPDX-License-Identifier: Apache-2.0
import { normalizeOps, opAliasIndex } from '@gladoffice/platform/op-catalog'
import { sheetOpEntries, toEngineSheetOp } from '@gladoffice/sheets-core/op-catalog'

const index = opAliasIndex(sheetOpEntries)

/** Resolve public aliases before handing the batch to the workbook DSL. */
export function sheetOperationsForEngine(ops: unknown): unknown {
  return Array.isArray(ops) ? normalizeOps(index, ops).map(toEngineSheetOp) : ops
}
