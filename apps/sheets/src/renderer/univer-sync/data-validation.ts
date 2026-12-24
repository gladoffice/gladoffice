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
import { isSheetRemoved } from '../edit-journal'
import { rulesNow } from '../moved-file-state'
import { type UniverRuntime, type LazyWorkbookState, journalSuppression } from '../univer-state'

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
    for (const [index, rule] of rulesNow(state, sheetId, 'validation', rules).entries()) {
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
