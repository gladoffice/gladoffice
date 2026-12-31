// SPDX-License-Identifier: Apache-2.0
// The open workbook for the accessibility check (docs/spec/document-accessibility.md, Part E):
// the file's objects with the session's edits over them.
import { checkSheets, type SheetFinding } from '@gladoffice/sheets-core/accessibility'
import { tablesOn } from './table-references'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

export function workbookAccessibility(
  runtime: UniverRuntime | null,
  state: LazyWorkbookState | null,
): SheetFinding[] {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!workbook || !state) return []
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
  return checkSheets(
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
}
