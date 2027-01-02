// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type {
  DefinedNameEntry,
  DefinedNamesState,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-defined-names'
import type { SheetFilterState } from '@gladoffice/xlsx-gateway/gateway/xlsx-filter'
import type { SheetFilter } from '@gladoffice/sheets-core/sheet-filters'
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
  SheetCellImageAddition,
  SheetVisualAddition,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetNote } from '@gladoffice/xlsx-gateway/gateway/xlsx-notes'
import type { SheetTableGrowth } from '@gladoffice/xlsx-gateway/glad/table-growth'
import type { SheetPageSetupState } from '@gladoffice/xlsx-gateway/gateway/xlsx-page-setup'
import type {
  WorkbookChartEdit,
  WorkbookVisualEdit,
} from '@gladoffice/xlsx-gateway/shared/edit-schemas'

/**
 * Ops the in-memory workbook validates but cannot apply (its snapshot has
 * nowhere to keep links, filters, rules, visuals or sheet visibility). The
 * gateway writes all of them into the file; this module turns the ops into the
 * gateway's declarative save payloads, the way the app's edit journal does.
 */
export const GATEWAY_DSL_OPS = [
  'addChart',
  'editChart',
  'addImage',
  'addShape',
  'addTable',
  'setHyperlink',
  'setNote',
  'setFreeze',
  'setPageSetup',
  'setRowsHidden',
  'setColsHidden',
  'setSheetHidden',
  'moveSheet',
  'duplicateSheet',
  'protectSheet',
  'setFilter',
  'clearFilter',
  'reapplyFilter',
  'setFilterCriteria',
  'addConditionalFormat',
  'clearConditionalFormats',
  'setDataValidation',
  'addDefinedName',
  'deleteDefinedName',
  'addPivot',
  'addSparkline',
  'protectWorkbook',
  'setTabColor',
  'groupRows',
  'groupCols',
  'editShape',
  'deleteVisual',
  'setAltText',
] as const

/** The fields of editChart the save takes as they are. */
export const CHART_EDIT_FIELDS = [
  'title',
  'chartType',
  'seriesColors',
  'legend',
  'dataLabels',
  'grouping',
  'axisTitles',
  'valueAxis',
  'seriesAxis',
  'trendlines',
  'errorBars',
] as const

/** Ops whose save payload only the live editor can produce, with the reason the agent sees. */
export const REFUSED_DSL_OPS: Readonly<Record<string, string>> = {
  refreshPivot: 'the pivot layout is computed by the editor',
  editPivot: 'the pivot layout is computed by the editor',
  insertCells: "shifting part of a row or column runs in the editor's grid",
  deleteCells: "shifting part of a row or column runs in the editor's grid",
  setAllowEditRanges: "the sheet's allow-edit ranges are read by the editor",
  setTheme: 'the theme presets and the styles that follow them live in the editor',
  setCalculationMode: "calculation mode is the editor's session state",
  calculate: 'the CLI evaluates formulas on every write',
  goalSeek: "the solver recalculates in the editor's formula engine",
  autofitColWidth: 'column widths are measured from the text the editor lays out',
  autofitRowHeight: 'row heights are measured from the text the editor lays out',
}

/** Variants of supported ops only the live editor can apply, with the reason the agent sees. */
export function refusedOpVariant(
  op: Record<string, unknown>,
): { variant: string; reason: string } | undefined {
  if (op.op === 'copyRange' && op.paste === 'formats')
    return { variant: "paste 'formats'", reason: 'it copies cell formats the editor holds' }
  return undefined
}

export type FileFilter = SheetFilter & { columns: { colId: number; file: string }[] }

/** Existing per-sheet state the payloads must carry over (the gateway rewrites whole sections). */
export interface PivotOnSheet {
  name: string
  range: RangeBounds
  /** one of the file: its part and the cells it fills */
  stored?: { path: string; cells: RangeBounds[] }
  /** what it reads in this workbook: its cells or its table, its fields and those it uses */
  source?: {
    sheet: string
    ref: string
    table?: string | undefined
    fields: string[]
    used: Set<number>
  }
}

export interface SheetFileState {
  conditionalFormats: number
  validated: boolean
  /** its own filter and its tables', with the criteria as the file writes them */
  filters: FileFilter[]
  tables: { name: string; range: RangeBounds; totalsRows: number }[]
  /** 0-based rows the file hides */
  hiddenRows: number[]
  /** 0-based row / column → the file's outline level (levels 1-7 only) */
  rowOutline: Map<number, number>
  colOutline: Map<number, number>
  /** the sheet's protection has a password */
  passwordProtected: boolean
  links: Map<string, string | null>
  notes: SheetNote[]
  /** notes and links, at their cells in the file, that go with cells the batch deletes; a move or copy before that takes them */
  cut?: { row: number; column: number; note?: SheetNote; target?: string | null }[]
  /** cells that show a picture or another value only their own markup holds */
  richCells: RangeBounds[]
  /** array formulas and data tables; `spills`: a copy of the first cell is one again */
  arrays: { range: RangeBounds; spills: boolean }[]
  pivots: PivotOnSheet[]
  /** a pivot of the workbook reads its data here */
  feedsPivot: boolean
}

/** A pivot output cell the batch writes next to the pivot definition. */
export interface BakedCell {
  sheetName: string
  row: number
  column: number
  value: string | number
  numberFormat?: string
  horizontalAlign?: 'right'
}

/** An Excel table of the file (sheet apply's table ops address it by name). */
export interface FileTable {
  sheetName: string
  name: string
  area: RangeBounds
  headerRows: number
  totalsRows: number
  columns: string[]
  /** the sheet's columns that its calculated columns are in */
  calculated: number[]
  /** its `<autoFilter>` */
  filterXml?: string | undefined
}

export interface WorkbookFileState {
  /** file sheet names in tab order */
  order: string[]
  definedNames: DefinedNameEntry[]
  /** table names are workbook-scoped */
  tableNames: string[]
  tables: FileTable[]
  sheets: Map<string, SheetFileState>
  /** workbookPr/@date1904: serial dates count from 1904-01-01 */
  date1904?: boolean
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
  /** pictures placed in cells */
  cellImageAdditions: SheetCellImageAddition[]
  sheetProtections: SheetProtectionState[]
  /** Review › Protect Workbook: the structure lock to write, or null to leave it */
  workbookProtectionState: { lockStructure: boolean } | null
  tableAdditions: SheetTableAddition[]
  /** the file's own tables: rows and columns appended, tables removed */
  tableEdits: SheetTableGrowth[]
  /** the file's own shapes and visuals: text, fill, anchor, removal */
  visualEdits: WorkbookVisualEdit[]
  chartEdits: WorkbookChartEdit[]
  hiddenOps: SheetStructuralOps[]
  tabs: SheetTabOps
  pivotAdditions: SheetPivotAddition[]
  pivotRemovals: string[]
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
  cellImageAdditions: [],
  sheetProtections: [],
  workbookProtectionState: null,
  tableAdditions: [],
  tableEdits: [],
  visualEdits: [],
  chartEdits: [],
  hiddenOps: [],
  tabs: { moves: [], hidden: [], duplicates: [] },
  pivotAdditions: [],
  pivotRemovals: [],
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
      p.cellImageAdditions.length +
      p.sheetProtections.length +
      p.tableAdditions.length +
      p.tableEdits.length +
      p.visualEdits.length +
      p.chartEdits.length +
      p.hiddenOps.length +
      p.tabs.moves.length +
      p.tabs.hidden.length +
      p.tabs.duplicates.length +
      p.pivotAdditions.length +
      p.pivotRemovals.length +
      p.sparklineAdditions.length >
      0 ||
    p.definedNamesState !== null ||
    p.workbookProtectionState !== null
  )
}
