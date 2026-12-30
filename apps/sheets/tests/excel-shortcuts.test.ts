// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Excel-standard shortcuts Univer doesn't ship: worksheet-tab switching,
 * Ctrl+Home/End, Home, whole row/column selection.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  CommandType,
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  DocumentDataModel,
  EDITOR_ACTIVATED,
  FOCUSING_FX_BAR_EDITOR,
  FOCUSING_SHEET,
  FOCUSING_UNIVER_EDITOR,
  ICommandService,
  IContextService,
  IUndoRedoService,
  RedoCommand,
  Styles,
  UndoCommand,
  Univer,
  UniverInstanceType,
  Worksheet,
} from '@univerjs/core'
import type { IWorksheetData } from '@univerjs/core'
import { RichTextEditingMutation } from '@univerjs/docs'
import {
  DocIMEInputManagerService,
  DocSelectionRenderService,
  DocStateChangeManagerService,
  ReplaceSnapshotCommand,
} from '@univerjs/docs-ui'
import { IRenderManagerService } from '@univerjs/engine-render'
import { _shortcutInternals, watchUndo } from '../src/renderer/excel-shortcuts'

const {
  unfrozenOrigin,
  whenCellEditing,
  whenGridOrCellEditor,
  guardCellEditorUndo,
  lineEdge,
  KEY_PAGE_UP,
  KEY_PAGE_DOWN,
  KEY_END,
  KEY_HOME,
} = _shortcutInternals

/** a context service holding just these keys */
const context = (...on: string[]) =>
  ({ getContextValue: (key: string) => on.includes(key) }) as unknown as IContextService

function makeSheet(freeze?: IWorksheetData['freeze']): Worksheet {
  const snapshot: Partial<IWorksheetData> = {
    id: 's1',
    name: 'Test',
    rowCount: 100,
    columnCount: 26,
    cellData: {},
    mergeData: [],
    ...(freeze ? { freeze } : {}),
  }
  return new Worksheet('unit', snapshot as IWorksheetData, new Styles())
}

describe('browser keycodes missing from Univer KeyCode enum', () => {
  it('uses the standard values the shortcut dispatcher matches on', () => {
    expect([KEY_PAGE_UP, KEY_PAGE_DOWN, KEY_END, KEY_HOME]).toEqual([33, 34, 35, 36])
  })
})

describe('unfrozenOrigin (Ctrl+Home target)', () => {
  it('is A1 without frozen panes', () => {
    expect(unfrozenOrigin(makeSheet())).toEqual({ row: 0, column: 0 })
  })

  it('is the first cell below/right of the freeze', () => {
    expect(
      unfrozenOrigin(makeSheet({ xSplit: 1, ySplit: 2, startRow: 2, startColumn: 1 })),
    ).toEqual({ row: 2, column: 1 })
  })

  it('ignores a freeze on one axis only for the other axis', () => {
    expect(
      unfrozenOrigin(makeSheet({ xSplit: 0, ySplit: 3, startRow: 3, startColumn: -1 })),
    ).toEqual({ row: 3, column: 0 })
  })
})

describe('unfrozenOrigin skips hidden lines', () => {
  it('lands on the first visible column when column A is hidden', () => {
    const snapshot: Partial<IWorksheetData> = {
      id: 's1',
      name: 'Test',
      rowCount: 100,
      columnCount: 26,
      cellData: {},
      mergeData: [],
      columnData: { 0: { hd: 1 } },
    }
    const sheet = new Worksheet('unit', snapshot as IWorksheetData, new Styles())
    expect(unfrozenOrigin(sheet)).toEqual({ row: 0, column: 1 })
  })

  it('lands below hidden top rows', () => {
    const snapshot: Partial<IWorksheetData> = {
      id: 's1',
      name: 'Test',
      rowCount: 100,
      columnCount: 26,
      cellData: {},
      mergeData: [],
      rowData: { 0: { hd: 1 }, 1: { hd: 1 } },
    }
    const sheet = new Worksheet('unit', snapshot as IWorksheetData, new Styles())
    expect(unfrozenOrigin(sheet)).toEqual({ row: 2, column: 0 })
  })
})

describe('undo and redo keys while a cell is edited', () => {
  const sheet = [FOCUSING_SHEET, FOCUSING_UNIVER_EDITOR]
  it('take the cell editor and the formula bar, never the idle grid', () => {
    expect(whenCellEditing(context(...sheet, EDITOR_ACTIVATED))).toBe(true)
    // the idle grid keeps Univer's own undo and redo bindings
    expect(whenCellEditing(context(...sheet))).toBe(false)
    expect(whenCellEditing(context(...sheet, EDITOR_ACTIVATED, FOCUSING_FX_BAR_EDITOR))).toBe(true)
    // another editor (a dialog's field) keeps the browser's
    expect(whenCellEditing(context(FOCUSING_UNIVER_EDITOR, EDITOR_ACTIVATED))).toBe(false)
  })
  it('Shift redo works on the grid and while a cell is edited, not outside the workbook', () => {
    expect(whenGridOrCellEditor(context(...sheet))).toBe(true)
    expect(whenGridOrCellEditor(context(...sheet, EDITOR_ACTIVATED))).toBe(true)
    expect(whenGridOrCellEditor(context(...sheet, FOCUSING_FX_BAR_EDITOR))).toBe(true)
    expect(whenGridOrCellEditor(context(FOCUSING_UNIVER_EDITOR))).toBe(false)
  })
  it('Undo by any way ends the word being composed, and never takes back the loading of the cell', async () => {
    const univer = new Univer()
    const injector = univer.__getInjector()
    const unitId = DOCS_NORMAL_EDITOR_UNIT_ID_KEY
    const doc = univer.createUnit<object, DocumentDataModel>(UniverInstanceType.UNIVER_DOC, {
      id: unitId,
      body: { dataStream: 'the cell before\r\n' },
      documentStyle: {},
    })
    const commands = injector.get(ICommandService)
    const write = (text: string) => ({
      id: RichTextEditingMutation.id,
      params: { unitId, text },
    })
    commands.registerCommand({
      id: RichTextEditingMutation.id,
      type: CommandType.MUTATION,
      handler: (_: unknown, { text: next }: { text: string }) => {
        doc.getBody()!.dataStream = `${next}\r\n`
        return true
      },
    } as never)
    // Univer puts the loading of a cell into the history as well
    commands.registerCommand({
      id: ReplaceSnapshotCommand.id,
      type: CommandType.COMMAND,
      handler: (_: unknown, { text: next }: { text: string }) => {
        step(text(), next)
        return commands.syncExecuteCommand(RichTextEditingMutation.id, write(next).params)
      },
    } as never)
    const text = () => doc.getBody()!.dataStream.trimEnd()
    const step = (from: string, to: string) =>
      injector.get(IUndoRedoService).pushUndoRedo({
        unitID: unitId,
        undoMutations: [write(from)],
        redoMutations: [write(to)],
      })
    // a composed word is in the text; its step comes with its end, when the field loses the focus
    let composing: string | null = null
    const compose = (word: string) => {
      composing = text()
      commands.syncExecuteCommand(RichTextEditingMutation.id, write(word).params)
    }
    const field = {
      getActiveRange: () => (composing === null ? null : {}),
      blur() {
        step(composing!, text())
        composing = null
      },
      focus() {},
    }
    injector.add([
      IRenderManagerService,
      {
        useValue: {
          getRenderById: () => ({
            with: (part: unknown) =>
              [DocIMEInputManagerService, DocSelectionRenderService].includes(part as never) &&
              field,
          }),
        } as never,
      },
    ])
    const setStateCache = vi.fn()
    injector.add([DocStateChangeManagerService, { useValue: { setStateCache } as never }])
    guardCellEditorUndo(injector)
    const buttons: boolean[] = []
    watchUndo(injector, ({ canUndo }) => buttons.push(canUndo))
    const editing = injector.get(IContextService)
    editing.setContextValue(FOCUSING_SHEET, true)
    editing.setContextValue(EDITOR_ACTIVATED, true)

    // on with no step yet, as while the first word is composed
    expect(buttons.at(-1)).toBe(true)

    // the cell, holding 12, is loaded into the editor, which held the cell before it
    commands.syncExecuteCommand(ReplaceSnapshotCommand.id, write('12').params)
    const bar = DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY
    const none = { history: [], collaboration: [] }
    expect(setStateCache.mock.calls).toEqual([
      [unitId, none],
      [bar, none],
    ])
    expect(await commands.executeCommand(UndoCommand.id)).toBe(false)
    compose('123')
    // the formula bar shows the same text and has the same steps
    const history = injector.get(IUndoRedoService)
    const clear = vi.spyOn(history, 'clearUndoRedo')
    clear.mockClear()
    await commands.executeCommand(UndoCommand.id)
    expect(clear.mock.calls).toEqual([[bar]])
    expect(setStateCache).toHaveBeenLastCalledWith(bar, none)
    expect([text(), composing]).toEqual(['12', null])
    expect(await commands.executeCommand(UndoCommand.id)).toBe(false)
    expect(text()).toBe('12')
    await commands.executeCommand(RedoCommand.id)
    expect(text()).toBe('123')
    editing.setContextValue(EDITOR_ACTIVATED, false)
    editing.setContextValue(FOCUSING_SHEET, false)
    history.clearUndoRedo(unitId)
    expect(buttons.at(-1)).toBe(false)
    univer.dispose()
  })
})

describe('Home and End in the cell editor', () => {
  it('Sheets Home and End move to the edges of the line being edited', () => {
    // a cell's text ends with Univer's paragraph and section marks
    expect(lineEdge('xyz\r\n', 3, false)).toBe(0)
    expect(lineEdge('xyz\r\n', 1, true)).toBe(3)
    // Alt+Enter starts a new line (a paragraph)
    expect(lineEdge('ab\rcd\r\n', 5, false)).toBe(3)
    expect(lineEdge('ab\rcd\r\n', 1, true)).toBe(2)
    expect(lineEdge('ab\rcd\r\n', 3, true)).toBe(5)
    expect(lineEdge('\r\n', 0, true)).toBe(0)
  })
})
