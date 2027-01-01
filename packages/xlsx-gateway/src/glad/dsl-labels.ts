// SPDX-License-Identifier: Apache-2.0
// What the preview says of our operations, and of what ours can do more; upstream's labels say the
// rest (domain/workbook-dsl.ts).
import { columnIndex, columnLabel } from '../domain/cell-address'
import * as theirs from '../domain/workbook-dsl'
import { sortKeys, sortKeysLabel } from './sort-keys'
import type {
  CopyRangeOperation,
  DvRule,
  EditChartOperation,
  FormatRangeOperation,
  GoalSeekOperation,
  LayoutOperation,
  RemoveDuplicatesOperation,
  SortRangeOperation,
  StructuralOperation,
  TextToColumnsOperation,
} from './workbook-dsl'

export function copyOpLabel(op: CopyRangeOperation): string {
  const special = [
    op.paste && op.paste !== 'all' ? `${op.paste} only` : '',
    op.transpose ? 'transposed' : '',
  ].filter(Boolean)
  return theirs.copyOpLabel(op) + (special.length ? ` (${special.join(', ')})` : '')
}

export function removeDuplicatesOpLabel(op: RemoveDuplicatesOperation): string {
  const columns = op.columns ? ` comparing ${op.columns.join(', ')}` : ''
  return `Remove duplicate rows in ${op.range}${columns}${op.hasHeader ? ' (header kept)' : ''}`
}

export function goalSeekOpLabel(op: GoalSeekOperation): string {
  return `Goal seek ${op.setCell} = ${op.toValue} by changing ${op.byCell}`
}

export function textToColumnsOpLabel(op: TextToColumnsOperation): string {
  const at = op.delimiter === 'custom' ? `"${op.custom ?? ''}"` : op.delimiter
  return `Split ${op.range} into columns at ${at}`
}

export function sortOpLabel(op: SortRangeOperation): string {
  return `Sort ${op.range} by ${sortKeysLabel(sortKeys(op))}`
}

export function formatOpLabel(op: FormatRangeOperation): string {
  const { border } = op.format
  // upstream's border has no line style: it stands with the edges it names
  const format =
    border?.style && border.type !== 'none'
      ? { ...op.format, border: { ...border, type: `${border.type} ${border.style}` } }
      : op.format
  return theirs.formatOpLabel({ ...op, format } as theirs.FormatRangeOperation)
}

export function layoutOpLabel(op: LayoutOperation): string {
  switch (op.op) {
    case 'group_rows': {
      const span = op.count === 1 ? `row ${op.row}` : `rows ${op.row}–${op.row + op.count - 1}`
      return `${outlineActionLabel(op.action)} ${span}`
    }
    case 'group_cols': {
      const span =
        op.count === 1
          ? `column ${op.column}`
          : `columns ${op.column}–${columnLabel(columnIndex(op.column) + op.count - 1)}`
      return `${outlineActionLabel(op.action)} ${span}`
    }
    case 'set_calculation_mode':
      return `Calculation ${op.mode}`
    case 'calculate':
      return op.sheetId === undefined ? 'Calculate now' : `Calculate sheet ${op.sheetId}`
    case 'set_theme':
      return `Theme ${[
        op.theme && `preset ${op.theme}`,
        op.colors && `colors ${op.colors}`,
        op.fonts && `fonts ${op.fonts}`,
      ]
        .filter(Boolean)
        .join(', ')}`
    case 'set_alt_text':
      return `Alternative text of ${op.visualId}: ${op.text ?? 'decorative'}`
    case 'set_tab_color':
      return op.color === null ? 'Remove tab color' : `Tab color ${op.color}`
    case 'protect_workbook':
      return op.protected ? 'Protect workbook structure' : 'Unprotect workbook structure'
    case 'set_allow_edit_ranges':
      return op.ranges.length === 0
        ? 'Remove allow-edit ranges'
        : `Allow edit ranges: ${op.ranges.map((entry) => `${entry.name} ${entry.range}`).join(', ')}`
    case 'autofit_row_height':
      return op.count === 1
        ? `AutoFit row ${op.row} height`
        : `AutoFit rows ${op.row}–${op.row + op.count - 1} height`
    case 'autofit_col_width':
      return op.count === 1
        ? `AutoFit column ${op.column} width`
        : `AutoFit columns ${op.column}–${columnLabel(columnIndex(op.column) + op.count - 1)} width`
    case 'edit_chart':
      return editChartLabel(op)
    case 'edit_pivot': {
      const rows = Array.isArray(op.rowFields) ? op.rowFields : [op.rowFields]
      const columns =
        op.columnField === undefined
          ? []
          : Array.isArray(op.columnField)
            ? op.columnField
            : [op.columnField]
      return (
        `Edit pivot at ${op.cell} (rows: ${rows.join(' > ')}` +
        `${columns.length > 0 ? `, columns: ${columns.join(' > ')}` : ''}, ` +
        `values: ${op.values.map((value) => `${value.agg} ${value.field}`).join(', ')})`
      )
    }
    case 'delete_pivot':
      return op.name ? `Delete PivotTable "${op.name}"` : `Delete the PivotTable at ${op.cell}`
    case 'clear_filter':
      if (!op.tableName) break
      return `Clear the filter of table "${op.tableName}"`
    case 'reapply_filter':
      return 'Reapply filters'
    case 'set_filter_criteria':
      if (op.conditions)
        return `Filter column ${op.column} by ${op.conditions.filters
          .map((filter) => `${filter.operator} ${filter.value}`)
          .join(op.conditions.and ? ' and ' : ' or ')}`
      return theirs.layoutOpLabel({ ...op, values: op.values ?? null })
    case 'add_conditional_format':
      if (op.rule.kind !== 'iconSet') break
      return `Conditional format ${op.range}: icon set ${op.rule.icons}`
    case 'clear_conditional_formats':
      return op.range ? `Clear conditional formats on ${op.range}` : 'Clear conditional formats'
    case 'set_data_validation': {
      const rule = op.validation && dvRuleLabel(op.validation)
      if (!rule) break
      return `Data validation ${op.range}: ${rule}`
    }
  }
  return theirs.layoutOpLabel(op as theirs.LayoutOperation)
}

function outlineActionLabel(
  action: Extract<LayoutOperation, { op: 'group_rows' }>['action'],
): string {
  switch (action ?? 'group') {
    case 'group':
      return 'Group'
    case 'ungroup':
      return 'Ungroup'
    case 'hide_detail':
      return 'Hide detail of'
    case 'show_detail':
      return 'Show detail of'
  }
}

/** The kinds of rule that only we have */
function dvRuleLabel(rule: DvRule): string | null {
  switch (rule.kind) {
    case 'number':
    case 'date':
    case 'textLength':
      return `${rule.kind === 'number' && rule.integer ? 'whole number' : rule.kind} ${rule.operator} ${rule.value}${rule.value2 === undefined ? '' : ` and ${rule.value2}`}`
    case 'any':
      return 'any value'
  }
  return null
}

function editChartLabel(op: EditChartOperation): string {
  const parts: string[] = []
  if (op.valueAxis !== undefined) {
    const bound = (value: number | null | undefined) =>
      value === undefined ? undefined : value === null ? 'auto' : String(value)
    const min = bound(op.valueAxis.min)
    const max = bound(op.valueAxis.max)
    const unit = bound(op.valueAxis.majorUnit)
    parts.push(
      `value axis ${[min === undefined ? '' : `min ${min}`, max === undefined ? '' : `max ${max}`, unit === undefined ? '' : `major unit ${unit}`].filter(Boolean).join(', ')}`,
    )
  }
  for (const [index, axis] of Object.entries(op.seriesAxis ?? {})) {
    parts.push(`series ${index} on the ${axis} axis`)
  }
  for (const [index, line] of Object.entries(op.trendlines ?? {})) {
    const kind = typeof line === 'string' ? line : line.type
    parts.push(
      kind === 'none' ? `remove series ${index} trendline` : `series ${index} ${kind} trendline`,
    )
  }
  for (const [index, bars] of Object.entries(op.errorBars ?? {})) {
    parts.push(
      bars === 'none'
        ? `remove series ${index} error bars`
        : `series ${index} ${bars.type}${bars.value === undefined ? '' : ` ${bars.value}`} error bars`,
    )
  }
  if (op.colors) parts.push(`colors ${Object.values(op.colors).join(', ')}`)
  if (op.switchRowColumn) parts.push('switch rows and columns')
  for (const entry of op.seriesData ?? []) {
    const detail = [
      entry.name === undefined ? '' : `name "${entry.name}"`,
      entry.valuesRange === undefined ? '' : `values ${entry.valuesRange}`,
      entry.categoriesRange === undefined ? '' : `categories ${entry.categoriesRange}`,
    ]
      .filter(Boolean)
      .join(' ')
    parts.push(entry.remove ? `remove series #${entry.index}` : `series #${entry.index} ${detail}`)
  }
  const { seriesData: _, ...others } = op
  const said = theirs.layoutOpLabel(others)
  // upstream's parts come first; without one its text ends at the colon
  return said + (said.endsWith(': ') || !parts.length ? '' : ', ') + parts.join(', ')
}

export function structuralOpLabel(op: StructuralOperation): string {
  switch (op.op) {
    case 'insert_cells':
      return `Insert cells ${op.range}, shifting cells ${op.shift}`
    case 'delete_cells':
      return `Delete cells ${op.range}, shifting cells ${op.shift}`
    case 'subtotal':
      return `Subtotal ${op.range}: ${op.function} of ${op.columns.join(', ')} at each change in ${op.groupBy}`
  }
  return theirs.structuralOpLabel(op)
}
