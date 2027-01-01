// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmNode } from '@tiptap/pm/model'
import { EditorState, type Command, type Transaction } from '@tiptap/pm/state'
import { CellSelection, TableMap, type Rect } from '@tiptap/pm/tables'
import { firstParaFormatIn, serializeMarks } from '../editor/caret-marks'
import type { RunEnv } from './ops'
import { heldMarks, marksRefusal } from './held-marks'
import { dominantCellMarks } from './inherit-formatting'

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

/**
 * setTableCell: replaces the text of the cell whose content starts at `start`; false when it
 * holds that text already. The Track Changes recorder records text replaced inside a paragraph,
 * not whole paragraphs, so while it is on the paragraphs stay and only their text is edited.
 */
export function setCellText(env: RunEnv, start: number, cell: PmNode, text: string): boolean {
  const { tr, ctx, editor } = env
  const { schema } = cell.type
  const tracked = !!ctx.track || editor.storage.trackChanges?.enabled
  const paras: Array<{ node: PmNode; pos: number; runs: Array<{ from: number; to: number }> }> = []
  const live: string[] = []
  const replaced: PmNode[] = []
  cell.forEach((node, offset) => {
    if (!node.isTextblock) return
    const pos = start + offset
    const runs: Array<{ from: number; to: number }> = []
    let line = ''
    node.forEach((child, inPara) => {
      const isText = child.isText || child.type.name === 'hardBreak'
      if (!isText || child.marks.some((m) => m.type.name === 'del')) return
      line += child.text ?? '\n'
      replaced.push(child)
      const from = pos + 1 + inPara
      const last = runs.at(-1)
      if (last?.to === from) last.to += child.nodeSize
      else runs.push({ from, to: from + child.nodeSize })
    })
    paras.push({ node, pos, runs })
    live.push(line)
  })
  if (live.join('\n') === text) return false
  const lost = tracked ? [] : heldMarks(replaced)
  if (lost.length) throw new Error(marksRefusal(lost.join(', ')))
  const first = paras[0]
  if (!first) {
    tr.insert(start, schema.nodes.docParagraph!.create(null, schema.text(text)))
    return true
  }
  const marks = dominantCellMarks(first.node).map((mark) => schema.markFromJSON(mark))
  const inserted = text ? schema.text(text, marks) : []
  const end = first.pos + first.node.nodeSize - 1
  if (!first.runs.length) first.runs.push({ from: end, to: end })
  let trailing = !tracked
  for (const para of [...paras].reverse()) {
    const { node, pos, runs } = para
    const size = runs.reduce((sum, run) => sum + run.to - run.from, 0)
    trailing &&= para !== first && size === node.content.size && !heldMarks([node]).length
    if (trailing) tr.delete(pos, pos + node.nodeSize)
    else
      for (const run of [...runs].reverse())
        tr.replaceWith(run.from, run.to, run === first.runs[0] ? inserted : [])
  }
  return true
}

const COPIED_CELL_ATTRS = [
  'fill',
  'borders',
  'vAlign',
  'cellMar',
  'styleCellMar',
  'textDirection',
  'noWrap',
  'align',
] as const

/** new rows/columns look like the neighbouring cell and are written in its format, like Word */
export function copyCellFormatting(
  tr: Transaction,
  tablePos: number,
  isNew: (rect: Rect) => boolean,
  refOf: (rect: Rect) => [number, number],
): void {
  const table = tr.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const seen = new Set<number>()
  for (let i = 0; i < map.map.length; i++) {
    const pos = map.map[i]!
    if (seen.has(pos)) continue
    seen.add(pos)
    const rect = map.findCell(pos)
    if (!isNew(rect)) continue
    const [refRow, refCol] = refOf(rect)
    if (refRow < 0 || refRow >= map.height || refCol < 0 || refCol >= map.width) continue
    const ref = table.nodeAt(map.map[refRow * map.width + refCol]!)!
    const cell = table.nodeAt(pos)!
    // a new cell has no raw tcPr: the copied direction / margins / noWrap only reach the file when written from the attrs
    const patch: Record<string, unknown> = { tcPrEdited: true }
    for (const k of COPIED_CELL_ATTRS) patch[k] = ref.attrs[k]
    tr.setNodeMarkup(tablePos + 1 + pos, undefined, { ...cell.attrs, ...patch })
    const [line, refLine] = [cell.firstChild, ref.firstChild]
    // beside a heading or a list item the new cell stays plain: its number or bullet is content
    if (line?.type.name !== 'docParagraph' || refLine?.type !== line.type) continue
    tr.setNodeMarkup(tablePos + 2 + pos, undefined, {
      ...line.attrs,
      ...firstParaFormatIn(ref, 0, 1),
      caretMarks: lineLook(refLine),
    })
  }
}

/** the format a line is written in: its first text that shows, else what it keeps for typing */
function lineLook(line: PmNode): string | null {
  const shown = line.children.find(
    (node) =>
      node.isText && !node.marks.some(({ type, attrs }) => type.name === 'del' || attrs.vanish),
  )
  return shown ? serializeMarks(shown.marks) : (line.attrs.caretMarks as string | null)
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
