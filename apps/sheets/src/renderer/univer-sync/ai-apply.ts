// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { BooleanNumber, type IRange } from '@univerjs/core'
import type {
  SetHyperlinkOperation,
  ProtectSheetOperation,
  AddConditionalFormatOperation,
  SetDataValidationOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { parseAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { protectSheetRefusal } from '@gladoffice/xlsx-gateway/glad/sheet-protection-wish'
import { isSheetRemoved, recordHyperlinkEdit } from '../edit-journal'
import { t } from '../i18n/locale'
import type { LazyWorkbookState, UniverWorksheet, UniverRuntime } from '../univer-state'
import { cfScaleRule } from '@gladoffice/sheets-core/cf-scale-rules'
import { dvRuleModel } from '@gladoffice/sheets-core/data-validation'
import {
  patchBuiltHighlightRule,
  type BuiltHighlightRule,
  type CfHighlightBuilder,
} from './conditional-format'
import { setRangeStyleKey } from './load'

/// 2,083 characters with the https:// a bare domain gets
const LINK_MAX = 2083 - 'https://'.length

/// Normalizes dialog input into the wire target format: '#Sheet!A1' for
/// internal anchors, a full URL otherwise. Bare domains get https://.
export function normalizeLinkTarget(input: string): string | null {
  const trimmed = input.trim()
  if (trimmed.length === 0 || trimmed.length > LINK_MAX) return null
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed
  if (/^#?'?[^'!]+'?!\$?[A-Za-z]{1,3}\$?[0-9]+$/.test(trimmed)) {
    return trimmed.startsWith('#') ? trimmed : `#${trimmed}`
  }
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(trimmed)) return `https://${trimmed}`
  return null
}

/// Effective workbook structure lock: the session's desired state when
/// toggled, else the file's. Gates sheet add/remove/rename/reorder/hide.
export function workbookStructureLocked(state: LazyWorkbookState | null): boolean {
  if (!state) return false
  return (
    state.editJournal.workbookProtection.desired ??
    state.file.workbookProtection?.lockStructure ??
    false
  )
}

/// Shared by propose (fail early) and apply (fail closed) for protect_sheet.
export function protectSheetGuard(
  state: LazyWorkbookState,
  op: ProtectSheetOperation,
): string | null {
  const { sheetId } = op
  if (isSheetRemoved(state.editJournal, sheetId)) return `Unknown sheet: ${sheetId}`
  const isAdded = state.editJournal.sheets.added.has(sheetId)
  const file = state.sheetProtections.get(sheetId)
  if (!file && !isAdded) {
    return t('appProtectionNeedsIndexed')
  }
  if (!op.protected && file?.hasPassword) {
    return t('appProtectedWithPassword')
  }
  return protectSheetRefusal(op, file?.hasPassword ?? false)
}

/// Same journal write + link styling as the Insert Link menu action.
export function applyAiHyperlink(
  state: LazyWorkbookState,
  worksheet: UniverWorksheet,
  op: SetHyperlinkOperation,
): void {
  const sheetId = worksheet.getSheetId()
  const { row, column } = parseAddress(op.address)
  if (op.target === null) {
    recordHyperlinkEdit(state.editJournal, sheetId, row, column, null)
    state.hyperlinkTargets.get(sheetId)?.delete(`${row}:${column}`)
    const range = worksheet.getRange(op.address)
    setRangeStyleKey(range, 'ul', null)
    setRangeStyleKey(range, 'cl', null)
    return
  }
  const target = normalizeLinkTarget(op.target)
  if (target === null) {
    throw new Error(
      'set_hyperlink target must be a URL (https://…) or a sheet reference like Sheet1!A1.',
    )
  }
  recordHyperlinkEdit(state.editJournal, sheetId, row, column, target)
  const range = worksheet.getRange(op.address)
  setRangeStyleKey(range, 'cl', { rgb: '#0563C1' })
  setRangeStyleKey(range, 'ul', { s: BooleanNumber.TRUE })
}

export function applyAiConditionalFormat(
  worksheet: UniverWorksheet,
  op: AddConditionalFormatOperation,
): void {
  const bounds = parseRange(op.range)
  const ranges: IRange[] = [
    {
      startRow: bounds.startRow,
      startColumn: bounds.startColumn,
      endRow: bounds.endRow,
      endColumn: bounds.endColumn,
    },
  ]
  const builder = worksheet.newConditionalFormattingRule()
  const rule = op.rule
  if (rule.kind === 'colorScale' || rule.kind === 'dataBar' || rule.kind === 'iconSet') {
    // The same rule model the CLI saves (cf-scale-rules.ts), so both write one file.
    const scale = cfScaleRule(rule) as { type: string; config: unknown; isShowValue?: boolean }
    type Builder = typeof builder
    const built =
      scale.type === 'colorScale'
        ? builder.setColorScale(scale.config as Parameters<Builder['setColorScale']>[0])
        : scale.type === 'dataBar'
          ? builder.setDataBar({
              ...(scale.config as object),
              isShowValue: scale.isShowValue,
            } as Parameters<Builder['setDataBar']>[0])
          : builder.setIconSet({
              iconConfigs: scale.config,
              isShowValue: scale.isShowValue,
            } as Parameters<Builder['setIconSet']>[0])
    worksheet.addConditionalFormattingRule(built.setRanges(ranges).build())
    return
  }
  let styled = buildAiHighlight(builder, rule)
  if (rule.format.fillColor !== undefined) styled = styled.setBackground(rule.format.fillColor)
  if (rule.format.fontColor !== undefined) styled = styled.setFontColor(rule.format.fontColor)
  if (rule.format.bold) styled = styled.setBold(true)
  if (rule.format.italic) styled = styled.setItalic(true)
  const built = styled.setRanges(ranges).build()
  if (rule.kind === 'blank')
    patchBuiltHighlightRule(
      built.rule as BuiltHighlightRule,
      rule.blank ? 'containsBlanks' : 'notContainsBlanks',
      undefined,
    )
  worksheet.addConditionalFormattingRule(built)
}

function buildAiHighlight(
  builder: ReturnType<UniverWorksheet['newConditionalFormattingRule']>,
  rule: Exclude<
    AddConditionalFormatOperation['rule'],
    { kind: 'colorScale' } | { kind: 'dataBar' } | { kind: 'iconSet' }
  >,
): CfHighlightBuilder {
  switch (rule.kind) {
    case 'number':
      switch (rule.operator) {
        case 'greaterThan':
          return builder.whenNumberGreaterThan(rule.value)
        case 'greaterThanOrEqual':
          return builder.whenNumberGreaterThanOrEqualTo(rule.value)
        case 'lessThan':
          return builder.whenNumberLessThan(rule.value)
        case 'lessThanOrEqual':
          return builder.whenNumberLessThanOrEqualTo(rule.value)
        case 'equal':
          return builder.whenNumberEqualTo(rule.value)
        case 'notEqual':
          return builder.whenNumberNotEqualTo(rule.value)
        case 'between':
          return builder.whenNumberBetween(rule.value, rule.value2 ?? rule.value)
        case 'notBetween':
          return builder.whenNumberNotBetween(rule.value, rule.value2 ?? rule.value)
      }
      break
    case 'text':
      switch (rule.operator) {
        case 'contains':
          return builder.whenTextContains(rule.text)
        case 'notContains':
          return builder.whenTextDoesNotContain(rule.text)
        case 'beginsWith':
          return builder.whenTextStartsWith(rule.text)
        case 'endsWith':
          return builder.whenTextEndsWith(rule.text)
      }
      break
    case 'blank':
      return rule.blank ? builder.whenCellEmpty() : builder.whenCellNotEmpty()
    case 'duplicate':
      return rule.unique ? builder.setUniqueValues() : builder.setDuplicateValues()
    case 'top10':
      return builder.setRank({
        isBottom: rule.bottom === true,
        isPercent: rule.percent === true,
        value: rule.rank,
      })
    case 'formula':
      return builder.whenFormulaSatisfied(rule.formula)
  }
  throw new Error('Unsupported conditional-format rule.')
}

export function applyAiDataValidation(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  op: SetDataValidationOperation,
  date1904 = false,
): void {
  const range = worksheet.getRange(op.range)
  if (op.validation === null) {
    range.setDataValidation(null)
    return
  }
  // the CLI's model (sheets-core), so both write one file: a list as the file's comma list
  // and a sheet-local reference, as a file's rules are installed (data-validation.ts);
  // setOptions assigns every field of the rule, the criteria too
  const builder = runtime.univerAPI
    .newDataValidation()
    .setOptions(dvRuleModel(op.validation, date1904))
  range.setDataValidation(builder.build())
}
