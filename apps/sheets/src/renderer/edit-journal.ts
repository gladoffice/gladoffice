// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  renameSheetInFormula,
  renameSheetInLinkTarget,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import type { RangeMove } from '@gladoffice/xlsx-gateway/glad/xlsx-move-range'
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
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { boundsToA1 } from './ai/selection-scope'
import type { SparklineAddEntry, VisualEditEntry } from './edit-journal-visuals'
import { say, sayCells, type JournalPlace } from './journal-places'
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
  sayVisual,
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
  removeStructuralOp,
  recordStructuralOp,
  toSaveStructuralOps,
} from './edit-journal-structure'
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
  /// Clear Formats / Clear All: the cell returns to the default style before
  /// any remaining `style` delta applies.
  readonly styleReset?: boolean
}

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
  | RangeMove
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

/// Whether ops moved the sheet's rows, columns or merges away from the file's: a moved
/// block is in the journal cell by cell, so the file's other cells are where they were.
export const changesStructure = (ops: readonly StructuralJournalOp[] | undefined): boolean =>
  ops?.some((op) => op.kind !== 'move-range') ?? false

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
  /// The places of the writes no report has told yet (journal-places.ts).
  readonly said: JournalPlace[]
  readonly cells: Map<string, Map<string, JournalEntry>>
  /// Constant range fills stay declarative so whole-column AI operations do
  /// not allocate one JournalEntry (and one save object) per cell.
  readonly bulkConstantFills: Map<string, JournalBulkConstantFill[]>
  /// Ordered per sheet; cell entries are kept in post-operation coordinates.
  readonly structuralOps: Map<string, StructuralJournalOp[]>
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
  /// Tables created this session; the save writes each as a new xl/tables
  /// part registered on its worksheet.
  readonly tableAdds: WorkbookTableAdd[]
  /// Pivots created this session; the baked cells ride the normal cell
  /// journal, the save additionally writes native pivot parts.
  readonly pivotAdds: WorkbookPivotAdd[]
  /// Sparkline groups created this session (x14 extLst on save).
  readonly sparklineAdds: SparklineAddEntry[]
  readonly sheets: SheetJournal
  /// Sheets whose filter changed; the save snapshots their live filter model
  /// instead of replaying mutations.
  readonly filterDirty: Set<string>
  /// Sheets whose conditional formatting changed; the save snapshots the full
  /// rule set declaratively (same recipe as filters).
  readonly cfDirty: Set<string>
  /// Sheets whose data validation changed; saved like cfDirty.
  readonly dvDirty: Set<string>
  /// Desired sheet-protection state (dropped when toggled back to original).
  readonly sheetProtection: Map<string, boolean>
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
  /// sheetId → accumulated Page Layout settings; only fields the user touched
  /// this session are present, everything else stays verbatim in the file.
  readonly pageSetup: Map<string, PageSetupJournalState>
  /// Sheets whose notes changed; the save snapshots the live note set (same
  /// recipe as filters).
  readonly noteDirty: Set<string>
  /// pivotCacheDefinition part paths whose pivots were recomputed this
  /// session; the save flags them refreshOnLoad so Excel rebuilds its cache.
  readonly pivotCacheRefresh: Set<string>
  /// Pivots whose layout grew during refresh: cachePath → new output area. On
  /// save, the pivotTableDefinition's location ref is widened to the new area
  /// (multiple refreshes of the same pivot keep only the last one). When relayout
  /// (an A3 layout edit) is present, the saver regenerates from the new layout
  /// definition/cacheDefinition.
  readonly pivotRefreshUpdates: Map<
    string,
    {
      sheetId: string
      newOutputRef: string
      relayout?: WorkbookPivotAdd
    }
  >
}

/// One printed header or footer: Excel's left/center/right sections. Text
/// carries Excel field codes verbatim (&P page, &N pages, &D date, &T time,
/// &F file name, &A sheet name, && literal ampersand).
export interface HeaderFooterParts {
  readonly left?: string
  readonly center?: string
  readonly right?: string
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
    said: [],
    cells: new Map(),
    bulkConstantFills: new Map(),
    structuralOps: new Map(),
    cellMoves: new Map(),
    chartEdits: new Map(),
    visualAdds: [],
    visualEdits: new Map(),
    tableAdds: [],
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
    cfDirty: new Set(),
    dvDirty: new Set(),
    sheetProtection: new Map(),
    workbookProtection: { desired: null },
    protectedRangesDirty: new Set(),
    theme: {},
    definedNames: { dirty: false },
    hyperlinks: new Map(),
    pageSetup: new Map(),
    noteDirty: new Set(),
    pivotCacheRefresh: new Set(),
    pivotRefreshUpdates: new Map(),
  }
}

export function recordNoteChange(journal: EditJournal, sheetId: string): void {
  journal.noteDirty.add(sheetId)
  say(journal, sheetId, 'notes')
}

export function recordPivotCacheRefresh(journal: EditJournal, cachePath: string): void {
  journal.pivotCacheRefresh.add(cachePath)
  say(journal, null, 'a pivot table refreshed')
}

/// Records one pivot output-area expansion after layout growth (location ref
/// write-back); when relayout is present it is an A3 layout edit, and the saver
/// regenerates definition/cacheDefinition from it.
export function recordPivotRefreshUpdate(
  journal: EditJournal,
  cachePath: string,
  sheetId: string,
  newOutputRef: string,
  relayout?: WorkbookPivotAdd,
): void {
  journal.pivotRefreshUpdates.set(cachePath, {
    sheetId,
    newOutputRef,
    ...(relayout === undefined ? {} : { relayout }),
  })
  say(journal, sheetId, `pivot table ${newOutputRef}`)
}

export function recordPageSetup(
  journal: EditJournal,
  sheetId: string,
  patch: PageSetupJournalState,
): void {
  const state = journal.pageSetup.get(sheetId) ?? {}
  journal.pageSetup.set(sheetId, { ...state, ...patch })
  say(journal, sheetId, `page and view: ${JSON.stringify(patch)}`)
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
  say(journal, null, 'defined names')
}

export function recordWorkbookProtection(
  journal: EditJournal,
  desired: boolean,
  original: boolean,
): void {
  journal.workbookProtection.desired = desired === original ? null : desired
  say(journal, null, `the sheets' structure, ${desired ? '' : 'un'}protected`)
}

export function recordProtectedRangesChange(journal: EditJournal, sheetId: string): void {
  journal.protectedRangesDirty.add(sheetId)
  say(journal, sheetId, 'the ranges open for editing')
}

export function recordThemeColors(
  journal: EditJournal,
  name: string,
  values: readonly string[],
): void {
  journal.theme.colors = { name, values: [...values] }
  say(journal, null, `theme colors ${name}`)
}

export function recordThemeFonts(
  journal: EditJournal,
  name: string,
  major: string,
  minor: string,
): void {
  journal.theme.fonts = { name, major, minor }
  say(journal, null, `theme fonts ${name}`)
}

export function recordSheetProtection(
  journal: EditJournal,
  sheetId: string,
  desired: boolean,
  original: boolean,
): void {
  if (desired === original) journal.sheetProtection.delete(sheetId)
  else journal.sheetProtection.set(sheetId, desired)
  say(journal, sheetId, desired ? 'protected' : 'unprotected')
}

export function recordCfChange(journal: EditJournal, sheetId: string): void {
  journal.cfDirty.add(sheetId)
  say(journal, sheetId, 'conditional formats')
}

export function recordDvChange(journal: EditJournal, sheetId: string): void {
  journal.dvDirty.add(sheetId)
  say(journal, sheetId, 'data validation')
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
  say(journal, sheetId, `${columnLabel(column)}${row + 1} link ${target ?? 'removed'}`)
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

export function recordFilterChange(journal: EditJournal, sheetId: string): void {
  journal.filterDirty.add(sheetId)
  say(journal, sheetId, 'filter')
}

export function recordSheetInsert(journal: EditJournal, sheetId: string, name: string): void {
  say(journal, null, `sheet "${name}" added`)
  // A re-insert of a previously removed sheet (undo of the removal) just
  // clears the mark; its journal entries were kept and stay valid.
  if (journal.sheets.removed.delete(sheetId)) return
  journal.sheets.added.set(sheetId, { name })
}

export function recordSheetRemove(journal: EditJournal, sheetId: string): void {
  journal.sheets.removed.add(sheetId)
  say(journal, sheetId, 'sheet removed')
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
  say(journal, sourceSheetId, `copied as "${name}"`)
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
  const sourceOps = journal.structuralOps.get(sourceSheetId)
  if (sourceOps && sourceOps.length > 0) {
    journal.structuralOps.set(sheetId, [...sourceOps])
  }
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
  say(journal, null, `sheet "${previous}" is now "${name}"`)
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

/// Every journaled formula, link target and sparkline source that names `before` names
/// `after` instead (the gateway's one sheet-reference parser: quoted names, any letter
/// case, other workbooks untouched).
function renameSheetInJournal(journal: EditJournal, before: string, after: string): void {
  for (const cells of journal.cells.values()) {
    for (const [key, entry] of cells) {
      if (entry.formula === undefined) continue
      const formula = renameSheetInFormula(entry.formula, before, after)
      if (formula !== entry.formula) cells.set(key, { ...entry, formula })
    }
  }
  for (const links of journal.hyperlinks.values()) {
    for (const [key, target] of links) {
      if (target !== null) links.set(key, renameSheetInLinkTarget(target, before, after))
    }
  }
  journal.sparklineAdds.forEach((entry, index) => {
    journal.sparklineAdds[index] = {
      ...entry,
      cells: entry.cells.map((cell) => ({
        ...cell,
        sourceRef: renameSheetInFormula(cell.sourceRef, before, after),
      })),
    }
  })
}

export function isSheetRemoved(journal: EditJournal, sheetId: string): boolean {
  return journal.sheets.removed.has(sheetId)
}

export function recordSheetOrderChange(journal: EditJournal): void {
  journal.sheets.orderDirty = true
  say(journal, null, 'the order of the sheets')
}

export function recordSheetHidden(
  journal: EditJournal,
  sheetId: string,
  hidden: boolean,
  originallyHidden: boolean,
): void {
  if (hidden === originallyHidden) journal.sheets.hidden.delete(sheetId)
  else journal.sheets.hidden.set(sheetId, hidden)
  say(journal, sheetId, hidden ? 'hidden' : 'shown')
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
  const ops: WorkbookSheetOp[] = []
  for (const [sheetId, sheet] of added) {
    if (removed.has(sheetId)) continue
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
    if (!added.has(sheetId)) ops.push({ kind: 'remove-sheet', sheetId })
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
  say(journal, fill.sheetId, `${boundsToA1(fill)} filled`)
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
      if (cell.style !== undefined || cell.styleReset !== undefined) {
        cells.set(key, {
          row: cell.row,
          column: cell.column,
          hasValue: false,
          value: null,
          ...(cell.style === undefined ? {} : { style: cell.style }),
          ...(cell.styleReset === undefined ? {} : { styleReset: cell.styleReset }),
        })
      } else {
        cells.delete(key)
      }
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
  sayCells(journal, sheetId, entries)
}

export function removeBulkConstantFill(journal: EditJournal, fill: WorkbookBulkConstantFill): void {
  const fills = journal.bulkConstantFills.get(fill.sheetId)
  if (!fills) return
  say(journal, fill.sheetId, `undone: ${boundsToA1(fill)} filled`)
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
