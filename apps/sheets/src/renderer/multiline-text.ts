// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Text with line breaks held as a plain `v`: a formula's result, or a value whose cell does not
 * wrap (`constantCell`). Univer's plain-text path strips every CR/LF, which is Excel's single
 * line with wrap off, but it loses the lines where they show: in a cell that wraps, and in the
 * cell editor, whose joined text then replaced the value on Enter. Both get a paragraph document
 * here; the model keeps the plain value. Partly formatted text of an .xlsx is held the other way
 * round, a document with its lines beside the value, and is joined here for a cell without wrap.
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

import { fontTextStyleOf, joinManualBreaks, toRichTextDocument } from './univer-sync'
import type { UniverRuntime } from './univer-state'

type Cell = Nullable<ICellData>
type Multiline = ICellData & { v: string }

const LINE_BREAK = /[\r\n]/

const isMultiline = (cell: Cell): cell is Multiline =>
  !!cell && !cell.p && typeof cell.v === 'string' && LINE_BREAK.test(cell.v)

/** Partly formatted text whose value has line breaks: its document has them too. */
const isRichMultiline = (cell: Cell): cell is Multiline & { p: IDocumentData } =>
  !!cell?.p?.body && typeof cell.v === 'string' && LINE_BREAK.test(cell.v)

/** The document with its lines on one line, as Excel draws it without wrap. */
function joinedDocument(p: IDocumentData): IDocumentData {
  const { dataStream, textRuns = [], customRanges = [] } = p.body!
  const text = dataStream.replace(/\r\n$/, '')
  const at = (index: number) => joinManualBreaks(text.slice(0, index)).length
  const end = at(text.length)
  return {
    ...p,
    body: {
      dataStream: `${joinManualBreaks(text)}\r\n`,
      textRuns: textRuns
        .map((run) => ({ ...run, st: at(run.st), ed: at(run.ed) }))
        .filter(({ st, ed }) => ed > st),
      customRanges: customRanges.map((range) => ({
        ...range,
        startIndex: at(range.startIndex),
        endIndex: at(range.endIndex + 1) - 1,
      })),
      paragraphs: [{ startIndex: end }],
      sectionBreaks: [{ startIndex: end + 1 }],
    },
  }
}

const withLines = (cell: Multiline, style: IStyleData | null | undefined): ICellData => ({
  ...cell,
  p: toRichTextDocument(cell.v, [], fontTextStyleOf(style)),
})

export function wrappedLinesCell(cell: Cell, style: IStyleData | null | undefined): Cell {
  if (isRichMultiline(cell))
    return style?.tb === WrapStrategy.WRAP ? cell : { ...cell, p: joinedDocument(cell.p) }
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
      if (!isMultiline(cell) && !isRichMultiline(cell)) return next(cell)
      // getComposedCellStyle goes through getCell and would re-enter this
      // interceptor; the by-cell-data variant composes from the cell in hand.
      return next(wrappedLinesCell(cell, worksheet.getComposedCellStyleByCellData(row, col, cell)))
    },
  })
  const { writeCellInterceptor: editor } = service
  const shown = editor.intercept(BEFORE_CELL_EDIT, {
    // the last before Univer's own end of the chain (-1), like the entered value below
    priority: -0.5,
    handler: (cell, { worksheet, row, col }, next) => {
      const raw = worksheet.getCellRaw(row, col)
      if (isRichMultiline(raw)) return next({ ...cell, p: raw.p })
      return next(
        isMultiline(cell) && !cell.f && !cell.si
          ? withLines(cell, worksheet.getComposedCellStyle(row, col))
          : cell,
      )
    },
  })
  const entered = editor.intercept(AFTER_CELL_EDIT, {
    // after the number formats and the Region: they would read "5\n6" without its document
    priority: -0.5,
    handler: (cell, { worksheet, row, col }, next) => {
      const raw = worksheet.getCellRaw(row, col)
      const font = fontTextStyleOf(worksheet.getComposedCellStyle(row, col))
      const rich = isRichMultiline(raw)
      if (!cell?.p?.body || !(rich || isMultiline(raw)) || raw.f || raw.si) return next(cell)
      if (!rich && !isPlain(cell.p, font)) return next(cell)
      const v = cell.p.body.dataStream.replace(/\r\n$/, '').replace(/\r/g, '\n')
      return next({ ...cell, p: rich ? cell.p : null, v, t: CellValueType.STRING })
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
