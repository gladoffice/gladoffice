// SPDX-License-Identifier: Apache-2.0
import type { ICellData } from '@univerjs/core'
import { cutTold } from '@gladoffice/platform/cut-text'
import type { CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { boundsToA1 } from '../ai/selection-scope'
import { cellValueBounds } from '../univer-sync'
import type { UniverRuntime, UniverWorksheet } from '../univer-state'

export interface GridChange {
  id: string
  params?: unknown
}

type Written = Record<number, Record<number, ICellData | null> | null>

/**
 * The texts of the cells a change wrote, as far as they fit, and how many are left out: with
 * them the cells it emptied and those whose words are rich text, which has no `v`.
 */
function writtenText(cells: Written, several: boolean, sheet: UniverWorksheet): string {
  let shown = ''
  let full = false
  let left = 0
  for (const [row, columns] of Object.entries(cells))
    for (const [column, cell] of Object.entries(columns ?? {})) {
      // only its format was set
      if (cell && !['f', 'v', 'p', 'si'].some((key) => key in cell)) continue
      const text: string =
        cell?.si && !full
          ? sheet.getRange(+row, +column).getFormula()
          : String(cell?.f ?? cell?.v ?? '')
      if (!full && text) {
        const at = { startRow: +row, endRow: +row, startColumn: +column, endColumn: +column }
        const next = `${shown && `${shown}, `}${several ? `${boundsToA1(at)}: ` : ''}${cutTold(text, 80)}`
        full = next.length > 200
        if (!full) {
          shown = next
          continue
        }
      }
      left++
    }
  return left ? `${shown} (${left} more cells not shown)`.trim() : shown
}

/** What a change of the grid wrote and where, for the AI (docs/spec/agent-rpc.md, Places). */
export function placeOf(runtime: UniverRuntime, { id, params }: GridChange): string {
  const words = [id.split('.').at(-1)]
  const workbook = runtime.univerAPI.getActiveWorkbook()
  JSON.stringify(params, function (key, value) {
    if (key === 'subUnitId' || key === 'sheetId')
      words.push(workbook?.getSheetBySheetId(value)?.getSheetName())
    if (key === 'name') words.push(value)
    const area: CellBounds | null = value?.endRow === undefined ? cellValueBounds(value) : value
    if (!area) return value
    // whole rows and columns have no other bounds
    if (Object.values(area).every(Number.isInteger)) words.push(boundsToA1(area))
    if (area !== value) {
      const sheet = workbook!.getSheetBySheetId(this.subUnitId)!
      words.push(writtenText(value, boundsToA1(area).includes(':'), sheet))
    }
  })
  return words.filter(Boolean).join(' ')
}
