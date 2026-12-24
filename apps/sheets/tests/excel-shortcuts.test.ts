// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Excel-standard shortcuts Univer doesn't ship: worksheet-tab switching,
 * Ctrl+Home/End, Home, whole row/column selection.
 */
import { describe, expect, it } from 'vitest'
import {
  CommandType,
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
  ReplaceSnapshotCommand,
} from '@univerjs/docs-ui'
import { IRenderManagerService } from '@univerjs/engine-render'
import { _shortcutInternals } from '../src/renderer/excel-shortcuts'

const {
  unfrozenOrigin,
  whenCellEditing,
  whenGridOrCellEditor,
  canUndoTyping,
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
  it('take the cell editor, never the idle grid or the formula bar', () => {
    expect(whenCellEditing(context(...sheet, EDITOR_ACTIVATED))).toBe(true)
    // the idle grid keeps Univer's own undo and redo bindings
    expect(whenCellEditing(context(...sheet))).toBe(false)
    expect(whenCellEditing(context(...sheet, EDITOR_ACTIVATED, FOCUSING_FX_BAR_EDITOR))).toBe(false)
    // another editor (a dialog's field) keeps the browser's
    expect(whenCellEditing(context(FOCUSING_UNIVER_EDITOR, EDITOR_ACTIVATED))).toBe(false)
  })
  it('Shift redo works on the grid and in the cell editor, not outside the workbook', () => {
    expect(whenGridOrCellEditor(context(...sheet))).toBe(true)
    expect(whenGridOrCellEditor(context(...sheet, EDITOR_ACTIVATED))).toBe(true)
    expect(whenGridOrCellEditor(context(...sheet, FOCUSING_FX_BAR_EDITOR))).toBe(false)
    expect(whenGridOrCellEditor(context(FOCUSING_UNIVER_EDITOR))).toBe(false)
  })
  it('undo stops at the text the cell was loaded with', () => {
    expect(canUndoTyping('typo\r\n', '\r\n')).toBe(true)
    expect(canUndoTyping('\r\n', '\r\n')).toBe(false)
    expect(canUndoTyping('old\r\n', undefined)).toBe(true)
    expect(canUndoTyping(undefined, '\r\n')).toBe(false)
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
    const write = (text: string, trigger?: string) => ({
      id: RichTextEditingMutation.id,
      params: { unitId, text, trigger },
    })
    commands.registerCommand({
      id: RichTextEditingMutation.id,
      type: CommandType.MUTATION,
      handler: (_: unknown, { text }: { text: string }) => {
        doc.getBody()!.dataStream = `${text}\r\n`
        return true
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
    guardCellEditorUndo(injector)
    const editing = injector.get(IContextService)
    editing.setContextValue(FOCUSING_SHEET, true)
    editing.setContextValue(EDITOR_ACTIVATED, true)

    // the cell, holding 12, is loaded into the editor, which held the cell before it
    const load = write('12', ReplaceSnapshotCommand.id)
    commands.syncExecuteCommand(load.id, load.params)
    step('the cell before', '12')
    compose('123')
    await commands.executeCommand(UndoCommand.id)
    expect([text(), composing]).toEqual(['12', null])
    expect(await commands.executeCommand(UndoCommand.id)).toBe(false)
    expect(text()).toBe('12')
    await commands.executeCommand(RedoCommand.id)
    expect(text()).toBe('123')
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
