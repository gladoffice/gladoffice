// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { type ICellData, BooleanNumber, type IRange } from '@univerjs/core'
import { CFValueType } from '@univerjs/preset-sheets-conditional-formatting'
import type {
  SetHyperlinkOperation,
  AddConditionalFormatOperation,
  SetDataValidationOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { parseAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { isSheetRemoved, recordHyperlinkEdit } from '../edit-journal'
import { t } from '../i18n/locale'
import type { LazyWorkbookState, UniverWorksheet, UniverRuntime } from '../univer-state'
import type { CfHighlightBuilder } from './conditional-format'

/// Normalizes dialog input into the wire target format: '#Sheet!A1' for
/// internal anchors, a full URL otherwise. Bare domains get https://.
export function normalizeLinkTarget(input: string): string | null {
  const trimmed = input.trim()
  if (trimmed.length === 0 || trimmed.length > 2083) return null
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
  sheetId: string,
  nextProtected: boolean,
): string | null {
  if (isSheetRemoved(state.editJournal, sheetId)) return `Unknown sheet: ${sheetId}`
  const isAdded = state.editJournal.sheets.added.has(sheetId)
  const file = state.sheetProtections.get(sheetId)
  if (!file && !isAdded) {
    return t('appProtectionNeedsIndexed')
  }
  if (!nextProtected && file?.hasPassword) {
    return t('appProtectedWithPassword')
  }
  return null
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
    worksheet.getRange(op.address).setValue({ s: { ul: null, cl: null } } as unknown as ICellData)
    return
  }
  const target = normalizeLinkTarget(op.target)
  if (target === null) {
    throw new Error(
      'set_hyperlink target must be a URL (https://…) or a sheet reference like Sheet1!A1.',
    )
  }
  recordHyperlinkEdit(state.editJournal, sheetId, row, column, target)
  worksheet.getRange(op.address).setValue({
    s: { cl: { rgb: '#0563C1' }, ul: { s: BooleanNumber.TRUE } },
  } as unknown as ICellData)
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
  if (rule.kind === 'colorScale') {
    const stops = [
      rule.minColor,
      ...(rule.midColor === undefined ? [] : [rule.midColor]),
      rule.maxColor,
    ]
    const config = stops.map((color, index) => ({
      index,
      color,
      value:
        index === 0
          ? { type: CFValueType.min }
          : index === stops.length - 1
            ? { type: CFValueType.max }
            : { type: CFValueType.percentile, value: 50 },
    }))
    worksheet.addConditionalFormattingRule(
      builder
        .setColorScale(config as Parameters<typeof builder.setColorScale>[0])
        .setRanges(ranges)
        .build(),
    )
    return
  }
  if (rule.kind === 'dataBar') {
    worksheet.addConditionalFormattingRule(
      builder
        .setDataBar({
          min: { type: CFValueType.min },
          max: { type: CFValueType.max },
          positiveColor: rule.color ?? '#638EC6',
          nativeColor: '#FF555A',
          isShowValue: true,
        } as Parameters<typeof builder.setDataBar>[0])
        .setRanges(ranges)
        .build(),
    )
    return
  }
  let styled = buildAiHighlight(builder, rule)
  if (rule.format.fillColor !== undefined) styled = styled.setBackground(rule.format.fillColor)
  if (rule.format.fontColor !== undefined) styled = styled.setFontColor(rule.format.fontColor)
  if (rule.format.bold) styled = styled.setBold(true)
  if (rule.format.italic) styled = styled.setItalic(true)
  worksheet.addConditionalFormattingRule(styled.setRanges(ranges).build())
}

function buildAiHighlight(
  builder: ReturnType<UniverWorksheet['newConditionalFormattingRule']>,
  rule: Exclude<
    AddConditionalFormatOperation['rule'],
    { kind: 'colorScale' } | { kind: 'dataBar' }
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
): void {
  const range = worksheet.getRange(op.range)
  if (op.validation === null) {
    range.setDataValidation(null)
    return
  }
  const rule = op.validation
  const builder = runtime.univerAPI.newDataValidation()
  const built =
    rule.kind === 'list'
      ? builder.requireValueInList([...rule.values], false, true)
      : rule.kind === 'listRef'
        ? builder.requireValueInRange(worksheet.getRange(rule.range), false, true)
        : rule.kind === 'numberBetween'
          ? builder.requireNumberBetween(rule.min, rule.max)
          : rule.kind === 'dateBetween'
            ? builder.requireDateBetween(new Date(rule.start), new Date(rule.end))
            : rule.kind === 'checkbox'
              ? builder.requireCheckbox()
              : builder.requireFormulaSatisfied(rule.formula)
  range.setDataValidation(built.build())
}
