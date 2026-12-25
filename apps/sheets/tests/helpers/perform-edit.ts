// SPDX-License-Identifier: Apache-2.0
// An edit of the oracle (formula-oracle.ts) given to an opened workbook the way a user gives it.
import { Dimension, Direction, RANGE_TYPE } from '@univerjs/core'
import { heldCopyHook } from '../../src/renderer/held-formulas'
import type { Box, Edit } from './formula-oracle'
import type { liveWorkbook } from './live-workbook'
import { sheetClipboard } from './sheet-clipboard'

type Live = Awaited<ReturnType<typeof liveWorkbook>>
const range = (box: Box) => ({
  startRow: box.r0,
  endRow: box.r1,
  startColumn: box.c0,
  endColumn: box.c1,
})

/** The edit as the user gives it; false when the app refuses it. */
export async function perform(b: Live, edit: Edit): Promise<boolean> {
  const sheet = b.sheet(edit.sheet)
  const at = b.at(edit.sheet)
  b.runtime.univerAPI.getActiveWorkbook()!.setActiveSheet(sheet)
  const lines = (from: number, count: number, axis: 'row' | 'column') => {
    const bounds = sheet.getSheet()
    return axis === 'row'
      ? {
          startRow: from,
          endRow: from + count - 1,
          startColumn: 0,
          endColumn: bounds.getColumnCount() - 1,
          rangeType: RANGE_TYPE.ROW,
        }
      : {
          startRow: 0,
          endRow: bounds.getRowCount() - 1,
          startColumn: from,
          endColumn: from + count - 1,
          rangeType: RANGE_TYPE.COLUMN,
        }
  }
  switch (edit.kind) {
    case 'insert':
      return b.run(`sheet.command.insert-${edit.axis === 'row' ? 'row' : 'col'}`, {
        ...at,
        range: lines(edit.at, edit.count, edit.axis),
        direction: edit.axis === 'row' ? Direction.UP : Direction.LEFT,
      })
    case 'delete':
      return b.run(`sheet.command.remove-${edit.axis === 'row' ? 'row' : 'col'}`, {
        range: lines(edit.at, edit.count, edit.axis),
      })
    case 'reorder': {
      const taken = lines(edit.from, edit.count, 'row')
      sheet.getRange(edit.from, 0, edit.count, taken.endColumn + 1).activate()
      return b.run('sheet.command.move-rows', {
        ...at,
        range: taken,
        fromRange: taken,
        toRange: lines(edit.before, edit.count, 'row'),
      })
    }
    case 'insert-cells':
    case 'delete-cells': {
      const down = edit.axis === 'row' ? Dimension.ROWS : Dimension.COLUMNS
      const { r0, c0, r1, c1 } = edit.box
      const cells = sheet.getRange(r0, c0, r1 - r0 + 1, c1 - c0 + 1)
      if (edit.kind === 'insert-cells') cells.insertCells(down)
      else cells.deleteCells(down)
      return true
    }
    case 'move': {
      const { r0, c0, r1, c1 } = edit.box
      const to = {
        r0: edit.row,
        c0: edit.column,
        r1: edit.row + r1 - r0,
        c1: edit.column + c1 - c0,
      }
      return b.run('sheet.command.move-range', {
        fromUnitId: at.unitId,
        fromSubUnitId: at.subUnitId,
        fromRange: range(edit.box),
        toUnitId: at.unitId,
        toSubUnitId: b.at(edit.toSheet).subUnitId,
        toRange: range(to),
      })
    }
    case 'sort':
      return b.run('sheet.command.reorder-range', {
        ...at,
        range: range(edit.box),
        order: Object.fromEntries(edit.rows.map((from, i) => [edit.box.r0 + i, from])),
      })
    case 'type':
      return b.run('sheet.command.set-range-values', {
        ...at,
        range: range({ r0: edit.row, r1: edit.row, c0: edit.column, c1: edit.column }),
        value: edit.text.startsWith('=')
          ? { f: edit.text, v: null, p: null }
          : { v: edit.text, f: null, si: null, p: null },
      })
    case 'fill': {
      const { r0, c0, r1, c1 } = edit.box
      sheet.getRange(r0, c0, r1 - r0 + 1, c1 - c0 + 1).activate()
      return b.run('sheet.command.copy-down')
    }
    case 'paste': {
      const { r0, c0, r1, c1 } = edit.box
      const clipboard = sheetClipboard(b.runtime.univer.__getInjector(), () => sheet.getSheet())
      clipboard.addClipboardHook!(heldCopyHook(b.runtime, { current: b.state() }))
      sheet.getRange(r0, c0, r1 - r0 + 1, c1 - c0 + 1).activate()
      await clipboard.copy!()
      sheet.getRange(edit.row, edit.column).activate()
      const cache = clipboard.copyContentCache!() as { getLastCopyId(): string }
      return Boolean(await clipboard.pasteByCopyId!(cache.getLastCopyId()))
    }
    case 'rename':
      return b.run('sheet.command.set-worksheet-name', { ...at, name: edit.to })
  }
}
