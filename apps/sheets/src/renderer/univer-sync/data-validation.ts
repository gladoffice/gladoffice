// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { type IRange, DataValidationRenderMode } from '@univerjs/core'
import {
  type DvListSourceContext,
  fileDvRuleModel,
  resolveDvListSource,
} from '@gladoffice/sheets-core/data-validation'
import { dvListText } from '@gladoffice/xlsx-gateway/glad/dv-list'
import { t } from '../i18n/locale'
import type { WorkbookDvState, WorkbookRangeResult } from '../../shared/desktop-api'
import { replayedSheets } from '../edit-journal-moves'
import { isSheetRemoved } from '../edit-journal'
import { formulaNow, validationsNow } from '../moved-file-state'
import { type UniverRuntime, type LazyWorkbookState, journalSuppression } from '../univer-state'
import { collectDefinedNamesState } from './names-notes'

/** A list the file gives as a table's column or a name for one, and the cells that reads. */
type TableList = { readonly source: string; readonly cells: string }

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
  const names = collectDefinedNamesState(runtime, state)
  // the cells would stop growing with the table: they are written only for a list that was
  // changed or whose name is gone
  const isAsInFile = ({ source, cells }: TableList, formula: unknown) =>
    formula === `=${formulaNow(state, cells)}` &&
    (names === null ||
      source.includes('[') ||
      names.names.some(({ name }) => name.toLowerCase() === source.toLowerCase()))
  for (const sheetId of replayedSheets(state.editJournal, state.editJournal.dvDirty)) {
    if (isSheetRemoved(state.editJournal, sheetId)) continue
    const worksheet = workbook.getSheetBySheetId(sheetId)
    if (!worksheet) continue
    const rules = (
      worksheet as unknown as {
        getDataValidations(): {
          rule: Record<string, unknown> & { ranges?: IRange[]; tableList?: TableList }
        }[]
      }
    ).getDataValidations()
    states.push({
      sheetId,
      rules: rules.map(({ rule }) => {
        const { ranges, tableList, ...rest } = rule
        if (tableList && isAsInFile(tableList, rest.formula1))
          rest.formula1 = `=${tableList.source}`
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
    for (const [index, rule] of validationsNow(state, sheetId, rules).entries()) {
      const mapped = toUniverDvRule(rule, `file-dv-${sheetId}-${index}`, state.file)
      if (!mapped) continue
      const list = mapped.tableList as TableList | undefined
      if (list) mapped.formula1 = `=${formulaNow(state, list.cells)}`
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
  let tableList: TableList | undefined
  const model = fileDvRuleModel(rule, (source) => {
    const cells = resolveDvListSource(source, file)
    if (cells !== source) tableList = { source, cells }
    return cells
  })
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
    ...(tableList && { tableList }),
    // Text mode keeps the cell's own look; the app overlays only the dropdown arrow.
    renderMode: DataValidationRenderMode.TEXT,
  }
}

/** What the saved file lacks of the sheets' dropdown lists, a sentence for each kind of loss. */
export function dvListLosses(
  runtime: UniverRuntime | null,
  states: readonly WorkbookDvState[],
): string[] {
  const left: string[] = []
  const single: string[] = []
  for (const { sheetId, rules } of states) {
    const sheet = runtime?.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
    if (!sheet) continue
    for (const { ranges, rule } of rules) {
      const multiple = rule.type === 'listMultiple'
      if (rule.type !== 'list' && !multiple) continue
      const held = dvListText(String(rule.formula1 ?? '')) !== null
      if (held && !multiple) continue
      const cells = ranges.map((range) => sheet.getRange(range).getA1Notation())
      const places = held ? single : left
      places.push(`${sheet.getSheetName()}!${cells.join(',')}`)
    }
  }
  return [
    ...(left.length ? [t('appDvListLeftOut', { places: left.join(', ') })] : []),
    ...(single.length ? [t('appDvMultipleSaved', { places: single.join(', ') })] : []),
  ]
}
