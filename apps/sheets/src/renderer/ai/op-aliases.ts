// SPDX-License-Identifier: Apache-2.0
import { normalizeOps, opAliasIndex } from '@gladoffice/platform/op-catalog'
import { sheetOpEntries, sheetOpName, toEngineSheetOp } from '@gladoffice/sheets-core/op-catalog'
import { resolveSheetRanges, type SheetRef } from '@gladoffice/sheets-core/sheet-refs'

const index = opAliasIndex(sheetOpEntries)

/**
 * Resolve public aliases and sheet-qualified ranges before handing the batch to the workbook
 * DSL, as the CLI does. Throws an Error naming the op when a range names no sheet of the
 * workbook or cannot be read.
 */
export function sheetOperationsForEngine(ops: unknown, sheets: readonly SheetRef[]): unknown {
  if (!Array.isArray(ops)) return ops
  return normalizeOps(index, ops).map((op, i) => {
    if (!op || typeof op !== 'object') return toEngineSheetOp(op)
    try {
      return toEngineSheetOp(resolveSheetRanges(op as Record<string, unknown>, sheets))
    } catch (error) {
      const name = sheetOpName(String((op as { op?: unknown }).op))
      throw new Error(`operations[${i}] (${name}): ${(error as Error).message}`, { cause: error })
    }
  })
}
