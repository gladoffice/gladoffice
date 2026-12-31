// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// What OK in the PivotTable dialog does; it loads with the dialog.
import type { AddPivotOperation } from '@gladoffice/xlsx-gateway/glad/workbook-dsl'
import type { OoXmlPivotConfig, PivotField } from './dialog-models'
import { journalSize } from './edit-journal'
import { t } from './i18n/locale'
import { replotPivotCharts } from './pivot-chart-replot'
import { panelsAfterPivotEdit, pivotFieldOptions, type PivotActionContext } from './pivot-actions'
import { inOneStep } from './undo-batch'
import { applyAiPivotAdd } from './workbook-ops'

function pivotConfigToOpParts(
  config: OoXmlPivotConfig,
  fields: readonly PivotField[],
):
  | string
  | Pick<AddPivotOperation, 'rowFields' | 'columnField' | 'groupings' | 'filters' | 'values'> {
  // Multi-level rows: mapped to field captions in the dialog's order (outer
  // first).
  const rowFieldLabels: string[] = []
  for (const rowFieldIndex of config.rowFieldIndices) {
    const label = fields[rowFieldIndex]?.label
    if (!label) return t('appInvalidRowField')
    rowFieldLabels.push(label)
  }
  if (rowFieldLabels.length === 0) return t('appNeedRowField')
  // Multi-level columns: mapped to field captions in the dialog's order (outer
  // first); empty array = no column dimension.
  const columnFieldLabels: string[] = []
  for (const colFieldIndex of config.colFieldIndices) {
    const label = fields[colFieldIndex]?.label
    if (!label) return t('appInvalidColumnField')
    columnFieldLabels.push(label)
  }
  // Grouping modes: field index → field caption (DSL groupings reference
  // fields by caption).
  const groupingEntries: NonNullable<AddPivotOperation['groupings']> = []
  for (const { fieldIndex: groupedField, rule } of config.groupings) {
    const label = fields[groupedField]?.label
    if (!label) return t('appInvalidGroupField')
    groupingEntries.push(
      rule.kind === 'date'
        ? { kind: 'date', field: label, dateUnit: rule.dateUnit }
        : { kind: 'range', field: label, rangeStep: rule.rangeStep },
    )
  }
  // Filters: label filters by field caption; value filters apply to the
  // level-1 row field.
  const filterOps: NonNullable<AddPivotOperation['filters']> = []
  for (const { fieldIndex: filteredField, rule } of config.labelFilters) {
    const label = fields[filteredField]?.label
    if (!label) return t('appInvalidLabelFilterField')
    filterOps.push({ kind: 'label', field: label, op: rule.op, value: rule.value.trim() })
  }
  for (const { valueIndex, rule } of config.valueFilters) {
    filterOps.push({
      kind: 'value',
      field: rowFieldLabels[0]!,
      valueIndex,
      op: rule.op,
      ...(rule.count !== undefined ? { count: rule.count } : {}),
      ...(rule.from !== undefined ? { from: rule.from } : {}),
      ...(rule.to !== undefined ? { to: rule.to } : {}),
    })
  }
  let valueFields: AddPivotOperation['values']
  try {
    valueFields = config.values.map((v) => {
      // Calculated fields: field is the new field name, aggregation fixed to
      // sum, formula passed to the DSL verbatim.
      if (v.formula !== undefined) {
        return {
          field: (v.calcName ?? '').trim(),
          agg: 'sum' as const,
          formula: v.formula.trim(),
          ...(v.showDataAs !== undefined ? { showDataAs: v.showDataAs } : {}),
        }
      }
      const label = fields[v.fieldIndex]?.label
      if (!label) throw new Error(t('appInvalidValueFieldIndex', { index: v.fieldIndex }))
      return {
        field: label,
        agg: v.agg,
        ...(v.showDataAs !== undefined ? { showDataAs: v.showDataAs } : {}),
        ...(v.numFmt !== undefined ? { numFmt: v.numFmt } : {}),
      }
    })
  } catch (error) {
    return error instanceof Error ? error.message : t('appInvalidValueField')
  }
  return {
    rowFields: rowFieldLabels,
    ...(columnFieldLabels.length > 0 ? { columnField: columnFieldLabels } : {}),
    ...(groupingEntries.length > 0 ? { groupings: groupingEntries } : {}),
    ...(filterOps.length > 0 ? { filters: filterOps } : {}),
    values: valueFields,
  }
}

export function handleCreatePivot(
  ctx: PivotActionContext,
  config: OoXmlPivotConfig,
): string | null {
  const runtime = ctx.univerRef.current
  if (!runtime) return t('appWorkbookNotReady')
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  if (!workbook || !worksheet) return t('appOpenWorkbookFirst')
  const state = ctx.lazyWorkbookRef.current
  if (!state) return t('appOpenXlsxFirst')
  const sheetId = worksheet.getSheetId()
  const parts = pivotConfigToOpParts(config, pivotFieldOptions(ctx, config.sourceRange))
  if (typeof parts === 'string') return parts
  try {
    inOneStep(runtime, state, () =>
      applyAiPivotAdd(runtime, state, {
        op: 'add_pivot',
        sheetId,
        sourceRange: config.sourceRange,
        targetCell: config.targetCell || 'A1',
        ...parts,
      }),
    )
    ctx.setPendingEdits(journalSize(state.editJournal), `${sheetId} a new pivot table`)
    ctx.setMessage(t('appPivotCreated', { cell: config.targetCell || 'A1' }))
    return null
  } catch (e) {
    return e instanceof Error ? e.message : t('appPivotCreateFailed')
  }
}

export function handleEditPivotApply(
  ctx: PivotActionContext,
  config: OoXmlPivotConfig,
): string | null {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  const context = ctx.pivotEditContextRef.current
  if (!runtime || !state || !context) return t('appWorkbookNotReady')
  const parts = pivotConfigToOpParts(config, context.fields)
  if (typeof parts === 'string') return parts
  try {
    inOneStep(runtime, state, () => {
      applyAiPivotAdd(
        runtime,
        state,
        {
          op: 'add_pivot',
          sheetId: context.sourceSheetId,
          ...(context.targetSheetId === context.sourceSheetId
            ? {}
            : { targetSheetId: context.targetSheetId }),
          sourceRange: context.sourceRange,
          targetCell: config.targetCell,
          ...parts,
        },
        {
          pivotPath: context.pivotPath,
          cachePath: context.cachePath,
          oldBounds: context.oldBounds,
        },
      )
      panelsAfterPivotEdit(ctx, context.pivotPath)
      replotPivotCharts(ctx, context.targetSheetId, context.pivotPath)
    })
    ctx.setPendingEdits(journalSize(state.editJournal), `${context.targetSheetId} pivot table`)
    ctx.setMessage(t('appPivotLayoutUpdated'))
    return null
  } catch (error) {
    return error instanceof Error ? error.message : t('appPivotEditFailed')
  }
}
