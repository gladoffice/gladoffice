// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmNode } from '@tiptap/pm/model'
import { EditorState, type Command } from '@tiptap/pm/state'
import { CellSelection, TableMap, type Rect } from '@tiptap/pm/tables'
import type { RunEnv } from './ops'

/**
 * Runs one of the editor's own table commands (the Layout tab's, Table Properties') on a
 * cell selection over `rect` of the table at `tablePos`; its steps join the batch
 * transaction. Shared by the table ops and setTableRowHeight.
 */
export function runCellCommand(
  env: RunEnv,
  tablePos: number,
  rect: Rect,
  command: Command,
): boolean {
  const table = env.tr.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const start = tablePos + 1
  const anchor = start + map.map[rect.top * map.width + rect.left]!
  const head = start + map.map[(rect.bottom - 1) * map.width + rect.right - 1]!
  const state = EditorState.create({
    doc: env.tr.doc,
    selection: CellSelection.create(env.tr.doc, anchor, head),
  })
  let applied = false
  command(state, (t) => {
    for (const step of t.steps) env.tr.step(step)
    applied = true
  })
  return applied
}

export interface TableSummary {
  rows: number
  cols: number
  merged?: Array<{ row: number; col: number; rowSpan: number; colSpan: number }>
  styleId?: string
}

/** dimensions and merged cells, for agents that address grid coordinates */
export function describeTable(table: PmNode): TableSummary {
  const map = TableMap.get(table)
  const merged: NonNullable<TableSummary['merged']> = []
  const seen = new Set<number>()
  for (let i = 0; i < map.map.length; i++) {
    const pos = map.map[i]!
    if (seen.has(pos)) continue
    seen.add(pos)
    const cell = table.nodeAt(pos)!
    const colSpan = Number(cell.attrs.colspan) || 1
    const rowSpan = Number(cell.attrs.rowspan) || 1
    if (colSpan > 1 || rowSpan > 1) {
      const rect = map.findCell(pos)
      merged.push({ row: rect.top, col: rect.left, rowSpan, colSpan })
    }
  }
  const styleId = table.attrs.tblStyleId as string | null
  return {
    rows: map.height,
    cols: map.width,
    ...(merged.length ? { merged } : {}),
    ...(styleId ? { styleId } : {}),
  }
}
