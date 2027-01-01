// SPDX-License-Identifier: Apache-2.0
// Table commands on the picked cell (docs/spec/editors.md, Tables), shared by the table
// toolbar and the right-click menu.
import { editor } from '../../store/editorStore.svelte'
import { t } from '../../i18n'
import type { CanvasElement, TableCell, TableElement } from '../../types'
import {
  deleteColumn,
  deleteRow,
  insertColumnBeside,
  insertRow,
  mergeCells,
  mergeWithRight,
  spanOwner,
  splitCell,
} from '../../utils/table'
import type { MenuItem } from '../overlays.svelte'
import { VALIGN_LABEL } from '../toolbar/shared'

type CellAt = { row: number; col: number }

/** the cell the commands act on: the picked one, or the first */
export const pickedCell = (table: TableElement): CellAt =>
  editor.tableCell?.tableId === table.id
    ? spanOwner(table, editor.tableCell.row, editor.tableCell.col)
    : { row: 0, col: 0 }

/** change the table (one undo step) and keep the picked cell inside it */
export function changeTable(table: TableElement, at: CellAt, fn: (t: TableElement) => void) {
  editor.updateElements([table.id], (el: CanvasElement) => {
    if (el.type !== 'table') return
    fn(el)
    const row = Math.min(at.row, el.rows.length - 1)
    const col = Math.min(at.col, el.columns.length - 1)
    editor.tableCell = { tableId: el.id, ...spanOwner(el, row, col) }
  })
}

export function changeCell(table: TableElement, at: CellAt, fn: (c: TableCell) => void) {
  changeTable(table, at, (t) => {
    const c = t.rows[at.row]?.cells[at.col]
    if (c) fn(c)
  })
}

/** the table part of the right-click menu, for the picked cell */
export function tableMenuItems(table: TableElement): MenuItem[] {
  const at = pickedCell(table)
  const cell = table.rows[at.row]?.cells[at.col]
  const merged = (cell?.colSpan ?? 1) > 1 || (cell?.rowSpan ?? 1) > 1
  const run = (fn: (t: TableElement) => void) => () => changeTable(table, at, fn)
  const align = (v: 'top' | 'middle' | 'bottom') => () =>
    changeCell(table, at, (c) => {
      if (v === 'top') delete c.verticalAlign
      else c.verticalAlign = v
    })
  return [
    { label: t('Insert row above'), onClick: run((x) => insertRow(x, at.row, 'above')) },
    { label: t('Insert row below'), onClick: run((x) => insertRow(x, at.row, 'below')) },
    {
      label: t('Insert column left'),
      onClick: run((x) => insertColumnBeside(x, at.row, at.col, 'left')),
    },
    {
      label: t('Insert column right'),
      onClick: run((x) => insertColumnBeside(x, at.row, at.col, 'right')),
    },
    {
      label: t('Delete row'),
      disabled: table.rows.length <= 1,
      onClick: run((x) => deleteRow(x, at.row)),
    },
    {
      label: t('Delete column'),
      disabled: table.columns.length <= 1,
      onClick: run((x) => deleteColumn(x, at.col)),
    },
    'divider',
    {
      label: t('Merge with the cell to the right'),
      onClick: run((x) => mergeWithRight(x, at.row, at.col)),
    },
    {
      label: t('Merge with the cell below'),
      onClick: run((x) => mergeCells(x, at.row, at.col, 'down')),
    },
    {
      label: t('Split cell'),
      disabled: !merged,
      onClick: run((x) => splitCell(x, at.row, at.col)),
    },
    'divider',
    { label: t(VALIGN_LABEL.top), onClick: align('top') },
    { label: t(VALIGN_LABEL.middle), onClick: align('middle') },
    { label: t(VALIGN_LABEL.bottom), onClick: align('bottom') },
    {
      label: t('Clear cell fill'),
      disabled: !cell?.fill,
      onClick: () => changeCell(table, at, (c) => delete c.fill),
    },
    'divider',
  ]
}
