// SPDX-License-Identifier: Apache-2.0
// The contract between the Svelte chrome and the React controller (App.tsx): the
// controller publishes a snapshot of what the chrome echoes and implements the
// actions the chrome runs. Neither side imports the other's framework.
import type { IFunctionInfo } from '@univerjs/engine-formula'
import type {
  ChartRecommendations,
  RecommendedKind,
} from '@gladoffice/xlsx-gateway/domain/chart-recommend'
import type { ChartSeriesVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { ConsolidateConfig } from '../renderer/consolidate'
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
import type { HeaderFooterParts } from '../renderer/edit-journal'
import type { GoalSeekResult } from '../renderer/goal-seek'
import type { CellsChoice, CellsMode } from '../renderer/insert-delete-cells'
import type { SelectionFormat } from '../renderer/selection-format'
import type { StatusBarFunc } from '../renderer/status-bar-stats'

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

/** Session page-layout settings of the active sheet (untouched fields show the default). */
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
  readonly header?: HeaderFooterParts | null | undefined
  readonly footer?: HeaderFooterParts | null | undefined
  /// Page Break Preview overlay on for the active sheet (View tab echo).
  readonly pageBreakPreview?: boolean | undefined
}

/** Everything the chrome echoes, published by the controller after each render. */
export interface ChromeSnapshot {
  /// True while a workbook streams in: the frame is inert meanwhile.
  readonly openingWorkbook: boolean
  readonly statusMessage: string
  readonly emptyCsvNotice: boolean
  readonly selectionFormat: SelectionFormat | null
  readonly formatPainterActive: boolean
  /// The workbook has cell content (the one-click AI actions need some).
  readonly sheetHasContent: boolean
  readonly zoomPercent: number
  readonly statusBarFuncs: readonly StatusBarFunc[]
  readonly canSave: boolean
  /// Save As needs a file-backed session.
  readonly canSaveAs: boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly autoSave: boolean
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
  /// The AI panel is open (the panel itself stays React).
}

export const EMPTY_SNAPSHOT: ChromeSnapshot = {
  openingWorkbook: true,
  statusMessage: '',
  emptyCsvNotice: false,
  selectionFormat: null,
  formatPainterActive: false,
  sheetHasContent: false,
  zoomPercent: 100,
  statusBarFuncs: [],
  canSave: false,
  canSaveAs: false,
  canUndo: false,
  canRedo: false,
  autoSave: false,
  selectedChart: null,
  sheetProtected: null,
  workbookProtected: null,
  formulaBarVisible: true,
  crossHighlightVisible: false,
  pageLayout: { showGridlines: true, showHeadings: true },
  calcManual: false,
  activeCellA1: '',
  selectionInPivot: false,
}

/** What the chrome asks of the controller. Error-returning actions give a message or null. */
export interface ChromeActions {
  /// Every ribbon, menu and shortcut command the chrome does not handle itself.
  command(command: string): void
  save(): void
  saveAs(): void
  undo(): void
  redo(): void
  setAutoSave(on: boolean): void
  toggleStatusBarFunc(func: StatusBarFunc): void
  /// Univer's in-cell editor is open (Backspace edits text then).
  isCellEditing(): boolean
  openWorkbook(): void
  dismissCsvNotice(): void
  /// Open the shell agent dock with the current selection.
  toggleAi(): void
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
  createPivot(config: OoXmlPivotConfig): string | null
  /// null when the selection is not an editable pivot (the controller says why).
  pivotEditSeed(): PivotEditSeed | null
  editPivot(config: OoXmlPivotConfig): string | null
  refreshPivot(): string | null
  activeCell(): string
  anchorValue(): number | string | null
  goToReference(ref: string): string | null
  listDefinedNames(): readonly { name: string; ref: string }[]
  applyFormula(formula: string): string | null
  listFunctions(): readonly IFunctionInfo[]
  createSubtotal(config: SubtotalConfig): string | null
  createConsolidate(config: ConsolidateConfig): string | null
  consolidateDefault(): string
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
}

/** The dialog the chrome shows (one at a time, like Excel's modal dialogs). */
export type ChromeDialog =
  | { kind: 'format-cells' }
  | { kind: 'axis-size'; axis: 'row' | 'col' }
  | { kind: 'link' }
  | { kind: 'sort' }
  | { kind: 'remove-duplicates' }
  | { kind: 'name-manager' }
  | { kind: 'pivot' }
  | { kind: 'pivot-edit'; seed: PivotEditSeed }
  | { kind: 'insert-function'; category: string }
  | { kind: 'goal-seek' }
  | { kind: 'subtotal' }
  | { kind: 'consolidate' }
  | { kind: 'goto' }
  | { kind: 'zoom' }
  | { kind: 'header-footer' }
  | { kind: 'allow-edit-ranges' }
  | { kind: 'chart-text'; target: 'title' | 'axis-category' | 'axis-value' }
  | { kind: 'cells'; mode: CellsMode }
  | { kind: 'advanced-filter'; columns: readonly AdvancedFilterColumn[] }
  | { kind: 'symbol' }
  | { kind: 'icons' }
  | { kind: 'equation' }
  | { kind: 'recommended-charts'; recommendations: ChartRecommendations }
  /// A filter needs the whole workbook loaded; `tooLarge` when it cannot be.
  | { kind: 'full-load'; tooLarge: boolean }
