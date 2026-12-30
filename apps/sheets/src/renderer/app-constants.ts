// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * App-scope constants shared by the App component: chart ribbon command
 * vocabularies, Univer mutation/command names the edit journal listens to,
 * and the Home → Cell Styles presets. Extracted from App.tsx verbatim.
 */
import type { WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { ChartEditData } from './panel-models'
import type { Lang } from '@gladoffice/i18n'
import { translateSheets } from './i18n/strings'

export const CHART_TYPE_COMMANDS = ['column', 'bar', 'line', 'area', 'pie', 'doughnut'] as const
/// Demo/session charts bake edits into the visual itself — no pending map.
export const EMPTY_CHART_EDITS: ReadonlyMap<string, ChartEditData> = new Map()
export const CHART_LEGEND_COMMANDS = ['right', 'bottom', 'top', 'left', 'none'] as const
export const CHART_LABEL_COMMANDS = ['value', 'percent', 'category-percent', 'none'] as const

/// Ribbon "Change Colors" palettes; applied per series index, cycling.
export const CHART_PALETTES: Record<string, readonly string[]> = {
  office: [
    '#4472c4',
    '#ed7d31',
    '#a5a5a5',
    '#ffc000',
    '#5b9bd5',
    '#70ad47',
    '#264478',
    '#9e480e',
    '#636363',
    '#997300',
  ],
  blue: ['#1f4e79', '#2e75b6', '#5b9bd5', '#9dc3e6', '#bdd7ee', '#2f5597'],
  green: ['#375623', '#548235', '#70ad47', '#a9d18e', '#c5e0b4', '#7fab55'],
  warm: ['#c00000', '#ed7d31', '#ffc000', '#bf8f00', '#843c0c', '#f4b183'],
  gray: ['#404040', '#7f7f7f', '#a6a6a6', '#bfbfbf', '#d0cece', '#595959'],
}

export const initialSnapshot = (lang: Lang): WorkbookSnapshot => ({
  revision: 0,
  sheets: [
    {
      id: 'sheet-1',
      name: translateSheets(lang, 'appDefaultSheet', { n: 1 }),
      cells: {},
    },
  ],
})

export const FORMULA_MODE_MAX_CELLS = 50_000
export const SET_RANGE_VALUES_MUTATION = 'sheet.mutation.set-range-values'
// Command (not mutation) id — the gate where user-typed / facade-set values
// can still be cancelled before they reach the model and the formula engine.
export const SET_RANGE_VALUES_COMMAND = 'sheet.command.set-range-values'
export const SET_NUMFMT_MUTATION = 'sheet.mutation.set.numfmt'
// Freeze and gridline toggles journal from their mutations so Univer's own
// undo/redo re-records the restored state (ribbon handlers do not record).
export const SET_FROZEN_MUTATION = 'sheet.mutation.set-frozen'
export const TOGGLE_GRIDLINES_MUTATION = 'sheet.mutation.toggle-gridlines'
export const SET_ZOOM_OPERATION = 'sheet.operation.set-zoom-ratio'
export const SET_ZOOM_COMMAND = 'sheet.command.set-zoom-ratio'
export const OPEN_FILTER_PANEL_OPERATION = 'sheet.operation.open-filter-panel'
/// Full-preload offer cap: loading every cell into the Univer model costs
/// renderer memory, and formula-dense sheets recalculate on install — a
/// formula-heavy 480k-cell book blocked the renderer for minutes in testing,
/// and sheet metadata carries no formula count to gate on. Above this the
/// filter dialog explains instead of offering.
export const FULL_LOAD_MAX_CELLS = 250_000
// Undoing a numfmt set emits the remove mutation; only the ribbon echo cares.
export const REMOVE_NUMFMT_MUTATION = 'sheet.mutation.remove.numfmt'
// Row/column inserts/removals and merges are journaled and replayed at save
// time. Streamed viewports keep working after a shift: read requests and
// results translate through the operation stream (view-transform.ts).
export const STRUCTURAL_EDIT_COMMAND_PATTERN =
  /^sheet\.command\.(insert-row|remove-row|insert-col|remove-col|add-worksheet-merge|remove-worksheet-merge)/
export const ROW_COLUMN_MUTATIONS: Record<
  string,
  { kind: 'insert-rows' | 'remove-rows' | 'insert-cols' | 'remove-cols'; axis: 'row' | 'column' }
> = {
  'sheet.mutation.insert-row': { kind: 'insert-rows', axis: 'row' },
  'sheet.mutation.remove-rows': { kind: 'remove-rows', axis: 'row' },
  'sheet.mutation.insert-col': { kind: 'insert-cols', axis: 'column' },
  'sheet.mutation.remove-col': { kind: 'remove-cols', axis: 'column' },
}
export const GRID_SIZE_MUTATIONS: Record<string, 'row' | 'column'> = {
  'sheet.mutation.set-worksheet-row-count': 'row',
  'sheet.mutation.set-worksheet-column-count': 'column',
}
export const MERGE_MUTATIONS: Record<string, 'merge-cells' | 'unmerge-cells'> = {
  'sheet.mutation.add-worksheet-merge': 'merge-cells',
  'sheet.mutation.remove-worksheet-merge': 'unmerge-cells',
}
// Row/column sizing and visibility journal as ordered ops and replay into
// row/cols attributes at save time. (`set-worksheet-row-auto-height` is
// derived layout — it fires during rendering and must NOT journal; the
// user-intent mutation is `set-worksheet-row-is-auto-height`, dispatched by
// the `sheet.command.set-row-is-auto-height` command.)
export const AXIS_ATTR_MUTATIONS: Record<
  string,
  { kind: 'size' | 'hidden' | 'auto-size'; axis: 'row' | 'column'; hidden?: boolean }
> = {
  'sheet.mutation.set-worksheet-row-height': { kind: 'size', axis: 'row' },
  'sheet.mutation.set-worksheet-col-width': { kind: 'size', axis: 'column' },
  'sheet.mutation.set-worksheet-row-is-auto-height': { kind: 'auto-size', axis: 'row' },
  'sheet.mutation.set-row-hidden': { kind: 'hidden', axis: 'row', hidden: true },
  'sheet.mutation.set-row-visible': { kind: 'hidden', axis: 'row', hidden: false },
  'sheet.mutation.set-col-hidden': { kind: 'hidden', axis: 'column', hidden: true },
  'sheet.mutation.set-col-visible': { kind: 'hidden', axis: 'column', hidden: false },
}

/// Max digit width of the workbook's Normal font in px — Excel's column
/// width unit base. 7 = Calibri 11 (Windows GDI); set per loaded workbook so
/// both width conversions stay consistent for the session.
let workbookMdw = 7

export function setWorkbookMdw(mdw: number): void {
  workbookMdw = Number.isFinite(mdw) && mdw >= 4 && mdw <= 30 ? Math.round(mdw) : 7
}

export function getWorkbookMdw(): number {
  return workbookMdw
}

/// Univer column pixels → OOXML character width (inverse of
/// characterWidthToPixels), snapped to the format's 1/256 granularity.
export function pixelsToCharacterWidth(pixels: number): number {
  return Math.max(Math.round((pixels / workbookMdw) * 256) / 256, 1 / 256)
}
// Sorting reorders the model in place; the journal snapshots the sorted
// range afterwards, so the save writes exactly what the screen shows.
export const REORDER_RANGE_MUTATION = 'sheet.mutation.reorder-range'
// Drag-moving a selection follows the same snapshot recipe: journal both the
// vacated source and the landing target as plain cell edits.
export const MOVE_RANGE_MUTATION = 'sheet.mutation.move-range'
export const MOVE_RANGE_COMMAND = 'sheet.command.move-range'
// Insert/Delete Cells with a shift decompose into move-range + set-range-values
// mutations, so they journal like a drag-move and share its load-mode gate.
export const RANGE_SHIFT_COMMAND_PATTERN =
  /^sheet\.command\.(insert|delete)-range-move-(left|right|up|down)$/
export const CF_RULE_COMMAND_PATTERN = /^sheet\.command\.(add|set)-conditional-rule$/
export const CLEAR_COMMAND_PATTERN = /^sheet\.command\.clear-selection-(content|all)$/
export const SORT_COMMAND_PATTERN =
  /^(?:sheet\.command\.(?:sort-range|reorder-range|split-text-to-columns)|gladoffice\.command\.split-text-to-columns)$/
// Filter changes mark the sheet dirty; the save snapshots the live filter
// model declaratively instead of replaying mutations.
export const FILTER_MUTATIONS = new Set([
  'sheet.mutation.set-filter-criteria',
  'sheet.mutation.set-filter-range',
  'sheet.mutation.remove-filter',
  'sheet.mutation.re-calc-filter',
])
// Conditional-formatting changes mark the sheet dirty; the save snapshots
// the full rule model declaratively (same recipe as filters).
export const CF_MUTATIONS = new Set([
  'sheet.mutation.add-conditional-rule',
  'sheet.mutation.set-conditional-rule',
  'sheet.mutation.delete-conditional-rule',
  'sheet.mutation.move-conditional-rule',
])
// Data-validation changes follow the same declarative recipe as CF: the
// mutation only marks the sheet dirty, the save snapshots the full rule set.
export const DV_MUTATIONS = new Set([
  'data-validation.mutation.addRule',
  'data-validation.mutation.updateRule',
  'data-validation.mutation.removeRule',
])
// Defined-name changes mark a single workbook-level dirty flag; the save
// snapshots the full model (declarative, like CF/DV).
export const DEFINED_NAME_MUTATIONS = new Set([
  'formula.mutation.set-defined-name',
  'formula.mutation.remove-defined-name',
])
// Note edits mark the sheet dirty; the save snapshots the live note set as
// legacy comments. The file's own row, column and block moves leave comments where they
// were, so a note that only changed its cell (a move, a sort, inserted rows) counts too.
export const NOTE_MUTATIONS = new Set([
  'sheet.mutation.update-note',
  'sheet.mutation.update-note-position',
  'sheet.mutation.remove-note',
])
// Panel commands that mutate CF or DV rules. Editing needs the sheet's own file
// rules installed first (a declarative save would silently drop them).
export const CF_EDIT_COMMAND_PATTERN =
  /^sheet\.command\.(?:add|clear|delete|move|set)-.*conditional-rule$/
export const DV_EDIT_COMMAND_PATTERN =
  /^sheets?\.command\.(addDataValidation|updateDataValidationRuleRange|update-data-validation-(?:setting|options)|clear-range-data-validation|remove-data-validation-rule|remove-all-data-validation)$/
export const FILTER_COMMAND_PATTERN =
  /^sheet\.command\.(set-filter-criteria|set-filter-range|smart-toggle-filter|clear-filter-criteria|remove-sheet-filter|re-calc-filter)$/
/// Those that turn a filter on or off or lay it elsewhere, not the ones that choose in it.
export const FILTER_AREA_COMMAND_PATTERN =
  /^sheet\.command\.(set-filter-range|smart-toggle-filter|remove-sheet-filter)$/
// The commands that change a sheet's filter, its area or the rows it hides. By their whole names:
// those that ask a question first (remove-row-confirm) wait for the answer, then run one of these.
export const REFILTER_COMMAND_PATTERN = new RegExp(
  `${FILTER_COMMAND_PATTERN.source}|^sheet\\.command\\.((insert|remove)-(row|col)-by-range|move-range|move-rows|remove-sheet)$`,
)
export const SMART_TOGGLE_FILTER_COMMAND = 'sheet.command.smart-toggle-filter'
/// A table's own button: the panel of the sheet's filter opens in its place, as the save reads
/// nothing of Univer's table filters.
export const OPEN_TABLE_FILTER_PANEL_OPERATION = 'sheet.operation.open-table-filter-panel'
// Sheet management is journaled and replayed at save time. Renames rewrite
// qualified references file-side; adds create blank parts; removals fail
// closed when referenced.
export const SHEET_LIFECYCLE_MUTATIONS = new Set([
  'sheet.mutation.insert-sheet',
  'sheet.mutation.remove-sheet',
  'sheet.mutation.set-worksheet-name',
  'sheet.mutation.set-worksheet-order',
  'sheet.mutation.set-worksheet-hidden',
])
// Whole-row moves persist as a journaled move op (the save relocates the
// <row> elements, so heights and hidden flags travel for free); column moves
// are still blocked pending the symmetric <c>/<col> treatment.
export const BLOCKED_COMMAND_PATTERN = /^sheet\.command\.move-cols/
export const MOVE_ROWS_COMMAND = 'sheet.command.move-rows'
// The mutation carries {sourceRange, targetRange} in pre-move coordinates.
export const MOVE_ROWS_MUTATION = 'sheet.mutation.move-rows'
// Sheet duplication clones the worksheet part file-side; the journal records
// the source so the save seeds the new part from it.
export const GRID_CONFIG = {
  // OOXML resolves style defaults as cell over row over column; the
  // render skeleton defaults to column-wins unless this flag is set.
  isRowStylePrecedeColumnStyle: true,
  // Univer would fill a copied sheet of 6,000 cells while idle, and have no Undo for deleting one.
  largeSheetOperation: { largeSheetCellCountThreshold: Infinity },
}

export const COPY_SHEET_COMMAND = 'sheet.command.copy-sheet'
export const REMOVE_SHEET_COMMAND = 'sheet.command.remove-sheet'

/// Sheet-structure commands blocked while the workbook structure is locked
/// (Review > Protect Workbook): add/remove/rename/reorder/duplicate/hide.
export const STRUCTURE_LOCK_COMMANDS = new Set([
  'sheet.command.insert-sheet',
  'sheet.command.remove-sheet',
  'sheet.command.set-worksheet-name',
  'sheet.command.set-worksheet-order',
  'sheet.command.copy-sheet',
  'sheet.command.set-worksheet-hidden',
  'sheet.command.set-worksheet-show',
])
// Autofill lands as plain value mutations (journal-friendly), but dragging
// into an unstreamed region would overwrite data the user never saw.
export const AUTO_FILL_COMMAND = 'sheet.command.auto-fill'
