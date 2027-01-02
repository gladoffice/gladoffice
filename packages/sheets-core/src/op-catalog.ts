// SPDX-License-Identifier: Apache-2.0
import { CHART_COLOR_ALIASES } from '@gladoffice/platform/chart-colors'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'

/** Engine discriminants and their canonical GladOffice spellings. */
const opNames = {
  add_chart: 'addChart',
  add_conditional_format: 'addConditionalFormat',
  add_defined_name: 'addDefinedName',
  add_image: 'addImage',
  add_pivot: 'addPivot',
  add_shape: 'addShape',
  add_sheet: 'addSheet',
  add_sparkline: 'addSparkline',
  add_table: 'addTable',
  add_table_column: 'addTableColumn',
  add_table_row: 'addTableRow',
  apply_cell_style: 'applyCellStyle',
  autofit_col_width: 'autofitColWidth',
  autofit_row_height: 'autofitRowHeight',
  calculate: 'calculate',
  clear_cell: 'clearCell',
  clear_conditional_formats: 'clearConditionalFormats',
  clear_filter: 'clearFilter',
  reapply_filter: 'reapplyFilter',
  clear_range: 'clearRange',
  convert_to_values: 'convertToValues',
  copy_range: 'copyRange',
  delete_cells: 'deleteCells',
  delete_cols: 'deleteCols',
  delete_defined_name: 'deleteDefinedName',
  delete_pivot: 'deletePivot',
  delete_rows: 'deleteRows',
  delete_sheet: 'deleteSheet',
  delete_table: 'deleteTable',
  delete_table_column: 'deleteTableColumn',
  delete_table_row: 'deleteTableRow',
  delete_visual: 'deleteVisual',
  duplicate_sheet: 'duplicateSheet',
  edit_chart: 'editChart',
  edit_pivot: 'editPivot',
  edit_shape: 'editShape',
  fill_range: 'fillRange',
  find_replace: 'findReplace',
  format_range: 'formatRange',
  goal_seek: 'goalSeek',
  group_cols: 'groupCols',
  group_rows: 'groupRows',
  insert_cells: 'insertCells',
  insert_cols: 'insertCols',
  insert_rows: 'insertRows',
  merge_cells: 'mergeCells',
  move_range: 'moveRange',
  move_sheet: 'moveSheet',
  protect_sheet: 'protectSheet',
  protect_workbook: 'protectWorkbook',
  refresh_pivot: 'refreshPivot',
  remove_duplicates: 'removeDuplicates',
  rename_sheet: 'renameSheet',
  set_alt_text: 'setAltText',
  set_allow_edit_ranges: 'setAllowEditRanges',
  set_calculation_mode: 'setCalculationMode',
  set_cell: 'setCell',
  set_col_width: 'setColWidth',
  set_cols_hidden: 'setColsHidden',
  set_data_validation: 'setDataValidation',
  set_filter: 'setFilter',
  set_filter_criteria: 'setFilterCriteria',
  set_formula: 'setFormula',
  set_freeze: 'setFreeze',
  set_hyperlink: 'setHyperlink',
  set_note: 'setNote',
  set_page_setup: 'setPageSetup',
  set_range: 'setRange',
  set_row_height: 'setRowHeight',
  set_rows_hidden: 'setRowsHidden',
  set_sheet_hidden: 'setSheetHidden',
  set_tab_color: 'setTabColor',
  set_theme: 'setTheme',
  sort_range: 'sortRange',
  subtotal: 'subtotal',
  text_to_columns: 'textToColumns',
  unmerge_cells: 'unmergeCells',
} as const satisfies Record<WorkbookOperation['op'], string>

type EngineOpName = keyof typeof opNames
type WithCanonicalName<T extends WorkbookOperation> = T extends WorkbookOperation
  ? Omit<T, 'op'> & { op: (typeof opNames)[T['op']] }
  : never

export type SheetOperation = WithCanonicalName<WorkbookOperation>

const pairs = Object.entries(opNames)
const engineNames = new Map<string, string>(pairs.map(([engine, op]) => [op, engine]))

// editChart's own seriesColors is a series' colour, on a pie too
const { seriesColors: _, ...EDIT_CHART_ALIASES } = CHART_COLOR_ALIASES
const fieldAliases: Partial<Record<string, Record<string, string>>> = {
  addChart: CHART_COLOR_ALIASES,
  editChart: EDIT_CHART_ALIASES,
}

/** The same entries supply aliases to the CLI catalogue and the in-app agent. */
export const sheetOpEntries = pairs.map(([engine, op]) => ({
  op,
  ...(op === engine ? {} : { aliases: [engine] }),
  ...(fieldAliases[op] ? { fieldAliases: fieldAliases[op] } : {}),
}))

export function sheetOpName(engine: string): string {
  return Object.hasOwn(opNames, engine) ? opNames[engine as EngineOpName] : engine
}

/** Use immediately before validation or execution by the upstream workbook DSL. */
export function toEngineSheetOp(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || !('op' in raw) || typeof raw.op !== 'string') return raw
  const engine = engineNames.get(raw.op)
  return engine && engine !== raw.op ? { ...raw, op: engine } : raw
}

/** Use catalogue names when relaying a workbook DSL diagnostic to a client. */
export function sheetOpDiagnostic(message: string): string {
  return message.replace(/\b[a-z]+(?:_[a-z]+)+\b/g, sheetOpName)
}
