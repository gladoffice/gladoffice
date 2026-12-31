// SPDX-License-Identifier: Apache-2.0
// The open workbook for the accessibility check (docs/spec/document-accessibility.md, Part E):
// the file's objects with the session's edits over them.
import { CommandType, ICommandService, type ICellData, type IStyleData } from '@univerjs/core'
import {
  checkCells,
  checkSheets,
  type CellLook,
  type SheetFinding,
} from '@gladoffice/sheets-core/accessibility'
import { pivotAreas } from './sheet-pivots'
import { tablesOn } from './table-references'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/** What the colours of the cells gave, until a cell changes: the panel asks every 0.8 s. */
const cellFindings = new WeakMap<UniverRuntime, { found: SheetFinding[] | null }>()

/** The loaded cells; a text with formats inside is left out. */
function coloursOf(runtime: UniverRuntime, state: LazyWorkbookState): SheetFinding[] {
  let last = cellFindings.get(runtime)
  if (!last) {
    const fresh: { found: SheetFinding[] | null } = { found: null }
    cellFindings.set(runtime, (last = fresh))
    runtime.univer
      .__getInjector()
      .get(ICommandService)
      .onCommandExecuted(({ type }) => {
        if (type === CommandType.MUTATION) fresh.found = null
      })
  }
  const workbook = runtime.univerAPI.getActiveWorkbook()!
  const styles = workbook.getWorkbook().getStyles()
  const look = (style: unknown): CellLook => {
    const { cl, bg, fs, bl, n } = (styles.getStyleByCell({ s: style } as ICellData) ??
      {}) as IStyleData
    return {
      color: cl?.rgb ?? undefined,
      fill: bg?.rgb ?? undefined,
      size: fs,
      bold: bl === 1,
      format: n?.pattern,
    }
  }
  return (last.found ??= workbook
    .getSheets()
    .filter((sheet) => !sheet.isSheetHidden())
    .flatMap((sheet) => {
      const id = sheet.getSheetId()
      return checkCells({
        id,
        name: sheet.getSheetName(),
        each: (visit) =>
          sheet
            .getSheet()
            .getCellMatrix()
            .forValue((row, column, cell) => {
              if (cell?.s && !cell.p && (cell.v ?? '') !== '') visit(row, column, cell.s, cell.v)
            }),
        look,
        painted: [
          ...tablesOn(state, id).flatMap(({ area }) => area ?? []),
          ...pivotAreas(state, id),
          ...sheet.getConditionalFormattingRules().flatMap(({ ranges }) => ranges),
        ],
      })
    }))
}

export function workbookAccessibility(
  runtime: UniverRuntime | null,
  state: LazyWorkbookState | null,
): SheetFinding[] {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!runtime || !workbook || !state) return []
  const { visualAdds, visualEdits } = state.editJournal
  const visuals = [...state.file.visuals, ...visualAdds].flatMap((visual) => {
    const edit = visualEdits.get(visual.id)
    if (edit?.remove) return []
    const { fromRow, fromColumn, toRow, toColumn } = edit?.anchor ?? visual.anchor
    return {
      id: visual.id,
      sheetId: visual.sheetId,
      kind: visual.kind,
      altText: edit?.altText ?? visual.altText,
      area: { startRow: fromRow, startColumn: fromColumn, endRow: toRow, endColumn: toColumn },
      inGroup: visual.drawingIndex === undefined && !visualAdds.includes(visual),
    }
  })
  const found = checkSheets(
    workbook.getSheets().map((sheet) => {
      const id = sheet.getSheetId()
      return {
        id,
        name: sheet.getSheetName(),
        hidden: sheet.isSheetHidden(),
        visuals: visuals.filter(({ sheetId }) => sheetId === id),
        tables: tablesOn(state, id).flatMap(({ name, area, headers }) =>
          area ? { name, area, headers } : [],
        ),
        filter: sheet.getFilter()?.getRange().getRange(),
        merges: sheet.getMergeData().map((merge) => merge.getRange()),
      }
    }),
  )
  return [...found, ...coloursOf(runtime, state)]
}
