// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Text with line breaks held as a plain `v`: a formula's result, or a value whose cell does not
 * wrap (`constantCell`). Univer's plain-text path strips every CR/LF, which is Excel's single
 * line with wrap off, but it loses the lines where they show: in a cell that wraps, and in the
 * cell editor, whose joined text then replaced the value on Enter. Both get a paragraph document
 * here; the model keeps the plain value.
 */
import {
  CellValueType,
  Tools,
  WrapStrategy,
  type ICellData,
  type IDocumentData,
  type IStyleData,
  type Nullable,
} from '@univerjs/core'
import {
  AFTER_CELL_EDIT,
  BEFORE_CELL_EDIT,
  INTERCEPTOR_POINT,
  SheetInterceptorService,
} from '@univerjs/sheets'

import { fontTextStyleOf, toRichTextDocument } from './univer-sync'
import type { UniverRuntime } from './univer-state'

type Cell = Nullable<ICellData>
type Multiline = ICellData & { v: string }

const isMultiline = (cell: Cell): cell is Multiline =>
  !!cell && !cell.p && typeof cell.v === 'string' && /[\r\n]/.test(cell.v)

const withLines = (cell: Multiline, style: IStyleData | null | undefined): ICellData => ({
  ...cell,
  p: toRichTextDocument(cell.v, [], fontTextStyleOf(style)),
})

export function wrappedLinesCell(cell: Cell, style: IStyleData | null | undefined): Cell {
  return isMultiline(cell) && style?.tb === WrapStrategy.WRAP ? withLines(cell, style) : cell
}

/** Whether a document says no more than its text in the cell's own font. */
function isPlain({ body }: IDocumentData, font: IStyleData): boolean {
  return (
    !body?.customRanges?.length &&
    !body?.customBlocks?.length &&
    !body?.paragraphs?.some((paragraph) => paragraph.bullet) &&
    !body?.textRuns?.some(({ ts = {} }) =>
      Object.entries(ts).some(
        ([key, value]) => !Tools.diffValue(value, font[key as keyof IStyleData]),
      ),
    )
  )
}

export function installMultilineText(runtime: UniverRuntime): { dispose(): void } {
  const service = runtime.univer.__getInjector().get(SheetInterceptorService)
  const display = service.intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
    // Below NUMFMT (10): the value is final here.
    priority: 9,
    handler: (cell, { worksheet, row, col }, next) => {
      if (!isMultiline(cell)) return next(cell)
      // getComposedCellStyle goes through getCell and would re-enter this
      // interceptor; the by-cell-data variant composes from the cell in hand.
      return next(wrappedLinesCell(cell, worksheet.getComposedCellStyleByCellData(row, col, cell)))
    },
  })
  const { writeCellInterceptor: editor } = service
  const shown = editor.intercept(BEFORE_CELL_EDIT, {
    // the last before Univer's own end of the chain (-1), like the entered value below
    priority: -0.5,
    handler: (cell, { worksheet, row, col }, next) =>
      next(
        isMultiline(cell) && !cell.f && !cell.si
          ? withLines(cell, worksheet.getComposedCellStyle(row, col))
          : cell,
      ),
  })
  const entered = editor.intercept(AFTER_CELL_EDIT, {
    // after the number formats and the Region: they would read "5\n6" without its document
    priority: -0.5,
    handler: (cell, { worksheet, row, col }, next) => {
      const raw = worksheet.getCellRaw(row, col)
      const font = fontTextStyleOf(worksheet.getComposedCellStyle(row, col))
      if (!cell?.p || !isMultiline(raw) || raw.f || raw.si || !isPlain(cell.p, font))
        return next(cell)
      const v = cell.p.body!.dataStream.replace(/\r\n$/, '').replace(/\r/g, '\n')
      return next({ ...cell, p: null, v, t: CellValueType.STRING })
    },
  })
  return {
    dispose() {
      display.dispose()
      shown()
      entered()
    },
  }
}
