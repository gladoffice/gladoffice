// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { type IRange, DataValidationRenderMode } from '@univerjs/core'
import { fileDvRuleModel } from '@gladoffice/sheets-core/data-validation'
import type { WorkbookDvState, WorkbookRangeResult, WorkbookFile } from '../../shared/desktop-api'
import { isSheetRemoved } from '../edit-journal'
import { type UniverRuntime, type LazyWorkbookState, journalSuppression } from '../univer-state'
import { columnLetter } from './visuals'

/// Snapshots the full data-validation rule set of every dirty sheet (same
/// recipe as CF: Univer's rule JSON is the wire format, mapped strictly by
/// the gateway, failing closed on unrepresentable shapes).
export function collectDvStates(
  runtime: UniverRuntime | null,
  state: LazyWorkbookState,
): WorkbookDvState[] {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!workbook) return []
  const states: WorkbookDvState[] = []
  for (const sheetId of state.editJournal.dvDirty) {
    if (isSheetRemoved(state.editJournal, sheetId)) continue
    const worksheet = workbook.getSheetBySheetId(sheetId)
    if (!worksheet) continue
    const rules = (
      worksheet as unknown as {
        getDataValidations(): { rule: Record<string, unknown> & { ranges?: IRange[] } }[]
      }
    ).getDataValidations()
    states.push({
      sheetId,
      rules: rules.map(({ rule }) => {
        const { ranges, ...rest } = rule
        return {
          ranges: (ranges ?? []).map((range) => ({
            startRow: range.startRow,
            endRow: range.endRow,
            startColumn: range.startColumn,
            endColumn: range.endColumn,
          })),
          rule: rest,
        }
      }),
    })
  }
  return states
}

/// Installs the file's validation rules verbatim into Univer's model — the
/// model is the wire format for the declarative save, so install fidelity IS
/// save fidelity. Only called once indexing completes; marking the sheet even
/// when it has no rules unlocks DV editing (the gate above).
export function applyDataValidations(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  rules: WorkbookRangeResult['dataValidations'],
): void {
  if (state.appliedDvSheets.has(sheetId)) return
  state.appliedDvSheets.add(sheetId)
  const unitId = `file-${state.file.sha256}`
  journalSuppression.active = true
  try {
    for (const [index, rule] of rules.entries()) {
      const mapped = toUniverDvRule(rule, `file-dv-${sheetId}-${index}`, state.file)
      if (!mapped) continue
      try {
        runtime.univerAPI.syncExecuteCommand('data-validation.mutation.addRule', {
          unitId,
          subUnitId: sheetId,
          rule: mapped,
        })
      } catch {
        // Unsupported validation shapes must not break streaming.
      }
    }
  } finally {
    journalSuppression.active = false
  }
}

/// File rule → Univer IDataValidationRule (sheets-core's `fileDvRuleModel`), a list's table
/// reference resolved against the workbook.
export function toUniverDvRule(
  rule: WorkbookRangeResult['dataValidations'][number],
  uid: string,
  file?: DvListSourceContext,
): Record<string, unknown> | null {
  const model = fileDvRuleModel(rule, (source) => resolveDvListSource(source, file))
  if (!model) return null
  // the save writes Univer's checkbox as this list (xlsx-dv.ts), which Excel keeps as a
  // dropdown; the file has no other mark, so the editor shows every such list as a checkbox
  if (model.type === 'list' && rule.formulas[0]?.trim() === '"1,0"') {
    const { formula1: _items, showDropDown: _dropdown, ...rest } = model
    return { uid, ...rest, type: 'checkbox' }
  }
  return {
    uid,
    ...model,
    // Text mode keeps the cell's own look; the app overlays only the dropdown arrow.
    ...(model.type === 'list' ? { renderMode: DataValidationRenderMode.TEXT } : {}),
  }
}

type DvListSourceContext = Pick<WorkbookFile, 'definedNames' | 'sheets'>

/// A list source that is a structured reference (`tblStaff[NAME]`) or a
/// defined name aliasing one: Univer's engine has neither, so rewrite it to
/// the column's data rows on its sheet. Anything else stays verbatim.
export function resolveDvListSource(source: string, file?: DvListSourceContext): string {
  if (!file) return source
  let target = source.trim()
  if (/^[A-Za-z_\\][\w.\\]*$/.test(target)) {
    const defined = file.definedNames.find(
      (candidate) => candidate.name.toLowerCase() === target.toLowerCase(),
    )
    if (!defined) return source
    target = defined.formula.trim()
  }
  const match = /^([A-Za-z_][\w.]*)\[\[?([^\]]+?)\]?\]$/.exec(target)
  if (!match) return source
  const tableName = match[1] ?? ''
  const columnName = match[2] ?? ''
  for (const sheet of file.sheets) {
    for (const table of sheet.tables) {
      if (table.name?.toLowerCase() !== tableName.toLowerCase()) continue
      const column =
        table.columns?.findIndex((name) => name.toLowerCase() === columnName.toLowerCase()) ?? -1
      const firstRow = table.range.startRow + table.headerRowCount
      const lastRow = table.range.endRow - (table.totalsRowCount ?? 0)
      if (column < 0 || firstRow > lastRow) return source
      const letter = columnLetter(table.range.startColumn + column)
      const sheetName = sheet.name.replaceAll("'", "''")
      return `'${sheetName}'!$${letter}$${firstRow + 1}:$${letter}$${lastRow + 1}`
    }
  }
  return source
}
