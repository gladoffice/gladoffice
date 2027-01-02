// SPDX-License-Identifier: Apache-2.0
// The contract between the Svelte chrome and the React controller (App.tsx): the
// controller publishes a snapshot of what the chrome echoes and implements the
// actions the chrome runs. Neither side imports the other's framework.
import type { TranslateHost } from '@gladoffice/ai-web/translate-document'
import type { Lang } from '@gladoffice/i18n'
import type { SheetFinding } from '@gladoffice/sheets-core/accessibility'
import type { CapturedTexts } from '../web/workbook-texts'
import type { Workbook } from '@univerjs/core'
import type { IFunctionInfo } from '@univerjs/engine-formula'
import type { IFindReplaceService } from '@univerjs/find-replace'
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type {
  ChartRecommendations,
  RecommendedKind,
} from '@gladoffice/xlsx-gateway/domain/chart-recommend'
import type { ChartSeriesVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { FilmGrid } from '../renderer/chart-film-file'
import type { ConsolidateConfig } from '../renderer/consolidate'
import type { PdfExportRequest, WorkbookExportCsvRequest } from '../shared/desktop-api'
import type {
  AdvancedFilterColumn,
  AdvancedFilterCriteria,
  AllowEditRange,
  DefinedNameAction,
  DefinedNameRow,
  HeaderFooterResult,
  OoXmlPivotConfig,
  PivotEditSeed,
  PivotField,
  SubtotalConfig,
} from '../renderer/dialog-models'
import type { HeaderFooterPair } from '../renderer/print-settings'
import type { GoalSeekResult } from '../renderer/goal-seek'
import type { CellsChoice, CellsMode } from '../renderer/insert-delete-cells'
import type {
  ChartEditData,
  ChartPanelState,
  ChartVectorRead,
  PivotFieldPicker,
  PivotFilterKind,
  SlicerUiState,
  TimelineUiState,
} from '../renderer/panel-models'
import type { MonthKey } from '@gladoffice/xlsx-gateway/domain/pivot-timeline'
import type { SelectionFormat } from '../renderer/selection-format'
import type { StatusBarFunc } from '../renderer/status-bar-stats'
import type { WatchCell, WatchRowValue } from '../renderer/watch-cells'

/** The floating chart selected in the grid, echoed by the Chart Design tab. */
export interface SelectedChartRibbon {
  readonly title: string
  /// Non-null when the chart's type can be rewritten (single-plot
  /// column/bar/line/area/pie/doughnut); scatter/combo/3D keep their type.
  readonly convertible: string | null
  readonly currentType: string | null
  readonly canEdit: boolean
  readonly isPie: boolean
  readonly hasAxes: boolean
  /// Whether the save pipeline can write plot-level data labels for this
  /// chart family (scatter/radar cannot).
  readonly canLabel: boolean
  /// Switch Row/Column would lose details of this chart.
  readonly seriesFixed?: boolean | undefined
  readonly seriesCount: number
  readonly categoryCount: number
  /// Current series (pending edits applied) for Switch Row/Column.
  readonly series: readonly ChartSeriesVisualState[]
  readonly legend?: string | undefined
  readonly axisTitles?:
    | {
        category?: string | null | undefined
        value?: string | null | undefined
      }
    | undefined
  readonly dataLabels?: string | undefined
  readonly grouping?: string | undefined
}

/** View settings and, on Page Layout, the settings Print uses. */
export interface PageLayoutEcho {
  readonly orientation?: 'portrait' | 'landscape' | undefined
  readonly paperSize?: number | undefined
  readonly scale?: number | undefined
  readonly fitToWidth?: number | undefined
  readonly fitToHeight?: number | undefined
  readonly margins?: 'normal' | 'wide' | 'narrow' | undefined
  readonly printGridlines?: boolean | undefined
  readonly printHeadings?: boolean | undefined
  readonly showGridlines: boolean
  readonly showHeadings: boolean
  readonly printArea?: string | null | undefined
  readonly printTitles?: string | null | undefined
  /// Page Break Preview overlay on for the active sheet (View tab echo).
  readonly pageBreakPreview?: boolean | undefined
}

/** Everything the chrome echoes, published by the controller after each render. */
export interface ChromeSnapshot {
  /// True while a workbook streams in: the frame is inert meanwhile.
  readonly openingWorkbook: boolean
  readonly statusMessage: string
  readonly selectionFormat: SelectionFormat | null
  readonly formatPainterActive: boolean
  readonly zoomPercent: number
  readonly statusBarFuncs: readonly StatusBarFunc[]
  readonly canSave: boolean
  /// Save As needs a file-backed session.
  readonly canSaveAs: boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  /// Non-null while a floating chart is selected in the grid.
  readonly selectedChart: SelectedChartRibbon | null
  /// Effective protection of the active sheet / workbook structure (null = unknown).
  readonly sheetProtected: boolean | null
  readonly workbookProtected: boolean | null
  readonly formulaBarVisible: boolean
  readonly crossHighlightVisible: boolean
  readonly pageLayout: PageLayoutEcho
  readonly calcManual: boolean
  /// A1 label of the active cell.
  readonly activeCellA1: string
  /// The selection lies in a pivot table (Insert and Data hints).
  readonly selectionInPivot: boolean
  /// A tab opened from a CSV or TSV file: the delimiter it opened with (Reopen as…).
  readonly csvDelimiter: string | null
  readonly csvDecimal: string | null
  /// Univer's find service, once a session first revealed Find and Replace; the
  /// panel stays mounted from then on and shows while the session is revealed.
  readonly findReplace: IFindReplaceService | null
  /// The open chart Format pane or Select Data dialog.
  readonly chartPanel: ChartPanelState | null
  /// The session's slicer and timeline panels.
  readonly slicers: readonly SlicerUiState[]
  readonly timelines: readonly TimelineUiState[]
  /// The Watch Window's cells; null while it is closed.
  readonly watchCells: readonly WatchCell[] | null
  readonly accessibilityOpen: boolean
}

export const EMPTY_SNAPSHOT: ChromeSnapshot = {
  openingWorkbook: true,
  statusMessage: '',
  selectionFormat: null,
  formatPainterActive: false,
  zoomPercent: 100,
  statusBarFuncs: [],
  canSave: false,
  canSaveAs: false,
  canUndo: false,
  canRedo: false,
  selectedChart: null,
  sheetProtected: null,
  workbookProtected: null,
  formulaBarVisible: true,
  crossHighlightVisible: false,
  pageLayout: { showGridlines: true, showHeadings: true },
  calcManual: false,
  activeCellA1: '',
  selectionInPivot: false,
  csvDelimiter: null,
  csvDecimal: null,
  findReplace: null,
  chartPanel: null,
  slicers: [],
  timelines: [],
  watchCells: null,
  accessibilityOpen: false,
}

/** What the chrome asks of the controller. Error-returning actions give a message or null. */
export interface ChromeActions {
  /// Every ribbon, menu and shortcut command the chrome does not handle itself.
  command(command: string): void
  save(): void
  saveAs(): void
  /// The QAT's Undo and Redo, also the workspace control's: true when a step was applied.
  undo(): Promise<boolean>
  redo(): Promise<boolean>
  /// File › Export PDF, Export CSV and Export TSV of the active sheet as requests for the
  /// bridge to write (the workspace control's export), or why they cannot be made; CSV
  /// and TSV are null without an active sheet; a workbook still loading gives `{ loading }`.
  /// `sheet`: the PDF of that sheet, made the active one first.
  pdfExportRequest(sheet?: string): Promise<PdfExportRequest | string | { loading: string }>
  /// The sheets with something to print, in tab order; null while the workbook is opening.
  pdfSheets(): Promise<{ shown: string[]; hidden: string[] } | null>
  csvExportRequest(format?: 'csv' | 'tsv'): Promise<WorkbookExportCsvRequest | string | null>
  /// Save As CSV, TSV or JSON: the request (JSON's writer loads on use), or why not, under
  /// a status that paints first. `source`: the text the tab opened from (JSON for a JSON
  /// save, else CSV or TSV), whose values the cells nobody edited keep.
  textSaveRequest(
    format: 'csv' | 'tsv' | 'json',
    source?: string,
  ): Promise<WorkbookExportCsvRequest | string | null>
  /// File › Export HTML: the visible sheets as one standalone page, or why not.
  htmlExportRequest(): Promise<WorkbookExportCsvRequest | string | null>
  prepareDelimitedSave(): Promise<boolean>
  toggleStatusBarFunc(func: StatusBarFunc): void
  /// Univer's in-cell editor is open (Backspace edits text then).
  isCellEditing(): boolean
  hasOpenEntry(): boolean
  /// A Ctrl/⌘ chord pressed on the chrome, handed to the grid: true when Univer ran it.
  routeShortcut(event: KeyboardEvent): boolean
  /// Open the shell agent dock and send this trusted preset (agent-panel-sheets-presets).
  runAiPreset(presetId: string): void
  sortColumns(): { label: string; colIndex: number }[]
  definedNames(): {
    names: DefinedNameRow[]
    sheets: { id: string; name: string }[]
    activeSheetId: string | null
  }
  definedNameAction(action: DefinedNameAction): string | null
  pivotFields(sourceRange?: string): PivotField[]
  sourceRange(): string
  /** fetches what the PivotTable, Consolidate, Advanced Filter, Header & Footer and Translate
   * document dialogs do, with the dialog */
  loadDialogActions(): Promise<void>
  createPivot(config: OoXmlPivotConfig): string | null
  /// null when the selection is not an editable pivot (the controller says why).
  pivotEditSeed(): PivotEditSeed | null
  editPivot(config: OoXmlPivotConfig): string | null
  refreshPivot(): string | null
  activeCell(): string
  anchorValue(): number | string | null
  /// The text the selection shows (its top-left 100 × 100 cells at most).
  selectionText(): string
  goToReference(ref: string): string | null
  listDefinedNames(): readonly { name: string; ref: string }[]
  applyFormula(formula: string): string | null
  listFunctions(): readonly IFunctionInfo[]
  loadFunctionDescriptions(): Promise<void>
  createSubtotal(config: SubtotalConfig): string | null
  /// Waits for sources not loaded yet; `isOpen` says whether the dialog is still there then.
  createConsolidate(config: ConsolidateConfig, isOpen: () => boolean): Promise<string | null>
  consolidateDefault(): string
  headerFooter(): HeaderFooterPair & { readonly error: string | null }
  applyHeaderFooter(result: HeaderFooterResult): string | null
  goalSeek(setCell: string, toValue: number, byCell: string): Promise<GoalSeekResult>
  protectedRanges(): {
    ranges: readonly { name: string; sqref: string; hasPassword: boolean }[]
    error: string | null
  }
  applyProtectedRanges(ranges: readonly AllowEditRange[]): string | null
  applyCells(mode: CellsMode, choice: CellsChoice): void
  applyAdvancedFilter(criteria: AdvancedFilterCriteria): string | null
  insertSymbol(char: string): void
  insertIcon(dataUrl: string, size: number, name: string): void
  insertEquation(dataUrl: string, width: number, height: number): void
  insertChart(kind: RecommendedKind): void
  /// Streams the rest of the workbook in (the filter gate's offer).
  loadEntireWorkbook(): void
  // A partly loaded workbook loads in full (started when none runs); resolves once that
  // ends. An AI's or a batch's export or Save As waits for it (spreadsheet.md, Formats and output).
  fullLoad(): Promise<void>
  /// Review › Translate › Translate document… (docs/spec/translate-document.md)
  translateHost(capture: () => Promise<CapturedTexts>, lang: () => Lang): TranslateHost | null
  focusGrid(): void
  // ---- Find and Replace ----
  findWorkbook(): Workbook | null
  /// Selects a Find All result.
  jumpToRange(sheetId: string, bounds: RangeBounds): void
  closeFindReplace(): void
  /// Registers the panel with Univer's layout service, so focusing its inputs does
  /// not count as leaving the workbook (the find controller would close the session
  /// on the first keystroke). Returns the unregistration.
  registerFindContainer(element: HTMLElement): () => void
  // ---- The open chart panel ----
  editChart(edit: ChartEditData): void
  readChartVector(range: string): Promise<ChartVectorRead>
  closeChartPanel(): void
  // ---- Slicers and timelines ----
  /// Creates the panel for a picked field: an error message, or null once created.
  createPivotFilter(kind: PivotFilterKind, picker: PivotFieldPicker, field: number): string | null
  toggleSlicerMember(slicerId: string, member: number): void
  selectAllSlicer(slicerId: string): void
  removeSlicer(slicerId: string): void
  /// null clears the timeline's filter.
  setTimelineRange(
    timelineId: string,
    range: { readonly start: MonthKey; readonly end: MonthKey } | null,
  ): void
  removeTimeline(timelineId: string): void
  // ---- Watch Window ----
  /// null: the cell's sheet is gone.
  resolveWatch(cell: WatchCell): WatchRowValue | null
  addWatchSelection(): void
  removeWatch(key: string): void
  closeWatch(): void
  // ---- Check Accessibility ----
  accessibilityFindings(): Promise<SheetFinding[]>
  /// '' marks the picture, chart or group as decorative.
  setAltText(visualId: string, text: string): void
  closeAccessibility(): void
}

/** The dialog the chrome shows (one at a time, like Excel's modal dialogs). */
export type ChromeDialog =
  | {
      kind: 'delimited-save'
      format: 'csv' | 'tsv' | 'json'
      resolve(choice: 'keep' | 'xlsx' | 'cancel'): void
    }
  | { kind: 'format-cells' }
  | { kind: 'axis-size'; axis: 'row' | 'col' }
  | { kind: 'link' }
  | { kind: 'sort' }
  | { kind: 'remove-duplicates'; hasHeader: boolean }
  /// Data › From Text/CSV, or Reopen as… a CSV tab: the delimiter (spreadsheet.md, CSV delimiter)
  | { kind: 'csv-delimiter'; reopen: boolean }
  | { kind: 'name-manager' }
  | { kind: 'pivot' }
  | { kind: 'pivot-edit'; seed: PivotEditSeed }
  | { kind: 'insert-function'; category: string }
  | { kind: 'goal-seek' }
  | { kind: 'subtotal' }
  | { kind: 'consolidate' }
  | { kind: 'goto' }
  | { kind: 'zoom' }
  | { kind: 'translate' }
  /// File › Document properties: the Info section (docs/spec/document-info.md)
  | { kind: 'document-properties' }
  | { kind: 'header-footer' }
  | { kind: 'allow-edit-ranges' }
  | { kind: 'chart-text'; target: 'title' | 'axis-category' | 'axis-value' }
  | { kind: 'cells'; mode: CellsMode }
  | { kind: 'advanced-filter'; columns: readonly AdvancedFilterColumn[] }
  | { kind: 'symbol' }
  | { kind: 'icons' }
  | { kind: 'equation' }
  | { kind: 'recommended-charts'; recommendations: ChartRecommendations }
  /// Insert › Chart video: the selection as a film (docs/spec/data-film.md).
  | { kind: 'chart-video'; grid: FilmGrid }
  /// A filter needs the whole workbook loaded; `tooLarge` when it cannot be.
  | { kind: 'full-load'; tooLarge: boolean }
  /// Insert Slicer / Insert Timeline: pick the pivot field the panel filters.
  | { kind: 'pivot-field-picker'; filter: PivotFilterKind; picker: PivotFieldPicker }
