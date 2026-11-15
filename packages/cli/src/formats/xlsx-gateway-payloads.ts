// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type {
  DefinedNameEntry,
  DefinedNamesState,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-defined-names'
import type { SheetFilterState } from '@gladoffice/xlsx-gateway/gateway/xlsx-filter'
import type {
  SheetCfState,
  SheetDvState,
  SheetHyperlinkEdits,
  SheetNoteState,
  SheetPivotAddition,
  SheetProtectionState,
  SheetSparklineAddition,
  SheetStructuralOps,
  SheetTableAddition,
  SheetVisualAddition,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetNote } from '@gladoffice/xlsx-gateway/gateway/xlsx-notes'
import type { SheetPageSetupState } from '@gladoffice/xlsx-gateway/gateway/xlsx-page-setup'
import type { WorkbookChartEdit } from '@gladoffice/xlsx-gateway/shared/edit-schemas'

/**
 * Ops the in-memory workbook validates but cannot apply (its snapshot has
 * nowhere to keep links, filters, rules, visuals or sheet visibility). The
 * gateway writes all of them into the file; this module turns the ops into the
 * gateway's declarative save payloads, the way the app's edit journal does.
 */
export const GATEWAY_DSL_OPS = [
  'add_chart',
  'edit_chart',
  'add_image',
  'add_shape',
  'add_table',
  'set_hyperlink',
  'set_note',
  'set_freeze',
  'set_page_setup',
  'set_rows_hidden',
  'set_cols_hidden',
  'set_sheet_hidden',
  'move_sheet',
  'duplicate_sheet',
  'protect_sheet',
  'set_filter',
  'clear_filter',
  'set_filter_criteria',
  'add_conditional_format',
  'clear_conditional_formats',
  'set_data_validation',
  'add_defined_name',
  'delete_defined_name',
  'add_pivot',
  'add_sparkline',
  'protect_workbook',
  'set_tab_color',
] as const

/** Ops whose save payload only the live editor can produce, with the reason the agent sees. */
export const REFUSED_DSL_OPS: Readonly<Record<string, string>> = {
  refresh_pivot: 'the pivot layout is computed by the editor',
  edit_pivot: 'the pivot layout is computed by the editor',
  add_table_row: 'edits a table created in the same editor session',
  add_table_column: 'edits a table created in the same editor session',
  delete_table_row: 'edits a table created in the same editor session',
  delete_table_column: 'edits a table created in the same editor session',
  delete_table: 'removes a table created in the same editor session',
  edit_shape: 'targets a shape created in the same editor session',
  delete_visual: 'targets a visual by its editor session id',
  text_to_columns: "the split runs in the editor's grid",
  insert_cells: "shifting part of a row or column runs in the editor's grid",
  delete_cells: "shifting part of a row or column runs in the editor's grid",
  group_rows: 'outline levels are tracked by the editor',
  group_cols: 'outline levels are tracked by the editor',
  subtotal: 'the total rows are built in the editor',
  set_allow_edit_ranges: "the sheet's allow-edit ranges are read by the editor",
  set_theme: 'the theme presets and the styles that follow them live in the editor',
  set_calculation_mode: "calculation mode is the editor's session state",
  calculate: 'the CLI evaluates formulas on every write',
  goal_seek: "the solver recalculates in the editor's formula engine",
}

/** Variants of supported ops only the live editor can apply, with the reason the agent sees. */
export function refusedOpVariant(
  op: Record<string, unknown>,
): { variant: string; reason: string } | undefined {
  if (op.op === 'copy_range' && op.paste === 'formats')
    return { variant: "paste 'formats'", reason: 'it copies cell formats the editor holds' }
  return undefined
}

/** Existing per-sheet state the payloads must carry over (the gateway rewrites whole sections). */
export interface SheetFileState {
  conditionalFormats: number
  dataValidations: number
  autoFilter: { range: RangeBounds; hasCriteria: boolean } | null
  /** 0-based rows the file hides */
  hiddenRows: number[]
  notes: SheetNote[]
  pivots: { name: string; range: RangeBounds }[]
}

/** A pivot output cell the batch writes next to the pivot definition. */
export interface BakedCell {
  sheetName: string
  row: number
  column: number
  value: string | number
  numberFormat?: string
}

export interface WorkbookFileState {
  /** file sheet names in tab order */
  order: string[]
  definedNames: DefinedNameEntry[]
  /** table names are workbook-scoped */
  tableNames: string[]
  sheets: Map<string, SheetFileState>
}

export interface SheetTabOps {
  moves: { name: string; position: number }[]
  hidden: { name: string; hidden: boolean }[]
  duplicates: { source: string; name: string }[]
}

export interface GatewayPayloads {
  hyperlinkEdits: SheetHyperlinkEdits[]
  noteStates: SheetNoteState[]
  pageSetupStates: SheetPageSetupState[]
  filterStates: SheetFilterState[]
  cfStates: SheetCfState[]
  dvStates: SheetDvState[]
  definedNamesState: DefinedNamesState | null
  visualAdditions: SheetVisualAddition[]
  sheetProtections: SheetProtectionState[]
  /** Review › Protect Workbook: the structure lock to write, or null to leave it */
  workbookProtectionState: { lockStructure: boolean } | null
  tableAdditions: SheetTableAddition[]
  chartEdits: WorkbookChartEdit[]
  hiddenOps: SheetStructuralOps[]
  tabs: SheetTabOps
  pivotAdditions: SheetPivotAddition[]
  bakedCells: BakedCell[]
  sparklineAdditions: SheetSparklineAddition[]
  warnings: string[]
}

export const EMPTY_PAYLOADS: GatewayPayloads = {
  hyperlinkEdits: [],
  noteStates: [],
  pageSetupStates: [],
  filterStates: [],
  cfStates: [],
  dvStates: [],
  definedNamesState: null,
  visualAdditions: [],
  sheetProtections: [],
  workbookProtectionState: null,
  tableAdditions: [],
  chartEdits: [],
  hiddenOps: [],
  tabs: { moves: [], hidden: [], duplicates: [] },
  pivotAdditions: [],
  bakedCells: [],
  sparklineAdditions: [],
  warnings: [],
}

export function hasGatewayPayloads(p: GatewayPayloads): boolean {
  return (
    p.hyperlinkEdits.length +
      p.noteStates.length +
      p.pageSetupStates.length +
      p.filterStates.length +
      p.cfStates.length +
      p.dvStates.length +
      p.visualAdditions.length +
      p.sheetProtections.length +
      p.tableAdditions.length +
      p.chartEdits.length +
      p.hiddenOps.length +
      p.tabs.moves.length +
      p.tabs.hidden.length +
      p.tabs.duplicates.length +
      p.pivotAdditions.length +
      p.sparklineAdditions.length >
      0 ||
    p.definedNamesState !== null ||
    p.workbookProtectionState !== null
  )
}
