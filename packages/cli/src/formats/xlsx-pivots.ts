// SPDX-License-Identifier: Apache-2.0
// deletePivot, and what may clear a PivotTable's cells (docs/spec/sheets-agent.md, Pivot cells,
// sheet references and op errors).
import { parseRange, type RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { deletePivotSchema } from '@gladoffice/xlsx-gateway/glad/dsl-schemas'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import type { PivotOnSheet, SheetFileState } from './xlsx-gateway-payloads'

/** Where an area of the sheet stands after the ops before. */
type Now = (area: RangeBounds) => RangeBounds | null

/** Takes the PivotTable out of `sheets`, so that the ops behind it find its place free, and gives
 *  the op that clears its cells. */
export function takePivot(
  op: Record<string, unknown>,
  sheetName: string,
  sheets: ReadonlyMap<string, SheetFileState>,
  now: Now,
) {
  const { sheetId, name, cell } = deletePivotSchema.parse({ ...op, op: 'delete_pivot' })
  const pivots = sheets.get(sheetName)?.pivots ?? []
  const at = pivots.findIndex((pivot) => {
    if (cell === undefined) return pivot.name.toLowerCase() === name!.toLowerCase()
    const area = now(pivot.range)
    return area !== null && areasOverlap(parseRange(cell), area)
  })
  if (at < 0) {
    const known = [...sheets].flatMap(([sheet, state]) =>
      state.pivots.map((pivot) => `"${pivot.name}" at ${sheet}!${areaText(pivot.range)}`),
    )
    throw new Error(
      `no PivotTable ${cell ?? `"${name}"`} on sheet "${sheetName}" (the file has ${known.join(', ') || 'none'})`,
    )
  }
  const [pivot] = pivots.splice(at, 1)
  const { path, cells } = pivot!.stored!
  const clear = cells.flatMap((cell) => {
    const area = now(cell)
    if (!area) return []
    return { op: 'clearRange', sheetId, range: areaText(area), __index: op.__index as number }
  })
  return { path, name: pivot!.name, clear }
}

/** Why an op may not clear these cells: they are a PivotTable's. */
export function clearsPivot(
  op: object & { op?: unknown; range?: unknown; address?: unknown },
  pivots: readonly PivotOnSheet[] = [],
  now: Now = (area) => area,
): string | undefined {
  const cells = op.op === 'clearRange' ? op.range : op.op === 'clearCell' ? op.address : undefined
  if (typeof cells !== 'string') return undefined
  for (const pivot of pivots) {
    const area = now(pivot.range)
    if (area && areasOverlap(parseRange(cells), area))
      return `PivotTable "${pivot.name}" stands at ${areaText(area)} and would come back with its next refresh; {"op":"deletePivot","name":"${pivot.name}"} deletes it with its cells`
  }
  return undefined
}
