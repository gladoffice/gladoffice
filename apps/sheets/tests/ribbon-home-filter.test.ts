// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Data › Sort & Filter through the real dispatcher on a real workbook with Univer's
// filter plugin: Filter (toggle), Clear, Reapply and Advanced. Each test checks the
// sheet's filter model and which rows it hides.
import {
  ICommandService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { SmartToggleSheetsFilterCommand, UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets/facade'
import '@univerjs/sheets-filter/facade'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DataToolsContext } from '../src/renderer/data-tools-actions'
import { handleRibbonCommand, type RibbonCommandContext } from '../src/renderer/ribbon-actions'
import type { UniverRuntime } from '../src/renderer/univer-state'

const books: { dispose(): void }[] = []
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})

/** A workbook with Univer's filter plugin (parity-workbook.ts has none) and a ribbon context. */
function filterWorkbook(cells: Record<number, Record<number, { v: string | number }>>) {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFilterPlugin)
  const univerAPI = FUniver.newAPI(univer)
  const workbook = univerAPI.createWorkbook({
    id: 'filter-workbook',
    name: 'Filter',
    sheetOrder: ['sheet-1'],
    sheets: {
      'sheet-1': { id: 'sheet-1', name: 'Data', rowCount: 50, columnCount: 10, cellData: cells },
    },
  })
  univer.__getInjector().get(IUniverInstanceService).focusUnit(workbook.getId())
  // Univer's filter UI plugin registers the toggle command (it needs the full UI); the
  // command itself lives in the headless filter plugin, so register it as the UI does.
  univer.__getInjector().get(ICommandService).registerCommand(SmartToggleSheetsFilterCommand)
  const sheet = workbook.getActiveSheet()
  const runtime = { univer, univerAPI } as UniverRuntime
  const messages: string[] = []
  const data: DataToolsContext = {
    univerRef: { current: runtime },
    lazyWorkbookRef: { current: null },
    setMessage: (message) => messages.push(message),
    setPendingEdits: () => {},
    openAdvancedFilter: () => {
      throw new Error('Unexpected dialog')
    },
    openDialog: () => {
      throw new Error('Unexpected dialog')
    },
  }
  const ribbon = {
    univerRef: { current: runtime },
    lazyWorkbookRef: { current: null },
    setMessage: (message: string) => messages.push(message),
    dataToolsContext: () => data,
  } as unknown as RibbonCommandContext
  const book = {
    univer,
    univerAPI,
    workbook,
    sheet,
    data,
    ribbon,
    messages,
    select: (a1: string) => sheet.setActiveRange(sheet.getRange(a1)),
    dispose: () => univer.dispose(),
  }
  books.push(book)
  return book
}

/** A1:B5: a header row, then regions and amounts; D1 lies outside the region. */
function boot() {
  const book = filterWorkbook({
    0: { 0: { v: 'Region' }, 1: { v: 'Amount' }, 3: { v: 'apart' } },
    1: { 0: { v: 'West' }, 1: { v: 10 } },
    2: { 0: { v: 'East' }, 1: { v: 20 } },
    3: { 0: { v: 'West' }, 1: { v: 30 } },
    4: { 0: { v: 'North' }, 1: { v: 40 } },
  })
  const advanced: unknown[] = []
  book.data.openAdvancedFilter = (columns) => void advanced.push(columns)
  return { book, advanced }
}

type Book = ReturnType<typeof boot>['book']
const run = async (book: Book, command: string) => {
  handleRibbonCommand(book.ribbon, command)
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}
/** The 1-based rows the filter hides. */
const hiddenRows = (book: Book) =>
  [1, 2, 3, 4, 5].filter((row) => book.sheet.getSheet().getRowFiltered(row - 1))
const filterRange = (book: Book) => {
  const filter = book.sheet.getFilter()
  return filter ? filter.getRange().getA1Notation() : null
}
/** Shows only West in column A, as the column's filter menu does. */
const onlyWest = (book: Book) =>
  book.sheet.getFilter()!.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['West'] } })

describe('Data › Filter', () => {
  it('filter-toggle creates an auto-filter over the region around the selection, then removes it', async () => {
    const { book } = boot()
    book.select('A2')
    await run(book, 'filter-toggle')
    expect(filterRange(book)).toBe('A1:B5')
    await run(book, 'filter-toggle')
    expect(book.sheet.getFilter()).toBeNull()
  })

  it('filter-toggle off shows the rows the filter hid, and undo brings the filter back', async () => {
    const { book } = boot()
    book.select('A1:B5')
    await run(book, 'filter-toggle')
    onlyWest(book)
    expect(hiddenRows(book)).toEqual([3, 5])
    await run(book, 'filter-toggle')
    expect(book.sheet.getFilter()).toBeNull()
    expect(hiddenRows(book)).toEqual([])
    await book.univerAPI.undo()
    expect(filterRange(book)).toBe('A1:B5')
  })

  it('filter-clear shows every row again and keeps the filter', async () => {
    const { book } = boot()
    book.select('A1:B5')
    await run(book, 'filter-toggle')
    onlyWest(book)
    expect(hiddenRows(book)).toEqual([3, 5])
    await run(book, 'filter-clear')
    expect(hiddenRows(book)).toEqual([])
    expect(filterRange(book)).toBe('A1:B5')
    expect(book.sheet.getFilter()!.getColumnFilterCriteria(0) ?? null).toBeNull()
  })

  it('Undo after filter-clear brings the criteria and the hidden rows back, Redo clears them again', async () => {
    const { book } = boot()
    book.select('A1:B5')
    await run(book, 'filter-toggle')
    onlyWest(book)
    await run(book, 'filter-clear')
    expect(hiddenRows(book)).toEqual([])
    await book.univerAPI.undo()
    await vi.waitFor(() => expect(hiddenRows(book)).toEqual([3, 5]))
    expect(book.sheet.getFilter()!.getColumnFilterCriteria(0)).toBeTruthy()
    await book.univerAPI.redo()
    await vi.waitFor(() => expect(hiddenRows(book)).toEqual([]))
    expect(filterRange(book)).toBe('A1:B5')
  })

  it('filter-reapply hides a row whose value no longer matches', async () => {
    const { book } = boot()
    book.select('A1:B5')
    await run(book, 'filter-toggle')
    onlyWest(book)
    expect(hiddenRows(book)).toEqual([3, 5])
    // a visible West row becomes East: it stays visible until the filter is reapplied
    book.sheet.getRange('A4').setValue('East')
    expect(hiddenRows(book)).toEqual([3, 5])
    await run(book, 'filter-reapply')
    expect(hiddenRows(book)).toEqual([3, 4, 5])
  })

  it('filter-advanced on a sheet without a filter first creates one, then opens the dialog on its columns', async () => {
    const { book, advanced } = boot()
    book.select('B3')
    await run(book, 'filter-advanced')
    await vi.waitFor(() => expect(advanced).toHaveLength(1))
    expect(filterRange(book)).toBe('A1:B5')
    expect(advanced[0]).toEqual([
      { colId: 0, label: 'Region' },
      { colId: 1, label: 'Amount' },
    ])
  })

  it('filter-advanced on a sheet with a filter opens the dialog on that filter', async () => {
    const { book, advanced } = boot()
    book.sheet.getRange('A1:A5').createFilter()
    book.select('D1')
    await run(book, 'filter-advanced')
    expect(filterRange(book)).toBe('A1:A5')
    expect(advanced).toEqual([[{ colId: 0, label: 'Region' }]])
  })
})
