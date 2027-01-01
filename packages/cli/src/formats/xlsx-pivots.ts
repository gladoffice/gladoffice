// SPDX-License-Identifier: Apache-2.0
// deletePivot, and what may clear a PivotTable's cells (docs/spec/sheets-agent.md, Pivot cells,
// sheet references and op errors).
import { z } from 'zod'
import { parseRange, type RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import type { JsonSchema } from '../op-catalog'
import type { SheetFileState } from './xlsx-gateway-payloads'

const DELETE_PIVOT = 'deletePivot'

/** The op as the guide shows it; it runs on the file alone, so the workbook DSL does not have it. */
export const deletePivotSchema: JsonSchema = {
  type: 'object',
  properties: {
    op: { type: 'string', const: DELETE_PIVOT },
    sheet: { type: 'string', description: 'worksheet name; omitted = the active sheet' },
    cell: { type: 'string', description: 'any of its cells' },
    name: { type: 'string' },
  },
  required: ['op'],
  additionalProperties: false,
}

const given = z
  .strictObject({
    op: z.literal(DELETE_PIVOT),
    sheetId: z.string(),
    cell: z.string().optional(),
    name: z.string().optional(),
    __index: z.number(),
  })
  .refine(({ cell, name }) => (cell === undefined) !== (name === undefined), {
    message: 'give "cell", any cell of the PivotTable, or its "name"',
  })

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
  const { sheetId, name, cell, __index } = given.parse(op)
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
  const area = now(pivot!.range)
  return {
    removed: { sheetId, name: pivot!.name },
    clear: area ? [{ op: 'clearRange', sheetId, range: areaText(area), __index }] : [],
  }
}

/** Why an op may not clear these cells: they are a PivotTable's. */
export function clearsPivot(
  op: Record<string, unknown>,
  pivots: SheetFileState['pivots'] = [],
  now: Now,
): string | undefined {
  const cells = op.op === 'clearRange' ? op.range : op.op === 'clearCell' ? op.address : undefined
  if (typeof cells !== 'string') return undefined
  for (const pivot of pivots) {
    const area = now(pivot.range)
    if (area && areasOverlap(parseRange(cells), area))
      return `PivotTable "${pivot.name}" stands at ${areaText(area)} and would come back with its next refresh; {"op":"${DELETE_PIVOT}","name":"${pivot.name}"} deletes it with its cells`
  }
  return undefined
}
