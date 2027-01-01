// SPDX-License-Identifier: Apache-2.0
// Tables (docs/spec/editors.md, Tables): the grid, its cells as text boxes, and the
// row, column and merge edits. Every edit mutates the table and keeps its box the sum of
// its columns and rows.
import type {
  CellBorder,
  Fill,
  TableCell,
  TableElement,
  TableStyleId,
  TextElement,
  TextRun,
} from '../types'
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
interface CellBox {
  row: number
  col: number
  x: number
  y: number
  w: number
  h: number
  /** the fill drawn: the cell's own, else the table style's */
  fill?: Fill
  cell: TableCell
}

/** The built-in table styles: header and band fills (document colours, not chrome). */
export const TABLE_STYLES: Record<
  TableStyleId,
  { header?: { fill: string; color: string }; band?: string; border: CellBorder }
> = {
  // "No Style, Table Grid": thin black lines, no fills
  none: { border: { color: '#000000', width: 1 } },
  'light-grid': {
    header: { fill: '#f2f2f2', color: '#000000' },
    border: { color: '#9aa1ad', width: 1 },
  },
  'banded-blue': {
    header: { fill: '#4472c4', color: '#ffffff' },
    band: '#d9e2f3',
    border: { color: '#ffffff', width: 2 },
  },
  'banded-gray': {
    header: { fill: '#595959', color: '#ffffff' },
    band: '#ededed',
    border: { color: '#ffffff', width: 2 },
  },
  'dark-blue-header': {
    header: { fill: '#1f3864', color: '#ffffff' },
    border: { color: '#8eaadb', width: 1 },
  },
  'orange-header': {
    header: { fill: '#c55a11', color: '#ffffff' },
    border: { color: '#f4b183', width: 1 },
  },
}

/** what the table style gives row `row`: a fill, and the header's text colour and weight */
function cellLook(
  t: TableElement,
  row: number,
): { fill?: string; color?: string; fontWeight?: number } {
  const look = t.look
  const style = look && TABLE_STYLES[look.style]
  if (!look || !style) return {}
  if (look.header && row === 0 && style.header)
    return { fill: style.header.fill, color: style.header.color, fontWeight: 700 }
  const body = row - (look.header ? 1 : 0)
  if (look.banded && style.band && body >= 0 && body % 2 === 0) return { fill: style.band }
  return {}
}

/** the colour a row's cell text takes where a run sets none: the table look's, else the table's */
export const cellTextColor = (t: TableElement, row: number): string =>
  cellLook(t, row).color ?? t.color

const lookText = (t: TableElement, row: number) => {
  const { color, fontWeight } = cellLook(t, row)
  return { ...(color ? { color } : {}), ...(fontWeight ? { fontWeight } : {}) }
}

/** Apply a table style: its look (keeping the options) and its border. */
export function applyTableStyle(t: TableElement, style: TableStyleId): void {
  t.look = { style, header: t.look?.header ?? true, banded: t.look?.banded ?? true }
  const { border } = TABLE_STYLES[style]
  t.borderColor = border.color
  t.borderWidth = border.width
  for (const r of t.rows) for (const c of r.cells) delete c.borders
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
      const w = xs[right]! - xs[col]!
      const fill = cell.fill ?? cellLook(t, row).fill
      out.push({
        row,
        col,
        // right to left: the first column is the rightmost
        x: t.rtl ? xs.at(-1)! - xs[right]! : xs[col]!,
        y: ys[row]!,
        w,
        h: ys[bottom]! - ys[row]!,
        ...(fill ? { fill } : {}),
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
    ...lookText(t, box.row),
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
  const base = baseStyle({ ...t, ...lookText(t, row) } as unknown as TextElement)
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
  else delete cell.verticalAlign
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

/** Undo every merge that covers both `from` and `to` along `axis`, so the grid can change there. */
function unmergeAcross(t: TableElement, axis: 'row' | 'col', from: number, to = from): void {
  for (const box of cellBoxes(t)) {
    const start = axis === 'row' ? box.row : box.col
    const span = axis === 'row' ? (box.cell.rowSpan ?? 1) : (box.cell.colSpan ?? 1)
    if (span > 1 && start <= from && to < start + span) splitCell(t, box.row, box.col)
  }
}

/** an empty cell with the look of the one at (row, col): its fill, borders and text style */
function cellLike(t: TableElement, row: number, col: number): TableCell {
  const at = spanOwner(t, row, col)
  const from = t.rows[at.row]?.cells[at.col]
  if (!from) return { text: '' }
  const { fill, verticalAlign, borders, paragraphs } = from
  const { marker: _marker, runs, ...paragraph } = paragraphs?.[0] ?? { runs: [] }
  const { href: _href, ...run } = runs[0] ?? {}
  const like: TableCell = {
    text: '',
    ...(fill ? { fill } : {}),
    ...(verticalAlign ? { verticalAlign } : {}),
    ...(borders ? { borders } : {}),
    ...(paragraphs ? { paragraphs: [{ ...paragraph, runs: [{ ...run, text: '' }] }] } : {}),
  }
  return JSON.parse(JSON.stringify(like)) as TableCell
}

/** which of `count` rows or columns a new one beside `i` looks like: that one, but the next inner
 * one beside a header or a total */
function likeWhich(i: number, before: boolean, count: number, first = false, last = false): number {
  if (first && !before && i === 0 && count > 1) return 1
  if (last && before && i === count - 1 && count > 1) return count - 2
  return Math.min(i, count - 1)
}

export function insertRow(t: TableElement, row: number, where: 'above' | 'below'): void {
  const at = where === 'above' ? row : row + 1
  unmergeAcross(t, 'row', at - 1, at)
  const from = likeWhich(row, where === 'above', t.rows.length, t.firstRow, t.lastRow)
  const height = t.rows[from]?.height ?? 60
  t.rows.splice(at, 0, { height, cells: t.columns.map((_, c) => cellLike(t, from, c)) })
  fit(t)
}

/** `side` as seen: in a right-to-left table the column before the cell stands at its right */
export function insertColumnBeside(
  t: TableElement,
  row: number,
  col: number,
  side: 'left' | 'right',
): void {
  const own = spanOwner(t, row, col)
  const span = t.rows[own.row]?.cells[own.col]?.colSpan ?? 1
  if (side === (t.rtl ? 'right' : 'left')) insertColumn(t, own.col, 'before')
  else insertColumn(t, own.col + span - 1, 'after')
}

export function insertColumn(t: TableElement, col: number, where: 'before' | 'after'): void {
  const before = where === 'before'
  const at = before ? col : col + 1
  unmergeAcross(t, 'col', at - 1, at)
  const from = likeWhich(col, before, t.columns.length, t.firstCol, t.lastCol)
  const cells = t.rows.map((_, r) => cellLike(t, r, from))
  t.columns.splice(at, 0, t.columns[from] ?? 200)
  t.rows.forEach((r, i) => r.cells.splice(at, 0, cells[i]!))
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

/** Merge with the cell seen at the right: in a right-to-left table that is the one before. */
export function mergeWithRight(t: TableElement, row: number, col: number): boolean {
  if (!t.rtl) return mergeCells(t, row, col, 'right')
  const own = spanOwner(t, row, col)
  const { rowSpan = 1, colSpan = 1 } = t.rows[own.row]!.cells[own.col]!
  const start = own.col - 1
  // as mergeCells: only whole, unmerged cells can join
  for (let r = own.row; r < own.row + rowSpan; r++) {
    const c = t.rows[r]?.cells[start]
    if (!c || c.merged || (c.colSpan ?? 1) > 1 || (c.rowSpan ?? 1) > 1) return false
  }
  // the span starts at the joined column now: taken apart, then merged from there
  splitCell(t, own.row, own.col)
  for (let i = 1; i < rowSpan; i++) mergeCells(t, own.row, start, 'down')
  for (let i = 0; i < colSpan; i++) mergeCells(t, own.row, start, 'right')
  return true
}

/** Merge a cell with the next one in its row or the one below; their texts join. */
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
