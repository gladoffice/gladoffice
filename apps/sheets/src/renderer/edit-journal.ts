// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  renameSheetInFormula,
  renameSheetInLinkTarget,
} from '@gladoffice/xlsx-gateway/glad/sheet-references'
import type { PivotRefreshLayout } from '@gladoffice/xlsx-gateway/glad/pivot-definition'
import { isCellMove, type CellMoveOp } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import type { SheetProtectionWish } from '@gladoffice/xlsx-gateway/glad/sheet-protection-wish'
import type {
  WorkbookBulkConstantFill,
  WorkbookChartEdit,
  WorkbookHyperlinkEdit,
  WorkbookRichRun,
  WorkbookSheetOp,
  WorkbookPivotAdd,
  WorkbookStyleEdit,
  WorkbookTableAdd,
  WorkbookVisualObject,
} from '../shared/desktop-api'
import { replayedSheets } from './edit-journal-moves'
import type { LineMove } from './edit-journal-structure'
import type { SparklineAddEntry, VisualEditEntry } from './edit-journal-visuals'
export {
  recordChartEdit,
  recordTableAdd,
  updateTableAdd,
  recordPivotAdd,
  recordSparklineAdd,
  removeSparklineAdd,
  toSaveSparklineAdds,
  removeTableAdd,
  toSavePivotAdds,
  recordVisualAdd,
  recordVisualEdit,
  removeVisualAdd,
  updateVisualAdd,
  toSaveTableAdds,
  toSaveVisualEdits,
  toSaveVisualAdds,
  toSaveChartEdits,
} from './edit-journal-visuals'
export type { SparklineAddEntry, VisualEditEntry } from './edit-journal-visuals'
export {
  toSwapSpans,
  swapPosition,
  shiftVisualForStructuralOp,
  lineRecords,
  movedWith,
  recordStructuralOp,
  recordLines,
  undoLines,
} from './edit-journal-structure'
export { removeStructuralOp, toSaveStructuralOps } from './edit-journal-moves'
export {
  recordSetRangeValues,
  recordSetNumfmt,
  recordRemoveNumfmt,
  recordNeutralStyleRange,
  plainCellValue,
  journalEntriesInRange,
  journalSize,
  toRecalcUserInput,
  toSaveEdits,
} from './edit-journal-cells'
export {
  escapeCssLeadingDigit,
  NO_FILL_STYLE,
  toNeutralStyle,
  fromNeutralStyle,
} from './edit-journal-styles'

/// Tracks the user's cell edits on a streamed external workbook. Streaming
/// evicts and re-installs viewport cells, so the journal is both the save
/// payload and the overlay that re-applies edits after each re-install.
export interface JournalEntry {
  readonly row: number
  readonly column: number
  /// true when the user changed the cell's content (not just its style).
  readonly hasValue: boolean
  readonly value: string | number | boolean | null
  /// The value is text even where it reads as a number (`007`, a regional `1.5`).
  readonly text?: true
  readonly formula?: string
  readonly style?: WorkbookStyleEdit
  /// Per-run styling of a rich-text cell; value holds the concatenated text.
  readonly rich?: readonly WorkbookRichRun[]
  /// A picture placed in the cell, as a data: URL; the value is null then.
  readonly picture?: string
  /// Clear Formats / Clear All: the cell returns to the default style before
  /// any remaining `style` delta applies.
  readonly styleReset?: boolean
  /// The mutations up to the one that gave the file's cell another value (mutationNumber).
  readonly by?: readonly number[]
  /// The style before the last edit or style reset, and before the earlier ones, for their Undo.
  readonly reset?: StyleBefore
}
interface StyleBefore extends Pick<JournalEntry, 'style' | 'styleReset'> {
  readonly by: number
  /// Its mutation is taken back, and only a Redo may bring it again.
  readonly undone?: boolean
  reset?: StyleBefore | undefined
}

const mutationNumbers = new WeakMap<object, number>()
let lastMutation = 0
/// Which mutation it is, by its parameters: Undo and Redo run the same object again. Never the
/// object itself: it shares its cells with the grid, which goes on writing into them.
export function mutationNumber(params: object): number {
  const number = mutationNumbers.get(params) ?? (lastMutation += 1)
  mutationNumbers.set(params, number)
  return number
}
/// Whether a history's `past` params are those of the mutation that runs.
export const sameMutation = (past: object | undefined, params: unknown): boolean =>
  !!past && mutationNumber(past) === mutationNumber(params as object)
/// `params` stands for the mutation of `of`, which runs it.
export const actsFor = (params: object, of: object): unknown =>
  mutationNumbers.set(params, mutationNumber(of))

export interface JournalBulkConstantFill extends WorkbookBulkConstantFill {
  readonly journalId: number
}

let bulkConstantFillSequence = 0

/// alignment/@textRotation → Univer tr: 1-90 counter-clockwise, 91-180
/// encodes clockwise as 90+deg, 255 is vertically stacked; 0 clears.
export function ooxmlTextRotationToUniver(value: number): { a: number; v?: number } | null {
  if (value === 255) return { a: 0, v: 1 }
  if (value > 180) return null
  if (value > 90) return { a: 90 - value }
  return value > 0 ? { a: value } : null
}

/// What moves the cells of a CSV or TSV (cell-moves.ts).
export type CellMove =
  | Extract<StructuralJournalOp, { index: number }>
  /// a sort: `from` holds, for each row of the range, the row its cells came from
  | {
      readonly kind: 'sort'
      readonly range: {
        readonly startRow: number
        readonly endRow: number
        readonly startColumn: number
        readonly endColumn: number
      }
      readonly from: Int32Array
    }

export type StructuralJournalOp =
  /// `toSheet` is an id here
  | CellMoveOp
  | {
      readonly kind: 'insert-rows' | 'remove-rows' | 'insert-cols' | 'remove-cols'
      readonly index: number
      readonly count: number
    }
  /// Whole-row move: rows [index, index+count) relocate before the pre-move
  /// row `before` — a bijection over the row axis (never deletes anything).
  | {
      readonly kind: 'move-rows'
      readonly index: number
      readonly count: number
      readonly before: number
    }
  | {
      readonly kind: 'merge-cells' | 'unmerge-cells'
      readonly range: {
        readonly startRow: number
        readonly endRow: number
        readonly startColumn: number
        readonly endColumn: number
      }
    }
  | {
      readonly kind: 'set-row-size' | 'set-col-size'
      readonly start: number
      readonly end: number
      /// File units: points for rows, character width for columns. null resets
      /// to the sheet default (auto height / default width).
      readonly size: number | null
      /// Columns only: the width follows what is typed (typed-width.ts).
      readonly fitted?: true
    }
  | {
      readonly kind: 'set-rows-hidden' | 'set-cols-hidden'
      readonly start: number
      readonly end: number
      readonly hidden: boolean
    }
  | {
      readonly kind: 'set-col-style'
      readonly start: number
      readonly end: number
      /// Column default format (Excel select-all semantics): new cells in the
      /// span inherit it at any row after reopen.
      readonly style: WorkbookStyleEdit
    }
  | {
      readonly kind: 'set-rows-outline' | 'set-cols-outline'
      readonly start: number
      readonly end: number
      /// Absolute outline level 0-7; 0 removes the attribute. An omitted
      /// collapsed leaves the file's collapsed flag untouched.
      readonly level: number
      readonly collapsed?: boolean
    }

/// Whether ops moved the sheet's rows, columns or merges away from the file's; whether cells
/// moved by themselves is hasMovedCells (file-cells.ts).
export const changesStructure = (ops: readonly StructuralJournalOp[] | undefined): boolean =>
  ops?.some((op) => !isCellMove(op)) ?? false

/// Normalized sheet-level operations. Removing a sheet only marks it (its
/// cell entries stay, so an undo that re-inserts the sheet loses nothing);
/// the save payload skips everything belonging to marked sheets.
export interface SheetJournal {
  /// Univer sheet id → user-visible name, for sheets created this session.
  /// Duplicates carry the id of the sheet they were copied from.
  readonly added: Map<string, { name: string; sourceSheetId?: string }>
  /// Removed sheet ids — original sheets and added ones alike.
  readonly removed: Set<string>
  /// Original sheet id → new name (dropped when renamed back).
  readonly renamed: Map<string, string>
  /// Sheet id → desired visibility (dropped when toggled back to original).
  readonly hidden: Map<string, boolean>
  /// The tab order changed; the save sends the final on-screen order.
  orderDirty: boolean
}

export interface EditJournal {
  /// The mutation being recorded, and those of the step it takes back when it is an Undo's
  /// (mutationNumber); `oldest` is the first that Undo can still take back.
  step?: { readonly mutation: number; readonly undone: readonly number[]; readonly oldest?: number }
  readonly cells: Map<string, Map<string, JournalEntry>>
  /// Constant range fills stay declarative so whole-column AI operations do
  /// not allocate one JournalEntry (and one save object) per cell.
  readonly bulkConstantFills: Map<string, JournalBulkConstantFill[]>
  /// Ordered per sheet; cell entries are kept in post-operation coordinates.
  readonly structuralOps: Map<string, StructuralJournalOp[]>
  /// What each insert, delete or move of rows or columns did, by its mutation, for its Undo.
  readonly lineMoves: Map<number, LineMove>
  /// What moved in a CSV or TSV since it opened, sorts included; never saved (cell-moves.ts).
  readonly cellMoves: Map<string, CellMove[]>
  /// Keyed by chart part path; successive edits to one chart merge.
  readonly chartEdits: Map<string, Omit<WorkbookChartEdit, 'chartPath'>>
  /// Floating visuals created this session; the save writes each as a new
  /// drawing/chart part pair.
  readonly visualAdds: WorkbookVisualObject[]
  /// Edits to visuals already in the file, keyed by visual id: an anchor
  /// rewrite (move/resize) or a removal, located by (drawingPath, index).
  readonly visualEdits: Map<string, VisualEditEntry>
  readonly tableGrowth: Map<
    string,
    {
      name: string
      after: number
      rows: number
      columns: number
    }[]
  >
  /// Tables created this session; the save writes each as a new xl/tables
  /// part registered on its worksheet.
  readonly tableAdds: WorkbookTableAdd[]
  /// Pivots created this session; the baked cells ride the normal cell
  /// journal, the save additionally writes native pivot parts.
  readonly pivotAdds: WorkbookPivotAdd[]
  /// Sparkline groups created this session (x14 extLst on save).
  readonly sparklineAdds: SparklineAddEntry[]
  /// Whether a picture was placed in a cell this session.
  placedInCell?: true
  readonly sheets: SheetJournal
  /// Sheets whose filter changed; the save snapshots their live filter model
  /// instead of replaying mutations.
  readonly filterDirty: Set<string>
  /// `sheetId table` of each filter that changed (no table: the sheet's own); the save leaves the
  /// others as the file has them.
  readonly filtersEdited: Set<string>
  /// Sheets whose conditional formatting changed; the save snapshots the full
  /// rule set declaratively (same recipe as filters).
  readonly cfDirty: Set<string>
  /// Sheets whose data validation changed; saved like cfDirty.
  readonly dvDirty: Set<string>
  /// Desired sheet-protection state (dropped when toggled back to original).
  readonly sheetProtection: Map<string, SheetProtectionWish>
  /// Desired workbook structure-protection state (null = untouched).
  readonly workbookProtection: { desired: boolean | null }
  /// Sheets whose allow-edit-range set changed; the save snapshots the live
  /// set (same recipe as filters).
  readonly protectedRangesDirty: Set<string>
  /// Document theme change; only the halves the user touched are present.
  readonly theme: {
    colors?: { name: string; values: string[] }
    fonts?: { name: string; major: string; minor: string }
  }
  /// The defined-name set changed; the save snapshots the full model.
  readonly definedNames: { dirty: boolean }
  /// sheetId → "row:column" → link target ('#Sheet!A1' internal, URL
  /// external), or null for a removed link. Coordinates live in the same
  /// post-operation space as cell entries.
  readonly hyperlinks: Map<string, Map<string, string | null>>
  /// The file's own links as far as they are read, in the same space; never saved.
  readonly fileLinks: Map<string, Map<string, string>>
  /// Blocks that came from another sheet, by the sheet that got them; the operation itself
  /// stands in the list of the sheet they left.
  readonly arrivals: Map<string, CellMoveOp[]>
  /// sheetId → accumulated Page Layout settings; only fields the user touched
  /// this session are present, everything else stays verbatim in the file.
  readonly pageSetup: Map<string, PageSetupJournalState>
  /// Sheets whose notes changed; the save snapshots the live note set (same
  /// recipe as filters).
  readonly noteDirty: Set<string>
  /// pivotCacheDefinition part paths whose pivots were recomputed this
  /// session; the save flags them refreshOnLoad so Excel rebuilds its cache.
  readonly pivotCacheRefresh: Set<string>
  /// Pivots whose layout grew during refresh: the pivot's part → new output area. On
  /// save, the pivotTableDefinition's location ref is widened to the new area
  /// (multiple refreshes of the same pivot keep only the last one). When relayout
  /// (an A3 layout edit) is present, the saver regenerates from the new layout
  /// definition/cacheDefinition.
  readonly pivotRefreshUpdates: Map<
    string,
    {
      cachePath: string
      sheetId: string
      newOutputRef: string
      layout?: PivotRefreshLayout
      relayout?: WorkbookPivotAdd
    }
  >
}

/// One printed header or footer: Excel's left/center/right sections. Text
/// carries Excel field codes verbatim (&P page, &N pages, &D date, &T time,
/// &F file name, &A sheet name, && literal ampersand).
export interface HeaderFooterParts {
  readonly left?: string | undefined
  readonly center?: string | undefined
  readonly right?: string | undefined
}

export interface PageSetupJournalState {
  orientation?: 'portrait' | 'landscape'
  /// OOXML paper-size code (1 = Letter, 9 = A4, …).
  paperSize?: number
  scale?: number
  /// 0 = automatic.
  fitToWidth?: number
  fitToHeight?: number
  /// Scale and fit are exclusive; whichever the user touched last wins.
  fitToPage?: boolean
  margins?: 'normal' | 'wide' | 'narrow'
  printGridlines?: boolean
  printHeadings?: boolean
  showGridlines?: boolean
  /// sheetView/@zoomScale (10-400): normal-view zoom percent. Excel persists
  /// zoom in the file; unjournaled, the post-save session reload snapped the
  /// view back to the file's stored zoom.
  zoomScale?: number
  /// sheetView/@showFormulas: the sheet renders formulas instead of values.
  showFormulas?: boolean
  /// sheetView/@showRowColHeaders: row/column heading strips.
  showHeadings?: boolean
  /// A1 range to print, or null to clear the print area.
  printArea?: string | null
  /// Rows repeated at the top of every page ("1:2"), or null to clear.
  printTitles?: string | null
  /// Frozen pane counts (0/0 = unfrozen); saved as sheetView <pane>.
  frozenRows?: number
  frozenColumns?: number
  /// Printed header/footer, or null to clear; saved as <headerFooter>.
  header?: HeaderFooterParts | null
  footer?: HeaderFooterParts | null
  /// Manual page breaks (0-based index of the row/column after the break).
  /// Presence replaces the sheet's break set; [] clears all manual breaks.
  rowBreaks?: number[]
  colBreaks?: number[]
  /// Sheet tab color "#RRGGBB", or null to remove it; saved as <sheetPr><tabColor>.
  tabColor?: string | null
}

export interface CellRange {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

export function createEditJournal(): EditJournal {
  return {
    cells: new Map(),
    bulkConstantFills: new Map(),
    structuralOps: new Map(),
    lineMoves: new Map(),
    cellMoves: new Map(),
    chartEdits: new Map(),
    visualAdds: [],
    visualEdits: new Map(),
    tableAdds: [],
    tableGrowth: new Map(),
    pivotAdds: [],
    sparklineAdds: [],
    sheets: {
      added: new Map(),
      removed: new Set(),
      renamed: new Map(),
      hidden: new Map(),
      orderDirty: false,
    },
    filterDirty: new Set(),
    filtersEdited: new Set(),
    cfDirty: new Set(),
    dvDirty: new Set(),
    sheetProtection: new Map(),
    workbookProtection: { desired: null },
    protectedRangesDirty: new Set(),
    theme: {},
    definedNames: { dirty: false },
    hyperlinks: new Map(),
    fileLinks: new Map(),
    arrivals: new Map(),
    pageSetup: new Map(),
    noteDirty: new Set(),
    pivotCacheRefresh: new Set(),
    pivotRefreshUpdates: new Map(),
  }
}

export function recordNoteChange(journal: EditJournal, sheetId: string): void {
  journal.noteDirty.add(sheetId)
}

export function recordPivotCacheRefresh(journal: EditJournal, cachePath: string): void {
  journal.pivotCacheRefresh.add(cachePath)
}

/// Records one pivot output-area expansion after layout growth (location ref
/// write-back) with the layout it has then; when relayout is present it is an A3 layout edit, and the saver
/// regenerates definition/cacheDefinition from it.
export function recordPivotRefreshUpdate(
  journal: EditJournal,
  path: string,
  cachePath: string,
  sheetId: string,
  newOutputRef: string,
  change: { layout?: PivotRefreshLayout; relayout?: WorkbookPivotAdd },
): void {
  journal.pivotRefreshUpdates.set(path, {
    cachePath,
    sheetId,
    newOutputRef,
    ...change,
  })
}

export function recordPageSetup(
  journal: EditJournal,
  sheetId: string,
  patch: PageSetupJournalState,
): void {
  const state = journal.pageSetup.get(sheetId) ?? {}
  journal.pageSetup.set(sheetId, { ...state, ...patch })
}

export function toSavePageSetupStates(
  journal: EditJournal,
): ({ sheetId: string } & PageSetupJournalState)[] {
  return [...journal.pageSetup]
    .filter(([sheetId]) => !isSheetRemoved(journal, sheetId))
    .filter(([, state]) => Object.keys(state).length > 0)
    .map(([sheetId, state]) => ({ sheetId, ...state }))
}

export function recordDefinedNamesChange(journal: EditJournal): void {
  journal.definedNames.dirty = true
}

export function recordWorkbookProtection(
  journal: EditJournal,
  desired: boolean,
  original: boolean,
): void {
  journal.workbookProtection.desired = desired === original ? null : desired
}

export function recordProtectedRangesChange(journal: EditJournal, sheetId: string): void {
  journal.protectedRangesDirty.add(sheetId)
}

export function recordThemeColors(
  journal: EditJournal,
  name: string,
  values: readonly string[],
): void {
  journal.theme.colors = { name, values: [...values] }
}

export function recordThemeFonts(
  journal: EditJournal,
  name: string,
  major: string,
  minor: string,
): void {
  journal.theme.fonts = { name, major, minor }
}

export function recordSheetProtection(
  journal: EditJournal,
  sheetId: string,
  desired: SheetProtectionWish,
  original: boolean,
): void {
  if (desired === original) journal.sheetProtection.delete(sheetId)
  else journal.sheetProtection.set(sheetId, desired)
}

export function recordCfChange(journal: EditJournal, sheetId: string): void {
  journal.cfDirty.add(sheetId)
}

export function recordDvChange(journal: EditJournal, sheetId: string): void {
  journal.dvDirty.add(sheetId)
}

export function recordHyperlinkEdit(
  journal: EditJournal,
  sheetId: string,
  row: number,
  column: number,
  target: string | null,
): void {
  const links = journal.hyperlinks.get(sheetId) ?? new Map<string, string | null>()
  links.set(`${row}:${column}`, target)
  journal.hyperlinks.set(sheetId, links)
}

export function hyperlinkEditAt(
  journal: EditJournal,
  sheetId: string,
  row: number,
  column: number,
): string | null | undefined {
  return journal.hyperlinks.get(sheetId)?.get(`${row}:${column}`)
}

export function toSaveHyperlinkEdits(journal: EditJournal): WorkbookHyperlinkEdit[] {
  const edits: WorkbookHyperlinkEdit[] = []
  for (const [sheetId, links] of journal.hyperlinks) {
    if (isSheetRemoved(journal, sheetId)) continue
    for (const [key, target] of links) {
      const [row, column] = key.split(':').map(Number)
      if (row === undefined || column === undefined) continue
      edits.push({ sheetId, row, column, target })
    }
  }
  return edits
}

export function recordFilterChange(journal: EditJournal, sheetId: string, table = ''): void {
  journal.filterDirty.add(sheetId)
  journal.filtersEdited.add(`${sheetId} ${table}`)
}

/** A copied sheet has gone through what moved the cells of its source. */
function copyMoves(journal: EditJournal, sheetId: string, source: string): void {
  const copy = <T>(lists: Map<string, T[]>) => {
    const list = lists.get(source)
    if (list?.length) lists.set(sheetId, [...list])
    else lists.delete(sheetId)
  }
  copy(journal.structuralOps)
  copy(journal.arrivals)
  copy(journal.tableGrowth)
}

export function recordSheetInsert(
  journal: EditJournal,
  sheetId: string,
  name: string,
  redone = false,
): void {
  // made again by a Redo, a copy's own list has operations from before the Undo, and those it
  // shares have a new place among them; its source stands as when it was copied
  const source = journal.sheets.added.get(sheetId)?.sourceSheetId
  if (redone && source !== undefined) copyMoves(journal, sheetId, source)
  // A re-insert of a previously removed sheet (undo of the removal) just
  // clears the mark; its journal entries were kept and stay valid.
  if (journal.sheets.removed.delete(sheetId)) return
  journal.sheets.added.set(sheetId, { name })
}

export function recordSheetRemove(journal: EditJournal, sheetId: string): void {
  journal.sheets.removed.add(sheetId)
}

/// Records a sheet copy. The save clones the source's worksheet part, so the
/// journal only needs the source's *pending* edits copied across — they bring
/// the clone up to the source's on-screen state at duplication time.
export function recordSheetDuplicate(
  journal: EditJournal,
  sheetId: string,
  name: string,
  sourceSheetId: string,
): void {
  if (journal.sheets.removed.delete(sheetId)) return
  journal.sheets.added.set(sheetId, { name, sourceSheetId })
  const sourceCells = journal.cells.get(sourceSheetId)
  if (sourceCells && sourceCells.size > 0) {
    journal.cells.set(sheetId, new Map(sourceCells))
  }
  const sourceFills = journal.bulkConstantFills.get(sourceSheetId)
  if (sourceFills && sourceFills.length > 0) {
    const copiedIds = new Map<number, number>()
    journal.bulkConstantFills.set(
      sheetId,
      sourceFills.map((fill) => {
        let journalId = copiedIds.get(fill.journalId)
        if (journalId === undefined) {
          journalId = ++bulkConstantFillSequence
          copiedIds.set(fill.journalId, journalId)
        }
        return { ...fill, sheetId, journalId }
      }),
    )
  }
  const sourceLinks = journal.hyperlinks.get(sourceSheetId)
  if (sourceLinks && sourceLinks.size > 0) {
    journal.hyperlinks.set(sheetId, new Map(sourceLinks))
  }
  const fileLinks = journal.fileLinks.get(sourceSheetId)
  if (fileLinks) journal.fileLinks.set(sheetId, new Map(fileLinks))
  copyMoves(journal, sheetId, sourceSheetId)
  // Freeze, zoom and print settings: the clone has the file's, the copy on
  // screen has the source's pending ones.
  const sourceSetup = journal.pageSetup.get(sourceSheetId)
  if (sourceSetup && Object.keys(sourceSetup).length > 0) {
    journal.pageSetup.set(sheetId, {
      ...sourceSetup,
      ...(sourceSetup.rowBreaks ? { rowBreaks: [...sourceSetup.rowBreaks] } : {}),
      ...(sourceSetup.colBreaks ? { colBreaks: [...sourceSetup.colBreaks] } : {}),
    })
  }
  const sourceProtection = journal.sheetProtection.get(sourceSheetId)
  if (sourceProtection !== undefined) journal.sheetProtection.set(sheetId, sourceProtection)
  // Snapshot-saved state: Univer's copy re-emits rules, filters and notes for
  // the copy only when the source has some, so a source emptied this session
  // would leave the copy with the file's set. The copy's live model (and, for
  // allow-edit ranges, the state seeded by inheritDuplicateFileState) is what
  // the save snapshots.
  for (const marks of [
    journal.filterDirty,
    journal.cfDirty,
    journal.dvDirty,
    journal.noteDirty,
    journal.protectedRangesDirty,
  ]) {
    if (marks.has(sourceSheetId)) marks.add(sheetId)
  }
  for (const key of [...journal.filtersEdited])
    if (key.startsWith(`${sourceSheetId} `))
      journal.filtersEdited.add(sheetId + key.slice(sourceSheetId.length))
}

/// Walks duplicate-of-duplicate chains back to a sheet that exists in the
/// file. Returns undefined when the chain ends at a sheet created this
/// session — its content is entirely journal-owned, so a blank part works.
export function resolveDuplicateSource(journal: EditJournal, sheetId: string): string | undefined {
  let current = sheetId
  for (;;) {
    const added = journal.sheets.added.get(current)
    if (!added) return current
    if (added.sourceSheetId === undefined) return undefined
    current = added.sourceSheetId
  }
}

export function recordSheetRename(
  journal: EditJournal,
  sheetId: string,
  name: string,
  originalName: string | undefined,
): void {
  const added = journal.sheets.added.get(sheetId)
  const previous = added?.name ?? journal.sheets.renamed.get(sheetId) ?? originalName
  // The grid rewrites the formulas it holds; the journal rewrites its own, so a formula
  // evicted from the loaded window follows the rename too (the save receives final names).
  if (previous !== undefined && previous !== name) renameSheetInJournal(journal, previous, name)
  if (added) {
    // Keep the duplicate provenance: dropping sourceSheetId here made a
    // renamed copy save as a BLANK added sheet (duplicate_sheet with a name
    // renames immediately, so the copied part silently lost all content).
    journal.sheets.added.set(sheetId, { ...added, name })
    return
  }
  if (name === originalName) journal.sheets.renamed.delete(sheetId)
  else journal.sheets.renamed.set(sheetId, name)
}

export function renameSparklineRefs(cells: SparklineAddEntry['cells'], from: string, to: string) {
  return cells.map((c) => ({ ...c, sourceRef: renameSheetInFormula(c.sourceRef, from, to) }))
}

/// Every journaled formula, link target and sparkline source that names `before` names
/// `after` instead (the gateway's one sheet-reference parser: quoted names, any letter
/// case, other workbooks untouched).
function renameSheetInJournal(journal: EditJournal, before: string, after: string): void {
  for (const cells of journal.cells.values()) {
    for (const [key, entry] of cells)
      cells.set(
        key,
        entry.formula === undefined
          ? entry
          : { ...entry, formula: renameSheetInFormula(entry.formula, before, after) },
      )
  }
  for (const links of journal.hyperlinks.values()) {
    for (const [key, target] of links) {
      if (target !== null) links.set(key, renameSheetInLinkTarget(target, before, after))
    }
  }
  journal.sparklineAdds.forEach((entry, i) => {
    journal.sparklineAdds[i] = { ...entry, cells: renameSparklineRefs(entry.cells, before, after) }
  })
}

export function isSheetRemoved(journal: EditJournal, sheetId: string): boolean {
  return journal.sheets.removed.has(sheetId)
}

export function recordSheetOrderChange(journal: EditJournal): void {
  journal.sheets.orderDirty = true
}

export function recordSheetHidden(
  journal: EditJournal,
  sheetId: string,
  hidden: boolean,
  originallyHidden: boolean,
): void {
  if (hidden === originallyHidden) journal.sheets.hidden.delete(sheetId)
  else journal.sheets.hidden.set(sheetId, hidden)
}

export function sheetOpCount(journal: EditJournal): number {
  const { added, removed, renamed, hidden, orderDirty } = journal.sheets
  let total = orderDirty ? 1 : 0
  for (const sheetId of added.keys()) if (!removed.has(sheetId)) total += 1
  for (const sheetId of removed) if (!added.has(sheetId)) total += 1
  for (const sheetId of renamed.keys()) if (!removed.has(sheetId)) total += 1
  for (const sheetId of hidden.keys()) if (!removed.has(sheetId)) total += 1
  return total
}

export function toSaveSheetOps(journal: EditJournal): WorkbookSheetOp[] {
  const { added, removed, renamed, hidden, orderDirty } = journal.sheets
  const replayed = replayedSheets(journal)
  const ops: WorkbookSheetOp[] = []
  for (const [sheetId, sheet] of added) {
    if (removed.has(sheetId) && !replayed.has(sheetId)) continue
    const source =
      sheet.sourceSheetId === undefined
        ? undefined
        : resolveDuplicateSource(journal, sheet.sourceSheetId)
    ops.push(
      source === undefined
        ? { kind: 'add-sheet', sheetId, name: sheet.name }
        : { kind: 'duplicate-sheet', sheetId, name: sheet.name, sourceSheetId: source },
    )
  }
  for (const sheetId of removed) {
    if (!added.has(sheetId) || replayed.has(sheetId)) ops.push({ kind: 'remove-sheet', sheetId })
  }
  for (const [sheetId, newName] of renamed) {
    if (!removed.has(sheetId)) ops.push({ kind: 'rename-sheet', sheetId, newName })
  }
  for (const [sheetId, isHidden] of hidden) {
    if (!removed.has(sheetId)) ops.push({ kind: 'set-sheet-hidden', sheetId, hidden: isHidden })
  }
  if (orderDirty) ops.push({ kind: 'reorder-sheets' })
  return ops
}

interface BulkConstantFillRecord {
  readonly fill: JournalBulkConstantFill
  /// The value entries the fill superseded, as plain data: the fill's undo
  /// must put them back or undoing the fill would also revert the clear/copy
  /// that preceded it.
  readonly purgedCells: JournalEntry[]
}

/// The entry with only its styling; null when it has none.
function withoutContent({ row, column, style, styleReset }: JournalEntry): JournalEntry | null {
  if (!style && styleReset === undefined) return null
  return {
    row,
    column,
    hasValue: false,
    value: null,
    ...(style === undefined ? {} : { style }),
    ...(styleReset === undefined ? {} : { styleReset }),
  }
}

export function recordBulkConstantFill(
  journal: EditJournal,
  fill: WorkbookBulkConstantFill,
): BulkConstantFillRecord {
  const entry: JournalBulkConstantFill =
    'journalId' in fill && typeof fill.journalId === 'number'
      ? (fill as JournalBulkConstantFill)
      : { ...fill, journalId: ++bulkConstantFillSequence }
  const fills = journal.bulkConstantFills.get(fill.sheetId) ?? []
  fills.push(entry)
  journal.bulkConstantFills.set(fill.sheetId, fills)
  // Earlier per-cell value entries under the fill (a clear_range that emptied
  // the column, a stale write) must not outlive it: reads give cell entries
  // priority and the save planner applies them after fills, so leaving them
  // in place silently reverts the filled cells. Drop their value part; keep
  // styling, which the fill does not touch.
  const purgedCells: JournalEntry[] = []
  const cells = journal.cells.get(fill.sheetId)
  if (cells) {
    for (const [key, cell] of cells) {
      if (
        !cell.hasValue ||
        cell.row < fill.startRow ||
        cell.row > fill.endRow ||
        cell.column < fill.startColumn ||
        cell.column > fill.endColumn
      )
        continue
      purgedCells.push(cell)
      const styled = withoutContent(cell)
      if (styled) cells.set(key, styled)
      else cells.delete(key)
    }
  }
  return { fill: entry, purgedCells }
}

/// Reinstates entries a bulk fill purged, when that fill is undone.
export function restoreJournalCells(
  journal: EditJournal,
  sheetId: string,
  entries: readonly JournalEntry[],
): void {
  if (entries.length === 0) return
  let cells = journal.cells.get(sheetId)
  if (!cells) {
    cells = new Map()
    journal.cells.set(sheetId, cells)
  }
  for (const entry of entries) cells.set(`${entry.row}:${entry.column}`, entry)
}

export function removeBulkConstantFill(journal: EditJournal, fill: WorkbookBulkConstantFill): void {
  const fills = journal.bulkConstantFills.get(fill.sheetId)
  if (!fills) return
  const journalId =
    'journalId' in fill && typeof fill.journalId === 'number' ? fill.journalId : undefined
  if (journalId === undefined) {
    const at = fills.lastIndexOf(fill as JournalBulkConstantFill)
    if (at >= 0) fills.splice(at, 1)
  } else {
    for (let at = fills.length - 1; at >= 0; at -= 1) {
      if (fills[at]?.journalId === journalId) fills.splice(at, 1)
    }
  }
  if (fills.length === 0) journal.bulkConstantFills.delete(fill.sheetId)
}

export function toSaveBulkConstantFills(journal: EditJournal): WorkbookBulkConstantFill[] {
  const fills: WorkbookBulkConstantFill[] = []
  for (const [sheetId, entries] of journal.bulkConstantFills) {
    if (isSheetRemoved(journal, sheetId)) continue
    for (const { journalId: _journalId, ...fill } of entries) fills.push(fill)
  }
  return fills
}

/// Ordered range fills use last-write-wins semantics; an explicit per-cell
/// journal entry always wins because it represents a later/specific edit.
export function bulkConstantFillValueAt(
  journal: EditJournal,
  sheetId: string,
  row: number,
  column: number,
): { found: true; value: WorkbookBulkConstantFill['value'] } | { found: false } {
  if (journal.cells.get(sheetId)?.get(`${row}:${column}`)?.hasValue) return { found: false }
  const fills = journal.bulkConstantFills.get(sheetId)
  if (!fills) return { found: false }
  for (let at = fills.length - 1; at >= 0; at -= 1) {
    const fill = fills[at]
    if (
      fill &&
      row >= fill.startRow &&
      row <= fill.endRow &&
      column >= fill.startColumn &&
      column <= fill.endColumn
    ) {
      return { found: true, value: fill.value }
    }
  }
  return { found: false }
}

export function journalCellContentAt(
  journal: EditJournal,
  sheetId: string,
  row: number,
  column: number,
):
  | {
      found: true
      value: WorkbookBulkConstantFill['value']
      formula: string | null
    }
  | { found: false } {
  const entry = journal.cells.get(sheetId)?.get(`${row}:${column}`)
  if (entry?.hasValue) {
    return {
      found: true,
      value: entry.value,
      formula: entry.formula ?? null,
    }
  }
  const fill = bulkConstantFillValueAt(journal, sheetId, row, column)
  return fill.found ? { found: true, value: fill.value, formula: null } : fill
}
