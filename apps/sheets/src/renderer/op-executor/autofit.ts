// SPDX-License-Identifier: Apache-2.0
/**
 * autofit_col_width / autofit_row_height (docs/spec/sheets-agent.md, Editor operations):
 * Home › Format › AutoFit Column Width and AutoFit Row Height over whole columns or rows, as
 * the ribbon sends them, addressed to the op's sheet (op-executor.ts).
 */
import { ICommandService, type IRange } from '@univerjs/core'
import { columnIndex } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { SET_ROW_IS_AUTO_HEIGHT_COMMAND } from '../autofit-multi-row'
import { fullColumnSpans, fullRowSpans } from '../autofit-selection'
import type { PlannedOp, OpRun } from './types'

/** Univer's column autofit (its UI plugin): it measures the text the shown sheet lays out */
const SET_COL_AUTO_WIDTH_COMMAND = 'sheet.command.set-col-auto-width'

export async function executeAutofit(
  op: Extract<PlannedOp, { op: 'autofit_col_width' | 'autofit_row_height' }>,
  run: OpRun,
): Promise<void> {
  const { ctx, workbook, sheetById } = run
  const target = sheetById(op.sheetId)
  // the measuring command reads the shown sheet's layout
  if (workbook.getActiveSheet().getSheetId() !== op.sheetId) workbook.setActiveSheet(target)
  let ranges: IRange[]
  if (op.op === 'autofit_row_height') {
    const startRow = op.row - 1
    const span = { startRow, endRow: startRow + op.count - 1, startColumn: 0, endColumn: 0 }
    ranges = fullRowSpans([span], target.getMaxColumns())
  } else {
    const startColumn = columnIndex(op.column)
    const span = { startRow: 0, endRow: 0, startColumn, endColumn: startColumn + op.count - 1 }
    ranges = fullColumnSpans([span], target.getMaxRows())
  }
  const commands = ctx.runtime.univer.__getInjector().get(ICommandService)
  const done = await commands.executeCommand(
    op.op === 'autofit_row_height' ? SET_ROW_IS_AUTO_HEIGHT_COMMAND : SET_COL_AUTO_WIDTH_COMMAND,
    { unitId: workbook.getId(), subUnitId: op.sheetId, ranges },
  )
  if (!done)
    throw new Error(
      `${op.op} could not size the ${op.op === 'autofit_row_height' ? 'rows' : 'columns'}.`,
    )
}
