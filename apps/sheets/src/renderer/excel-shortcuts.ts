// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Excel-standard shortcuts Univer doesn't ship.
 *
 * Univer's KeyCode enum stops at SPACE/arrows — Home, End, PageUp and
 * PageDown don't even have names, so nothing upstream can bind them. The
 * shortcut dispatcher matches on the raw browser keyCode, so registering
 * with the numeric codes works. Everything here reuses the
 * whenSheetEditorFocused precondition: with the cell editor or formula bar
 * active these keys keep their text-editing meaning.
 *
 * - Ctrl/Cmd+PgDn / PgUp: next / previous visible worksheet tab
 *   (mac also Option+←/→, Excel-for-mac parity)
 * - Ctrl/Cmd+Home: first unfrozen cell (A1 without frozen panes)
 * - Ctrl/Cmd+End: last used cell (content or formatting, like Excel)
 * - Home: start of the current row (first unfrozen column)
 * - Ctrl+Space / Shift+Space: select the whole column / row of the
 *   active cell (mac: ⌃Space — ⌘Space belongs to Spotlight)
 * - Ctrl+Shift+= / Ctrl+Numpad+ and Ctrl+- / Ctrl+Numpad-: insert / delete
 *   cells (whole rows/columns act directly, otherwise the dialog opens)
 * - mac editing keys Excel-for-Mac accepts next to Univer's own: ⌘Enter
 *   fills the selection like ⌃Enter, ⌃⌥Enter / ⌘⌥Enter break the line like
 *   ⌥Enter, ⌘T cycles the reference like F4
 * - Ctrl/Cmd+Z and Ctrl/Cmd+Y while a cell is edited: Univer binds its undo
 *   and redo keys only while no editor is active, though its undo service
 *   then steps the cell editor's own history; Excel and Google Sheets take
 *   back the typing. That history also holds the step that loaded the cell
 *   into the editor (undoing it leaves an editor that takes no more input),
 *   so it is dropped (guardCellEditorUndo). Ctrl/Cmd+Shift+Z redoes
 *   too, on the grid and in the cell editor (the platform's redo key)
 * - Home / End and Shift+Home / Shift+End in the cell editor and the formula bar: the
 *   caret to the start or end of the line, or the selection to it (Univer's editor has
 *   no Home or End key), so Shift+Home then Ctrl+B bolds the typed text
 */
import {
  CommandType,
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  EDITOR_ACTIVATED,
  FOCUSING_EDITOR_INPUT_FORMULA,
  FOCUSING_EDITOR_STANDALONE,
  FOCUSING_SHEET,
  FOCUSING_UNIVER_EDITOR,
  ICommandService,
  IContextService,
  IUndoRedoService,
  IUniverInstanceService,
  RANGE_DIRECTION,
  RANGE_TYPE,
  Rectangle,
  RedoCommand,
  UndoCommand,
  UniverInstanceType,
} from '@univerjs/core'
import type {
  DocumentDataModel,
  IAccessor,
  ICommand,
  Injector,
  IRange,
  Worksheet,
} from '@univerjs/core'
import { IShortcutService, KeyCode, MetaKeys } from '@univerjs/ui'
import type { IShortcutItem } from '@univerjs/ui'
import {
  SelectionMoveType,
  SetColHiddenCommand,
  SetRowHiddenCommand,
  SetSelectionsOperation,
  SetSpecificColsVisibleCommand,
  SetSpecificRowsVisibleCommand,
  SetWorksheetActivateCommand,
  SheetsSelectionsService,
  getCellAtRowCol,
  getSheetCommandTarget,
} from '@univerjs/sheets'
import {
  SetCellEditVisibleOperation,
  whenSheetEditorActivated,
  whenSheetEditorFocused,
} from '@univerjs/sheets-ui'
import { DocSelectionManagerService } from '@univerjs/docs'
import {
  BreakLineCommand,
  DocIMEInputManagerService,
  DocSelectionRenderService,
  DocStateChangeManagerService,
  ReplaceSnapshotCommand,
} from '@univerjs/docs-ui'
import { ReferenceAbsoluteOperation } from '@univerjs/sheets-formula-ui'
import { DeviceInputEventType, IRenderManagerService } from '@univerjs/engine-render'
import { combineLatest, startWith } from 'rxjs'
import type { UniverRuntime } from './univer-state'
import { requestCellsAction } from './insert-delete-cells'
import type { CellsMode } from './insert-delete-cells'

// browser keycodes Univer's KeyCode enum doesn't name
const KEY_PAGE_UP = 33
const KEY_PAGE_DOWN = 34
const KEY_END = 35
const KEY_HOME = 36
const KEY_NUMPAD_ADD = 107
const KEY_NUMPAD_SUBTRACT = 109

/** the next (step 1) or previous (step -1) visible sheet, without wrapping */
export const ACTIVATE_ADJACENT_SHEET_ID = 'gladoffice.command.activate-adjacent-sheet'
const SELECT_SHEET_HOME_ID = 'gladoffice.command.select-sheet-home'
const SELECT_SHEET_END_ID = 'gladoffice.command.select-sheet-end'
const SELECT_ROW_HOME_ID = 'gladoffice.command.select-row-home'
const SELECT_WHOLE_COLUMN_ID = 'gladoffice.command.select-whole-column'
const SELECT_WHOLE_ROW_ID = 'gladoffice.command.select-whole-row'
const HIDE_SELECTED_ROWS_ID = 'gladoffice.command.hide-selected-rows'
const UNHIDE_SELECTED_ROWS_ID = 'gladoffice.command.unhide-selected-rows'
const HIDE_SELECTED_COLS_ID = 'gladoffice.command.hide-selected-cols'
const UNHIDE_SELECTED_COLS_ID = 'gladoffice.command.unhide-selected-cols'
const INSERT_CELLS_ID = 'gladoffice.command.insert-cells'
const DELETE_CELLS_ID = 'gladoffice.command.delete-cells'
const CELL_EDITOR_LINE_EDGE_ID = 'gladoffice.command.cell-editor-line-edge'

/** where Home (or End) puts the caret in an editor's text: its line's first (last) offset */
function lineEdge(dataStream: string, offset: number, end: boolean): number {
  if (end) {
    const at = dataStream.slice(offset).search(/[\r\n]/)
    return at < 0 ? Math.max(0, dataStream.length - 2) : offset + at
  }
  const before = dataStream.slice(0, offset)
  return Math.max(before.lastIndexOf('\r'), before.lastIndexOf('\n')) + 1
}

/** first visible line at or after `from` (hidden rows/columns are not landing spots) */
function firstVisible(worksheet: Worksheet, axis: 'row' | 'column', from: number): number {
  const count = axis === 'row' ? worksheet.getRowCount() : worksheet.getColumnCount()
  for (let index = from; index < count; index += 1) {
    const visible = axis === 'row' ? worksheet.getRowVisible(index) : worksheet.getColVisible(index)
    if (visible) return index
  }
  return from
}

/** first visible cell outside the frozen panes (Excel's Ctrl+Home target) */
function unfrozenOrigin(worksheet: Worksheet): { row: number; column: number } {
  const freeze = worksheet.getConfig().freeze
  const row = freeze && freeze.ySplit > 0 && freeze.startRow > 0 ? freeze.startRow : 0
  const column = freeze && freeze.xSplit > 0 && freeze.startColumn > 0 ? freeze.startColumn : 0
  return {
    row: firstVisible(worksheet, 'row', row),
    column: firstVisible(worksheet, 'column', column),
  }
}

function selectCell(accessor: IAccessor, row: number, column: number): Promise<boolean> {
  const target = getSheetCommandTarget(accessor.get(IUniverInstanceService))
  if (!target) return Promise.resolve(false)
  const { workbook, worksheet } = target
  const destRange = getCellAtRowCol(row, column, worksheet)
  return accessor.get(ICommandService).executeCommand(SetSelectionsOperation.id, {
    unitId: workbook.getUnitId(),
    subUnitId: worksheet.getSheetId(),
    selections: [
      {
        range: Rectangle.clone(destRange),
        primary: {
          startRow: destRange.startRow,
          startColumn: destRange.startColumn,
          endRow: destRange.endRow,
          endColumn: destRange.endColumn,
          actualRow: row,
          actualColumn: column,
          isMerged: destRange.isMerged,
          isMergedMainCell: destRange.startRow === row && destRange.startColumn === column,
        },
      },
    ],
    type: SelectionMoveType.MOVE_END,
    reveal: true,
  })
}

/**
 * `usedEndOf` supplies the file's last used cell for a sheet id (sidecar
 * dimensions) — on streamed workbooks Univer's cell matrix only holds the
 * loaded window, so Ctrl+End takes whichever reaches further per axis.
 */
export function registerExcelShortcuts(
  runtime: UniverRuntime,
  usedEndOf?: (subUnitId: string) => { row: number; column: number } | null,
  openCellsDialog: (mode: CellsMode) => void = () => {},
): void {
  const injector = runtime.univer.__getInjector()
  const commandService = injector.get(ICommandService)
  const shortcutService = injector.get(IShortcutService)

  const activateAdjacentSheet: ICommand<{ step: number }> = {
    id: ACTIVATE_ADJACENT_SHEET_ID,
    type: CommandType.COMMAND,
    handler: (accessor, params) => {
      if (!params) return false
      const target = getSheetCommandTarget(accessor.get(IUniverInstanceService))
      if (!target) return false
      const { workbook } = target
      const visible = workbook.getSheets().filter((sheet) => sheet.getConfig().hidden !== 1)
      const activeId = workbook.getActiveSheet()?.getSheetId()
      const index = visible.findIndex((sheet) => sheet.getSheetId() === activeId)
      if (index < 0) return false
      const next = visible[index + params.step]
      if (!next) return false // Excel doesn't wrap at either end
      // SetWorksheetActivateCommand's handler is async — syncExecuteCommand
      // throws on promise-returning handlers. Await it instead; real key
      // repeats flush microtasks between events, so the next press reads the
      // fresh active sheet.
      return accessor.get(ICommandService).executeCommand(SetWorksheetActivateCommand.id, {
        unitId: workbook.getUnitId(),
        subUnitId: next.getSheetId(),
      })
    },
  }

  const selectSheetHome: ICommand = {
    id: SELECT_SHEET_HOME_ID,
    type: CommandType.COMMAND,
    handler: (accessor) => {
      const target = getSheetCommandTarget(accessor.get(IUniverInstanceService))
      if (!target) return false
      const origin = unfrozenOrigin(target.worksheet)
      return selectCell(accessor, origin.row, origin.column)
    },
  }

  const selectSheetEnd: ICommand = {
    id: SELECT_SHEET_END_ID,
    type: CommandType.COMMAND,
    handler: (accessor) => {
      const target = getSheetCommandTarget(accessor.get(IUniverInstanceService))
      if (!target) return false
      const matrix = target.worksheet.getCellMatrix()
      const loaded = matrix.getLength() === 0 ? null : matrix.getDataRange()
      const fileEnd = usedEndOf?.(target.worksheet.getSheetId()) ?? null
      if (!loaded && !fileEnd) return selectCell(accessor, 0, 0)
      return selectCell(
        accessor,
        Math.max(loaded?.endRow ?? 0, fileEnd?.row ?? 0, 0),
        Math.max(loaded?.endColumn ?? 0, fileEnd?.column ?? 0, 0),
      )
    },
  }

  const selectRowHome: ICommand = {
    id: SELECT_ROW_HOME_ID,
    type: CommandType.COMMAND,
    handler: (accessor) => {
      const target = getSheetCommandTarget(accessor.get(IUniverInstanceService))
      if (!target) return false
      const selection = accessor.get(SheetsSelectionsService).getCurrentLastSelection()
      if (!selection) return false
      const row = selection.primary?.actualRow ?? selection.range.startRow
      return selectCell(accessor, row, unfrozenOrigin(target.worksheet).column)
    },
  }

  const wholeRange = (accessor: IAccessor, kind: 'row' | 'column'): Promise<boolean> => {
    const target = getSheetCommandTarget(accessor.get(IUniverInstanceService))
    if (!target) return Promise.resolve(false)
    const { workbook, worksheet } = target
    const selection = accessor.get(SheetsSelectionsService).getCurrentLastSelection()
    if (!selection) return Promise.resolve(false)
    const { range, primary } = selection
    const destRange: IRange =
      kind === 'column'
        ? {
            startRow: 0,
            endRow: worksheet.getRowCount() - 1,
            startColumn: range.startColumn,
            endColumn: range.endColumn,
            rangeType: RANGE_TYPE.COLUMN,
          }
        : {
            startRow: range.startRow,
            endRow: range.endRow,
            startColumn: 0,
            endColumn: worksheet.getColumnCount() - 1,
            rangeType: RANGE_TYPE.ROW,
          }
    return accessor.get(ICommandService).executeCommand(SetSelectionsOperation.id, {
      unitId: workbook.getUnitId(),
      subUnitId: worksheet.getSheetId(),
      selections: [{ range: destRange, primary }],
      type: SelectionMoveType.MOVE_END,
    })
  }

  const selectWholeColumn: ICommand = {
    id: SELECT_WHOLE_COLUMN_ID,
    type: CommandType.COMMAND,
    handler: (accessor) => wholeRange(accessor, 'column'),
  }
  const selectWholeRow: ICommand = {
    id: SELECT_WHOLE_ROW_ID,
    type: CommandType.COMMAND,
    handler: (accessor) => wholeRange(accessor, 'row'),
  }

  /**
   * Excel's Ctrl+9/0 hides the rows/columns SPANNED by any selection —
   * Univer's own commands only act on header (ROW/COLUMN-type) selections,
   * so these wrappers convert the span and pass explicit ranges.
   */
  const axisRangeOf = (accessor: IAccessor, kind: 'row' | 'column'): IRange | null => {
    const target = getSheetCommandTarget(accessor.get(IUniverInstanceService))
    if (!target) return null
    const selection = accessor.get(SheetsSelectionsService).getCurrentLastSelection()
    if (!selection) return null
    const { range } = selection
    const { worksheet } = target
    return kind === 'row'
      ? {
          startRow: range.startRow,
          endRow: range.endRow,
          startColumn: 0,
          endColumn: worksheet.getColumnCount() - 1,
          rangeType: RANGE_TYPE.ROW,
        }
      : {
          startRow: 0,
          endRow: worksheet.getRowCount() - 1,
          startColumn: range.startColumn,
          endColumn: range.endColumn,
          rangeType: RANGE_TYPE.COLUMN,
        }
  }

  const hideOrUnhide = (
    accessor: IAccessor,
    kind: 'row' | 'column',
    action: 'hide' | 'unhide',
  ): Promise<boolean> => {
    const target = getSheetCommandTarget(accessor.get(IUniverInstanceService))
    const axisRange = axisRangeOf(accessor, kind)
    if (!target || !axisRange) return Promise.resolve(false)
    const { workbook, worksheet } = target
    if (action === 'hide') {
      // Excel refuses to hide every row/column; skip the whole-axis case
      const full =
        kind === 'row'
          ? axisRange.startRow === 0 && axisRange.endRow >= worksheet.getRowCount() - 1
          : axisRange.startColumn === 0 && axisRange.endColumn >= worksheet.getColumnCount() - 1
      if (full) return Promise.resolve(false)
    }
    const commandId =
      kind === 'row'
        ? action === 'hide'
          ? SetRowHiddenCommand.id
          : SetSpecificRowsVisibleCommand.id
        : action === 'hide'
          ? SetColHiddenCommand.id
          : SetSpecificColsVisibleCommand.id
    return accessor.get(ICommandService).executeCommand(commandId, {
      unitId: workbook.getUnitId(),
      subUnitId: worksheet.getSheetId(),
      ranges: [axisRange],
    })
  }

  const hideSelectedRows: ICommand = {
    id: HIDE_SELECTED_ROWS_ID,
    type: CommandType.COMMAND,
    handler: (accessor) => hideOrUnhide(accessor, 'row', 'hide'),
  }
  const unhideSelectedRows: ICommand = {
    id: UNHIDE_SELECTED_ROWS_ID,
    type: CommandType.COMMAND,
    handler: (accessor) => hideOrUnhide(accessor, 'row', 'unhide'),
  }
  const hideSelectedCols: ICommand = {
    id: HIDE_SELECTED_COLS_ID,
    type: CommandType.COMMAND,
    handler: (accessor) => hideOrUnhide(accessor, 'column', 'hide'),
  }
  const unhideSelectedCols: ICommand = {
    id: UNHIDE_SELECTED_COLS_ID,
    type: CommandType.COMMAND,
    handler: (accessor) => hideOrUnhide(accessor, 'column', 'unhide'),
  }

  const insertCells: ICommand = {
    id: INSERT_CELLS_ID,
    type: CommandType.COMMAND,
    handler: () => requestCellsAction(runtime, 'insert', openCellsDialog),
  }
  const deleteCells: ICommand = {
    id: DELETE_CELLS_ID,
    type: CommandType.COMMAND,
    handler: () => requestCellsAction(runtime, 'delete', openCellsDialog),
  }

  guardCellEditorUndo(injector)

  const cellEditorLineEdge: ICommand<{ end: boolean; extend: boolean }> = {
    id: CELL_EDITOR_LINE_EDGE_ID,
    type: CommandType.OPERATION,
    handler: (accessor, params) => {
      if (!params) return false
      const selections = accessor.get(DocSelectionManagerService)
      const range = selections.getActiveTextRange()
      const body = accessor
        .get(IUniverInstanceService)
        .getCurrentUnitOfType<DocumentDataModel>(UniverInstanceType.UNIVER_DOC)
        ?.getBody()
      if (!range || !body) return false
      const forward = range.collapsed || range.direction !== RANGE_DIRECTION.BACKWARD
      const anchor = forward ? range.startOffset : range.endOffset
      const focus = forward ? range.endOffset : range.startOffset
      const edge = lineEdge(body.dataStream, focus, params.end)
      selections.replaceDocRanges(
        [
          {
            startOffset: params.extend ? anchor : edge,
            endOffset: edge,
            ...(range.style ? { style: range.style } : {}),
          },
        ],
        undefined,
        false,
      )
      return true
    },
  }

  for (const command of [
    cellEditorLineEdge,
    activateAdjacentSheet,
    selectSheetHome,
    selectSheetEnd,
    selectRowHome,
    selectWholeColumn,
    selectWholeRow,
    hideSelectedRows,
    unhideSelectedRows,
    hideSelectedCols,
    unhideSelectedCols,
    insertCells,
    deleteCells,
  ]) {
    commandService.registerCommand(command)
  }

  const items: IShortcutItem[] = [
    {
      id: ACTIVATE_ADJACENT_SHEET_ID,
      binding: KEY_PAGE_DOWN | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorFocused,
      staticParameters: { step: 1 },
    },
    {
      id: ACTIVATE_ADJACENT_SHEET_ID,
      binding: KEY_PAGE_UP | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorFocused,
      staticParameters: { step: -1 },
    },
    // Excel-for-mac also switches tabs with Option+arrows; the zero base
    // binding makes these mac-only (the dispatcher skips falsy bindings)
    {
      id: ACTIVATE_ADJACENT_SHEET_ID,
      binding: 0,
      mac: KeyCode.ARROW_RIGHT | MetaKeys.ALT,
      preconditions: whenSheetEditorFocused,
      staticParameters: { step: 1 },
    },
    {
      id: ACTIVATE_ADJACENT_SHEET_ID,
      binding: 0,
      mac: KeyCode.ARROW_LEFT | MetaKeys.ALT,
      preconditions: whenSheetEditorFocused,
      staticParameters: { step: -1 },
    },
    {
      id: SELECT_SHEET_HOME_ID,
      binding: KEY_HOME | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorFocused,
    },
    {
      id: SELECT_SHEET_END_ID,
      binding: KEY_END | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorFocused,
    },
    {
      id: SELECT_ROW_HOME_ID,
      binding: KEY_HOME,
      preconditions: whenSheetEditorFocused,
    },
    // ⌘Space is Spotlight — Excel for mac uses real Ctrl+Space too
    {
      id: SELECT_WHOLE_COLUMN_ID,
      binding: KeyCode.SPACE | MetaKeys.CTRL_COMMAND,
      mac: KeyCode.SPACE | MetaKeys.MAC_CTRL,
      preconditions: whenSheetEditorFocused,
    },
    {
      id: SELECT_WHOLE_ROW_ID,
      binding: KeyCode.SPACE | MetaKeys.SHIFT,
      preconditions: whenSheetEditorFocused,
    },
    // Excel's hide/unhide: Ctrl+9/0 rows/columns, +Shift restores. Upstream
    // binds Ctrl+9 / Ctrl+Shift+0 to the header-selection-only commands
    // (no-ops on cell selections) and Ctrl+0 to zoom reset (priority 1) —
    // outrank them all; Excel semantics win on these keys.
    {
      id: HIDE_SELECTED_ROWS_ID,
      priority: 100,
      binding: KeyCode.Digit9 | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorFocused,
    },
    {
      id: UNHIDE_SELECTED_ROWS_ID,
      priority: 100,
      binding: KeyCode.Digit9 | MetaKeys.CTRL_COMMAND | MetaKeys.SHIFT,
      preconditions: whenSheetEditorFocused,
    },
    {
      id: HIDE_SELECTED_COLS_ID,
      priority: 100,
      binding: KeyCode.Digit0 | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorFocused,
    },
    {
      id: UNHIDE_SELECTED_COLS_ID,
      priority: 100,
      binding: KeyCode.Digit0 | MetaKeys.CTRL_COMMAND | MetaKeys.SHIFT,
      preconditions: whenSheetEditorFocused,
    },
    // Excel's Insert/Delete Cells. Upstream binds Ctrl+= / Ctrl+- to zoom
    // (priority 1); Ctrl+- goes to Excel semantics, plain Ctrl+= stays zoom-in.
    {
      id: INSERT_CELLS_ID,
      priority: 100,
      binding: KeyCode.EQUAL | MetaKeys.CTRL_COMMAND | MetaKeys.SHIFT,
      preconditions: whenSheetEditorFocused,
    },
    {
      id: INSERT_CELLS_ID,
      priority: 100,
      binding: KEY_NUMPAD_ADD | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorFocused,
    },
    {
      id: DELETE_CELLS_ID,
      priority: 100,
      binding: KeyCode.MINUS | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorFocused,
    },
    {
      id: DELETE_CELLS_ID,
      priority: 100,
      binding: KEY_NUMPAD_SUBTRACT | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorFocused,
    },
    // Upstream's ⌃Enter precondition (whenEditorDidNotInputFormulaActivated)
    // is not exported; same context checks.
    {
      id: SetCellEditVisibleOperation.id,
      binding: 0,
      mac: KeyCode.ENTER | MetaKeys.CTRL_COMMAND,
      preconditions: whenCellEditorNotFormulaActivated,
      staticParameters: {
        visible: false,
        eventType: DeviceInputEventType.Keyboard,
        keycode: KeyCode.ENTER | MetaKeys.CTRL_COMMAND,
      },
    },
    {
      id: BreakLineCommand.id,
      binding: 0,
      mac: KeyCode.ENTER | MetaKeys.ALT | MetaKeys.MAC_CTRL,
      preconditions: whenSheetEditorActivated,
    },
    {
      id: BreakLineCommand.id,
      binding: 0,
      mac: KeyCode.ENTER | MetaKeys.ALT | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorActivated,
    },
    {
      id: ReferenceAbsoluteOperation.id,
      binding: 0,
      mac: KeyCode.T | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorActivated,
    },
    // Home and End in the editor's text (Shift extends the selection)
    ...[false, true].flatMap((extend) =>
      [false, true].map((end): IShortcutItem => ({
        id: CELL_EDITOR_LINE_EDGE_ID,
        binding: (end ? KEY_END : KEY_HOME) | (extend ? MetaKeys.SHIFT : 0),
        preconditions: whenSheetEditorActivated,
        staticParameters: { end, extend },
      })),
    ),
    // while a cell is edited, the undo service steps the cell editor's history
    {
      id: UndoCommand.id,
      binding: KeyCode.Z | MetaKeys.CTRL_COMMAND,
      preconditions: whenCellEditing,
    },
    {
      id: RedoCommand.id,
      binding: KeyCode.Y | MetaKeys.CTRL_COMMAND,
      preconditions: whenCellEditing,
    },
    {
      id: RedoCommand.id,
      binding: KeyCode.Z | MetaKeys.CTRL_COMMAND | MetaKeys.SHIFT,
      preconditions: whenGridOrCellEditor,
    },
  ]
  for (const item of items) shortcutService.registerShortcut(item)
}

/** A cell is edited, in the cell or in the formula bar: Univer's undo keys are off then. */
function whenCellEditing(contextService: IContextService): boolean {
  return whenGridOrCellEditor(contextService) && contextService.getContextValue(EDITOR_ACTIVATED)
}

/** the grid, or a cell edited in either place */
function whenGridOrCellEditor(contextService: IContextService): boolean {
  return (
    contextService.getContextValue(FOCUSING_SHEET) &&
    contextService.getContextValue(FOCUSING_UNIVER_EDITOR)
  )
}

/**
 * Whether the Undo and Redo buttons are on. Undo is while a cell is edited: a word still composed
 * is no step yet, and a press on a button that is off takes the focus from the text.
 */
export function watchUndo(
  injector: Injector,
  show: (state: { canUndo: boolean; canRedo: boolean }) => void,
): { unsubscribe(): void } {
  const editing = injector.get(IContextService).subscribeContextValue$(EDITOR_ACTIVATED)
  return combineLatest([
    injector.get(IUndoRedoService).undoRedoStatus$,
    editing.pipe(startWith(false)),
  ]).subscribe(([{ undos, redos }, edited]) =>
    show({ canUndo: edited || undos > 0, canRedo: redos > 0 }),
  )
}

/**
 * Every Undo and Redo while a cell is edited, by key, button or the shell's menu, in the cell or in
 * the formula bar, passes here before it runs. A word the keyboard still composes is no step of the
 * history yet: a phone's Undo button took the step before it. So the word is ended first.
 */
function guardCellEditorUndo(injector: Injector): void {
  const commands = injector.get(ICommandService)
  const editors = [DOCS_NORMAL_EDITOR_UNIT_ID_KEY, DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY]
  const forgetSteps = (editor: string) => {
    injector
      .get(DocStateChangeManagerService)
      .setStateCache(editor, { history: [], collaboration: [] })
    injector.get(IUndoRedoService).clearUndoRedo(editor)
  }
  // To load a cell is no step: undone, it put the text of the cell before into this one. Steps typed
  // in that cell may still wait for the history, as Univer empties the history only.
  commands.onCommandExecuted(({ id, params }) => {
    if (id !== ReplaceSnapshotCommand.id) return
    if (editors.includes((params as { unitId: string }).unitId)) editors.forEach(forgetSteps)
  })
  commands.beforeCommandExecuted(({ id }) => {
    if (id !== UndoCommand.id && id !== RedoCommand.id) return
    const editor = injector
      .get(IUniverInstanceService)
      .getCurrentUnitOfType(UniverInstanceType.UNIVER_DOC)
      ?.getUnitId()
    if (!editor || !editors.includes(editor)) return
    const render = injector.get(IRenderManagerService).getRenderById(editor)
    // set from the word's start to its end; the browser ends it when its field loses the focus
    if (render?.with(DocIMEInputManagerService).getActiveRange()) {
      const field = render.with(DocSelectionRenderService)
      field.blur()
      field.focus()
    }
    // Both editors hold each step. Taken back in one, the other's would act on a text that is no
    // longer there.
    forgetSteps(editors.find((other) => other !== editor)!)
  })
}

function whenCellEditorNotFormulaActivated(contextService: IContextService): boolean {
  return (
    contextService.getContextValue(FOCUSING_SHEET) &&
    contextService.getContextValue(FOCUSING_UNIVER_EDITOR) &&
    contextService.getContextValue(EDITOR_ACTIVATED) &&
    !contextService.getContextValue(FOCUSING_EDITOR_INPUT_FORMULA) &&
    !contextService.getContextValue(FOCUSING_EDITOR_STANDALONE)
  )
}

/** exported for tests */
export const _shortcutInternals = {
  ACTIVATE_ADJACENT_SHEET_ID,
  SELECT_SHEET_HOME_ID,
  SELECT_SHEET_END_ID,
  SELECT_ROW_HOME_ID,
  SELECT_WHOLE_COLUMN_ID,
  SELECT_WHOLE_ROW_ID,
  KEY_PAGE_UP,
  KEY_PAGE_DOWN,
  KEY_END,
  KEY_HOME,
  KEY_NUMPAD_ADD,
  KEY_NUMPAD_SUBTRACT,
  INSERT_CELLS_ID,
  DELETE_CELLS_ID,
  unfrozenOrigin,
  whenCellEditing,
  whenGridOrCellEditor,
  guardCellEditorUndo,
  CELL_EDITOR_LINE_EDGE_ID,
  lineEdge,
}
