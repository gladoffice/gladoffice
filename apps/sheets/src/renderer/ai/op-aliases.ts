// SPDX-License-Identifier: Apache-2.0
import { normalizeOps, opAliasIndex } from '@gladoffice/platform/op-catalog'
import { sheetOpEntries, sheetOpName, toEngineSheetOp } from '@gladoffice/sheets-core/op-catalog'
import { resolveSheetRanges, type SheetRef } from '@gladoffice/sheets-core/sheet-refs'
import type { ActiveSheetInfo } from './tools/types'

const index = opAliasIndex(sheetOpEntries)

/**
 * Resolve public aliases and sheet-qualified ranges before handing the batch to the workbook
 * DSL, as the CLI does. Throws an Error naming the op when a range names no sheet of the
 * workbook or cannot be read.
 */
export function sheetOperationsForEngine(
  ops: unknown,
  sheets: readonly SheetRef[],
  visuals?: ActiveSheetInfo['visuals'],
): unknown {
  if (!Array.isArray(ops)) return ops
  return normalizeOps(index, ops).map((op, i) => {
    if (!op || typeof op !== 'object') return toEngineSheetOp(op)
    try {
      const item = resolveSheetRanges(op as Record<string, unknown>, sheets)
      if (visuals && ('visualId' in item || item.op === 'editChart')) {
        const sheet = item.sheetId ?? sheets.find((s) => s.name === item.sheet)?.id ?? item.sheet
        const local = visuals.filter((v) => !sheet || v.sheetId === sheet)
        const id = item.op === 'editChart' ? item.chartPath : item.visualId
        const visual = local.find((v) => v.id === id || v.chartPath === id)
        if (!visual)
          throw new Error(`Unknown visual: ${id} (ids: ${local.map((v) => v.id).join(', ')})`)
        if (item.op === 'editChart' && visual.chartPath)
          return toEngineSheetOp({ ...item, chartPath: visual.chartPath })
      }
      return toEngineSheetOp(item)
    } catch (error) {
      const name = sheetOpName(String((op as { op?: unknown }).op))
      throw new Error(`operations[${i}] (${name}): ${(error as Error).message}`, { cause: error })
    }
  })
}
