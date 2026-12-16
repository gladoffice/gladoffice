// SPDX-License-Identifier: Apache-2.0
// A .glad table's cells and the fills it shares with shapes and pages, as gladoffice-file.ts
// reads them.
import type { CellBorder, TableCell, TableElement } from '../types'
import { cleanParagraphs, isPlainColor } from '../text/runs'
import { TABLE_STYLES } from '../utils/table'
import { isFiniteNumber } from './glad-strict'

export const VERTICAL_ALIGN = new Set(['top', 'middle', 'bottom'])

/** a gradient of plain colours */
export function validGradient(v: unknown): boolean {
  const g = v as Record<string, unknown> | null
  return (
    !!g &&
    typeof g === 'object' &&
    (g.type === 'linear' || g.type === 'radial') &&
    isFiniteNumber(g.angle) &&
    Array.isArray(g.stops) &&
    g.stops.length >= 2 &&
    (g.stops as Record<string, unknown>[]).every(
      (st) => !!st && isPlainColor(st.color) && isFiniteNumber(st.offset),
    )
  )
}

/** a fill: a plain colour or a gradient of them */
export const validFill = (v: unknown) => isPlainColor(v) || validGradient(v)

const BORDER_SIDES = ['top', 'right', 'bottom', 'left'] as const

const TABLE_STYLE_IDS = new Set(Object.keys(TABLE_STYLES))

/** A table's cells, repaired rather than rejected: bad values go, a short row is filled. */
export function sanitizeTable(t: TableElement) {
  if (!isFiniteNumber(t.padding) || t.padding < 0) t.padding = 10
  if (!isPlainColor(t.borderColor)) t.borderColor = '#9aa1ad'
  if (!isFiniteNumber(t.borderWidth) || t.borderWidth < 0) t.borderWidth = 1
  const look = t.look as Partial<TableElement['look'] & object> | undefined
  if (look !== undefined) {
    if (look && typeof look === 'object' && TABLE_STYLE_IDS.has(look.style as string))
      t.look = { style: look.style!, header: look.header === true, banded: look.banded === true }
    else delete t.look
  }
  if (t.rtl !== undefined && t.rtl !== true) delete t.rtl
  const cols = t.columns.length
  for (const row of t.rows) {
    const raw = Array.isArray(row.cells) ? (row.cells as unknown[]) : []
    row.cells = Array.from({ length: cols }, (_, i) => {
      const c = raw[i] as Record<string, unknown> | undefined
      const cell: TableCell = { text: typeof c?.text === 'string' ? c.text : '' }
      if (!c || typeof c !== 'object') return cell
      // a cell keeps its runs' formatting as written: it has no element to lift it to
      if (c.paragraphs !== undefined) {
        const paragraphs = cleanParagraphs(c.paragraphs, cell.text)
        if (paragraphs) cell.paragraphs = paragraphs
      }
      if (validFill(c.fill)) cell.fill = c.fill as TableCell['fill']
      if (VERTICAL_ALIGN.has(c.verticalAlign as string))
        cell.verticalAlign = c.verticalAlign as TableCell['verticalAlign']
      for (const k of ['colSpan', 'rowSpan'] as const)
        if (Number.isInteger(c[k]) && (c[k] as number) > 1) cell[k] = c[k] as number
      if (c.merged === true) cell.merged = true
      const borders = c.borders as TableCell['borders']
      if (borders && typeof borders === 'object')
        for (const side of [...BORDER_SIDES, 'tlToBr'] as const) {
          const b = borders[side]
          if (
            b &&
            typeof b.color === 'string' &&
            isPlainColor(b.color) &&
            isFiniteNumber(b.width) &&
            b.width >= 0
          ) {
            const border: CellBorder = { color: b.color, width: b.width }
            if (
              typeof b.strokeDash?.preset === 'string' &&
              Array.isArray(b.strokeDash.values) &&
              b.strokeDash.values.every((v) => isFiniteNumber(v) && v >= 0)
            )
              border.strokeDash = { preset: b.strokeDash.preset, values: b.strokeDash.values }
            ;(cell.borders ??= {})[side] = border
          }
        }
      return cell
    })
  }
}
