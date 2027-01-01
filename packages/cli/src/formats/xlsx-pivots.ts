// SPDX-License-Identifier: Apache-2.0
// What may clear a PivotTable's cells (docs/spec/sheets-agent.md, Pivot cells, sheet references
// and op errors).
import { parseRange, type RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import type { PivotOnSheet } from './xlsx-gateway-payloads'

/** Why an op may not clear these cells: they are a PivotTable's. `now` says where an area of the
 *  sheet stands after the ops before. */
export function clearsPivot(
  op: object & { op?: unknown; range?: unknown; address?: unknown },
  pivots: readonly PivotOnSheet[] = [],
  now: (area: RangeBounds) => RangeBounds | null = (area) => area,
): string | undefined {
  const cells = op.op === 'clearRange' ? op.range : op.op === 'clearCell' ? op.address : undefined
  if (typeof cells !== 'string') return undefined
  for (const pivot of pivots) {
    const area = now(pivot.range)
    if (area && areasOverlap(parseRange(cells), area))
      return `PivotTable "${pivot.name}" stands at ${areaText(area)} and would come back with its next refresh: clear only cells outside it; the PivotTable itself can be deleted in Excel`
  }
  return undefined
}
