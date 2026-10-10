// SPDX-License-Identifier: Apache-2.0
// Tables (docs/spec/editors.md, Tables): the grid, its cells as text boxes, and the
// row, column and merge edits. Every edit mutates the table and keeps its box the sum of
// its columns and rows.
import type { TableCell, TableElement, TextElement, TextRun } from '../types'
import {
  baseStyle,
  paragraphProps,
  resolveStyle,
  RUN_STYLE_KEYS,
  textParagraphs,
} from '../text/runs'
import { createText } from './factory'
import { uid } from './id'

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/** keep the box equal to the grid */
function fit(t: TableElement): void {
  t.width = sum(t.columns)
  t.height = sum(t.rows.map((r) => r.height))
}

export function createTable(
  opts: {
    rows?: number
    cols?: number
    x?: number
    y?: number
    width?: number
    height?: number
  } & Partial<Pick<TableElement, 'fontFamily' | 'fontSize' | 'color'>> = {},
): TableElement {
  const rows = Math.max(1, opts.rows ?? 3)
  const cols = Math.max(1, opts.cols ?? 3)
  const width = opts.width ?? cols * 200
  const height = opts.height ?? rows * 60
  return {
    id: uid(),
    type: 'table',
    x: opts.x ?? 100,
    y: opts.y ?? 100,
    width,
    height,
    rotation: 0,
    opacity: 1,
    columns: Array.from({ length: cols }, () => width / cols),
    rows: Array.from({ length: rows }, () => ({
      height: height / rows,
      cells: Array.from({ length: cols }, () => ({ text: '' })),
    })),
    fontFamily: opts.fontFamily ?? 'Inter',
    fontSize: opts.fontSize ?? 24,
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    color: opts.color ?? '#1f232d',
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    padding: 10,
    borderColor: '#9aa1ad',
    borderWidth: 1,
  }
}

/** a visible cell and where it lies in the table (px, table-local) */
export interface CellBox {
  row: number
  col: number
  x: number
  y: number
  w: number
  h: number
  cell: TableCell
}

export function cellBoxes(t: TableElement): CellBox[] {
  const xs = [0]
  for (const w of t.columns) xs.push(xs.at(-1)! + w)
  const ys = [0]
  for (const r of t.rows) ys.push(ys.at(-1)! + r.height)
  const out: CellBox[] = []
  t.rows.forEach((r, row) =>
    r.cells.forEach((cell, col) => {
      if (cell.merged) return
      const right = Math.min(t.columns.length, col + (cell.colSpan ?? 1))
      const bottom = Math.min(t.rows.length, row + (cell.rowSpan ?? 1))
      out.push({
        row,
        col,
        x: xs[col]!,
        y: ys[row]!,
        w: xs[right]! - xs[col]!,
        h: ys[bottom]! - ys[row]!,
        cell,
      })
    }),
  )
  return out
}

/** A cell as the text box that draws it (table-local, inside its padding). */
export function cellText(t: TableElement, box: CellBox): TextElement {
  const p = Math.min(t.padding, box.w / 2, box.h / 2)
  return createText({
    id: `${t.id}:${box.row}:${box.col}`,
    x: box.x + p,
    y: box.y + p,
    width: Math.max(1, box.w - 2 * p),
    height: Math.max(1, box.h - 2 * p),
    text: box.cell.text,
    ...(box.cell.paragraphs ? { paragraphs: box.cell.paragraphs } : {}),
    fontFamily: t.fontFamily,
    fontSize: t.fontSize,
    fontWeight: t.fontWeight,
    italic: t.italic,
    underline: t.underline,
    strike: t.strike,
    color: t.color,
    align: t.align,
    lineHeight: t.lineHeight,
    letterSpacing: t.letterSpacing,
    autoHeight: false,
    ...(box.cell.verticalAlign ? { verticalAlign: box.cell.verticalAlign } : {}),
  })
}

/** the id of a cell's text box: `<table id>:<row>:<col>` (element ids have no colon) */
export const cellId = (tableId: string, row: number, col: number) => `${tableId}:${row}:${col}`

export function parseCellId(id: string): { tableId: string; row: number; col: number } | null {
  const m = /^(.+):(\d+):(\d+)$/.exec(id)
  return m ? { tableId: m[1]!, row: Number(m[2]), col: Number(m[3]) } : null
}

/** A cell's text box, edited by `fn` and written back (in place). */
export function editCellText(
  t: TableElement,
  row: number,
  col: number,
  fn: (text: TextElement) => void,
): boolean {
  const box = cellBoxes(t).find((b) => b.row === row && b.col === col)
  if (!box) return false
  const text = cellText(t, box)
  fn(text)
  setCellText(t, row, col, text)
  return true
}

/** every visible cell as its text box (fonts, search and exports read tables this way) */
export function tableTexts(t: TableElement): TextElement[] {
  return cellBoxes(t).map((box) => cellText(t, box))
}

/**
 * Put a cell's text back from a text box: every run's look is re-expressed against the
 * table's text style (the box may carry its own base, e.g. after bolding all its text),
 * paragraph properties stay, and the cell keeps `paragraphs` only when they matter.
 */
export function setCellText(t: TableElement, row: number, col: number, from: TextElement): void {
  const cell = t.rows[row]?.cells[col]
  if (!cell) return
  const base = baseStyle(t as unknown as TextElement)
  const paragraphs = textParagraphs(from).map((p) => {
    const props = paragraphProps(
      { ...p, align: p.align ?? from.align } as unknown as Record<string, unknown>,
      t,
    )
    const runs: TextRun[] = []
    for (const run of p.runs) {
      const look = resolveStyle(from, run)
      const own: Record<string, unknown> = { text: run.text }
      for (const k of RUN_STYLE_KEYS) if (look[k] !== base[k]) own[k] = look[k]
      const prev = runs.at(-1)
      if (prev && RUN_STYLE_KEYS.every((k) => prev[k] === (own as unknown as TextRun)[k]))
        prev.text += run.text
      else if (run.text || !p.runs.some((r) => r.text)) runs.push(own as unknown as TextRun)
    }
    return { ...props, runs: runs.length ? runs : [{ text: '' }] }
  })
  cell.text = paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
  const matters = paragraphs.some(
    (p) => Object.keys(p).length > 1 || p.runs.some((r) => Object.keys(r).length > 1),
  )
  if (matters) cell.paragraphs = paragraphs
  else delete cell.paragraphs
  if (from.verticalAlign && from.verticalAlign !== 'top') cell.verticalAlign = from.verticalAlign
}

/** the top-left cell whose span covers (row, col) */
export function spanOwner(t: TableElement, row: number, col: number): { row: number; col: number } {
  for (let r = row; r >= 0; r--)
    for (let c = col; c >= 0; c--) {
      const cell = t.rows[r]?.cells[c]
      if (cell && !cell.merged && r + (cell.rowSpan ?? 1) > row && c + (cell.colSpan ?? 1) > col)
        return { row: r, col: c }
    }
  return { row, col }
}

/** Undo every merge that crosses `index` along `axis`, so the grid can change there. */
function unmergeAcross(t: TableElement, axis: 'row' | 'col', index: number): void {
  for (const box of cellBoxes(t)) {
    const start = axis === 'row' ? box.row : box.col
    const span = axis === 'row' ? (box.cell.rowSpan ?? 1) : (box.cell.colSpan ?? 1)
    if (span > 1 && start <= index && index < start + span) splitCell(t, box.row, box.col)
  }
}

export function insertRow(t: TableElement, row: number, where: 'above' | 'below'): void {
  const at = where === 'above' ? row : row + 1
  unmergeAcross(t, 'row', Math.min(at, t.rows.length - 1))
  const height = t.rows[Math.min(row, t.rows.length - 1)]?.height ?? 60
  t.rows.splice(at, 0, { height, cells: t.columns.map(() => ({ text: '' })) })
  fit(t)
}

export function insertColumn(t: TableElement, col: number, where: 'left' | 'right'): void {
  const at = where === 'left' ? col : col + 1
  unmergeAcross(t, 'col', Math.min(at, t.columns.length - 1))
  t.columns.splice(at, 0, t.columns[Math.min(col, t.columns.length - 1)] ?? 200)
  for (const r of t.rows) r.cells.splice(at, 0, { text: '' })
  fit(t)
}

export function deleteRow(t: TableElement, row: number): void {
  if (t.rows.length <= 1) return
  unmergeAcross(t, 'row', row)
  t.rows.splice(row, 1)
  fit(t)
}

export function deleteColumn(t: TableElement, col: number): void {
  if (t.columns.length <= 1) return
  unmergeAcross(t, 'col', col)
  t.columns.splice(col, 1)
  for (const r of t.rows) r.cells.splice(col, 1)
  fit(t)
}

const joinText = (a: TableCell, b: TableCell): Pick<TableCell, 'text' | 'paragraphs'> => {
  if (!b.text) return { text: a.text, ...(a.paragraphs ? { paragraphs: a.paragraphs } : {}) }
  if (!a.text) return { text: b.text, ...(b.paragraphs ? { paragraphs: b.paragraphs } : {}) }
  const paragraphs =
    a.paragraphs || b.paragraphs
      ? [
          ...(a.paragraphs ?? a.text.split('\n').map((line) => ({ runs: [{ text: line }] }))),
          ...(b.paragraphs ?? b.text.split('\n').map((line) => ({ runs: [{ text: line }] }))),
        ]
      : undefined
  return { text: `${a.text}\n${b.text}`, ...(paragraphs ? { paragraphs } : {}) }
}

/** Merge a cell with its neighbour to the right or below; their texts join. */
export function mergeCells(
  t: TableElement,
  row: number,
  col: number,
  dir: 'right' | 'down',
): boolean {
  const owner = spanOwner(t, row, col)
  const cell = t.rows[owner.row]!.cells[owner.col]!
  const cs = cell.colSpan ?? 1
  const rs = cell.rowSpan ?? 1
  const extra =
    dir === 'right'
      ? Array.from({ length: rs }, (_, i) => ({ row: owner.row + i, col: owner.col + cs }))
      : Array.from({ length: cs }, (_, i) => ({ row: owner.row + rs, col: owner.col + i }))
  // only whole, unmerged cells can join
  if (extra.some((p) => !t.rows[p.row]?.cells[p.col] || t.rows[p.row]!.cells[p.col]!.merged))
    return false
  if (
    extra.some(
      (p) =>
        (t.rows[p.row]!.cells[p.col]!.colSpan ?? 1) > 1 ||
        (t.rows[p.row]!.cells[p.col]!.rowSpan ?? 1) > 1,
    )
  )
    return false
  for (const p of extra) {
    const other = t.rows[p.row]!.cells[p.col]!
    Object.assign(cell, joinText(cell, other))
    t.rows[p.row]!.cells[p.col] = { text: '', merged: true }
  }
  if (dir === 'right') cell.colSpan = cs + 1
  else cell.rowSpan = rs + 1
  return true
}

/** Split a merged cell back into single cells (the text stays in the first). */
export function splitCell(t: TableElement, row: number, col: number): void {
  const owner = spanOwner(t, row, col)
  const cell = t.rows[owner.row]!.cells[owner.col]!
  for (let r = owner.row; r < owner.row + (cell.rowSpan ?? 1); r++)
    for (let c = owner.col; c < owner.col + (cell.colSpan ?? 1); c++)
      if (r !== owner.row || c !== owner.col) {
        const covered = t.rows[r]?.cells[c]
        if (covered) delete covered.merged
      }
  delete cell.colSpan
  delete cell.rowSpan
}

/** Size `target` as `source` stretched to width × height (a resize from its start). */
export function scaleTableFrom(
  target: TableElement,
  source: TableElement,
  width: number,
  height: number,
): void {
  target.columns = [...source.columns]
  target.rows = source.rows.map((r) => ({ ...r }))
  scaleTable(target, width, height)
}

/** the thinnest a dragged column or row gets, px */
const MIN_TRACK = 8

/**
 * Drag the border between columns `i` and `i + 1` by `dx` from `source`: the width moves
 * between the two and the table keeps its width.
 */
export function resizeColumn(t: TableElement, source: TableElement, i: number, dx: number): void {
  const a = source.columns[i]
  const b = source.columns[i + 1]
  if (a === undefined || b === undefined) return
  const d = Math.min(b - MIN_TRACK, Math.max(MIN_TRACK - a, dx))
  t.columns = [...source.columns]
  t.columns[i] = a + d
  t.columns[i + 1] = b - d
  fit(t)
}

/** Drag the lower border of row `i` by `dy` from `source`: the table grows or shrinks. */
export function resizeRow(t: TableElement, source: TableElement, i: number, dy: number): void {
  const h = source.rows[i]?.height
  if (h === undefined) return
  t.rows = source.rows.map((r) => ({ ...r }))
  t.rows[i]!.height = Math.max(MIN_TRACK, h + dy)
  fit(t)
}

/** Resize the box: columns and rows scale with it. */
export function scaleTable(t: TableElement, width: number, height: number): void {
  const sx = width / (sum(t.columns) || 1)
  const sy = height / (sum(t.rows.map((r) => r.height)) || 1)
  t.columns = t.columns.map((w) => w * sx)
  for (const r of t.rows) r.height *= sy
  fit(t)
}
