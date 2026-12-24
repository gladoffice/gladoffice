// SPDX-License-Identifier: Apache-2.0
import type { CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { boundsToA1 } from '../ai/selection-scope'
import { cellValueBounds } from '../univer-sync'
import type { UniverRuntime } from '../univer-state'

export interface GridChange {
  id: string
  params?: unknown
}

/** What a change of the grid wrote and where, for the AI (docs/spec/agent-rpc.md, Places). */
export function placeOf(runtime: UniverRuntime, { id, params }: GridChange): string {
  const words = [id.split('.').at(-1)]
  const workbook = runtime.univerAPI.getActiveWorkbook()
  JSON.stringify(params, (key, value) => {
    if (key === 'subUnitId' || key === 'sheetId')
      words.push(workbook?.getSheetBySheetId(value)?.getSheetName())
    if (key === 'name') words.push(value)
    const area: CellBounds | null = value?.endRow === undefined ? cellValueBounds(value) : value
    if (!area) return value
    const first = value[area.startRow]?.[area.startColumn]
    // whole rows and columns have no other bounds
    if (Object.values(area).every(Number.isInteger)) words.push(boundsToA1(area))
    words.push(String(first?.f ?? first?.v ?? '').slice(0, 80))
  })
  return words.filter(Boolean).join(' ')
}
