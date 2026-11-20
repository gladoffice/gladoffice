// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// PageUp/PageDown and, in the app, Alt+PageUp/Alt+PageDown (Excel's one screen up, down,
// left, right): the chord resolves to its page command and the command moves the active
// cell by one viewport and scrolls the view with it, clamped at the sheet's edges. The
// viewport size and the scroll live in Univer's UI plugin, which a headless workbook does
// not load: the visible range is fixed and the scroll the command asks for is recorded.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FWorkbook, FWorksheet } from '@univerjs/sheets/facade'
import '@univerjs/sheets-ui/facade'
import {
  resolveGlobalShortcut,
  type GlobalShortcutGuards,
  type GlobalShortcutKeyEvent,
} from '../src/renderer/global-shortcuts'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
  vi.restoreAllMocks()
})

const APP: GlobalShortcutGuards = {
  isMac: false,
  modalOpen: false,
  cellEditing: false,
  gridTarget: true,
  formulaBarTarget: false,
  inApp: true,
}

function key(code: string, altKey = false): GlobalShortcutKeyEvent {
  return { code, altKey, metaKey: false, ctrlKey: false, shiftKey: false, defaultPrevented: false }
}

function boot() {
  const book = parityWorkbook()
  books.push(book)
  // no cell editor in a headless workbook: not typing in a cell
  vi.spyOn(FWorkbook.prototype, 'isCellEditing').mockReturnValue(false)
  // a viewport of rows 0-20 and columns 0-9: one page is 20 rows or 9 columns
  vi.spyOn(FWorksheet.prototype, 'getVisibleRange').mockReturnValue({
    startRow: 0,
    startColumn: 0,
    endRow: 20,
    endColumn: 9,
  } as never)
  const scrolls: Array<[number, number]> = []
  vi.spyOn(FWorksheet.prototype, 'scrollToCell').mockImplementation(function (
    this: FWorksheet,
    row: number,
    column: number,
  ) {
    scrolls.push([row, column])
    return this
  })
  /** what the chord does in the app: resolve it, then run its command */
  const press = (event: GlobalShortcutKeyEvent) => {
    const action = resolveGlobalShortcut(event, APP)
    if (action?.kind !== 'command') throw new Error(`no command for ${event.code}`)
    handleRibbonCommand(book.ribbon, action.command)
    return action.command
  }
  const active = () => book.workbook.getActiveRange()?.getA1Notation()
  return { book, scrolls, press, active }
}

describe('Sheets page navigation', () => {
  it('Alt+PageDown and Alt+PageUp in the app move the active cell one screen right and left and scroll with it', () => {
    const { book, scrolls, press, active } = boot()
    book.select('B3')
    expect(press(key('PageDown', true))).toBe('page-col:1')
    expect(active()).toBe('K3')
    expect(scrolls.at(-1)).toEqual([0, 9])
    expect(press(key('PageUp', true))).toBe('page-col:-1')
    expect(active()).toBe('B3')
    // at the left edge the column clamps to A, never below
    press(key('PageUp', true))
    expect(active()).toBe('A3')
    expect(scrolls.at(-1)![1]).toBe(0)
  })

  it('PageDown and PageUp move the active cell one screen down and up, clamped at row 1', () => {
    const { book, scrolls, press, active } = boot()
    book.select('C2')
    expect(press(key('PageDown'))).toBe('page-row:1')
    expect(active()).toBe('C22')
    expect(scrolls.at(-1)).toEqual([20, 0])
    press(key('PageUp'))
    expect(active()).toBe('C2')
    press(key('PageUp'))
    expect(active()).toBe('C1')
  })
})
