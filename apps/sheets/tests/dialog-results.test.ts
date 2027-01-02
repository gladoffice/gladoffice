// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the Sheets dialogs and their keyboard shortcuts DO to a real workbook: each test
// runs the command string or action the dialog's OK runs (Dialogs.svelte, editors.md,
// Sheets chrome) and checks the model, the journal the save writes from or the saved
// file, and Undo.
import { SmartToggleSheetsFilterCommand, UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { UniverSheetsSortPlugin } from '@univerjs/sheets-sort'
import { CellValueType, ICommandService } from '@univerjs/core'
import { ILayoutService } from '@univerjs/ui'
import { IEditorBridgeService } from '@univerjs/sheets-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { customFiltersMatch } from '@gladoffice/sheets-core/filter-conditions'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import '../src/renderer/univer-sync/file-criteria'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { handleApplyAdvancedFilter } from '../src/renderer/advanced-filter-action'
import { goToReference, handleInsertSymbol } from '../src/renderer/data-tools-actions'
import { runCellsChoice } from '../src/renderer/insert-delete-cells'
import { calculateNow, setManualCalculation } from '../src/renderer/calc-options'
import { toSaveStructuralOps } from '../src/renderer/edit-journal-moves'
import { toSaveHyperlinkEdits } from '../src/renderer/edit-journal'
import { runChromeCommand } from '../src/chrome/commands'
import ConsolidateDialog from '../src/chrome/dialogs/ConsolidateDialog.svelte'
import { EMPTY_SNAPSHOT } from '../src/chrome/types'
import { click, mountChromePart } from './chrome-harness'
import { parityWorkbook } from './parity-workbook'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const books: { dispose(): void }[] = []
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})
function boot(...args: Parameters<typeof parityWorkbook>) {
  const book = parityWorkbook(...args)
  books.push(book)
  return book
}
function opened() {
  const f = ribbonOpsFixture()
  books.push(f)
  return f
}
type Book = ReturnType<typeof boot>
const run = async (b: Book, command: string) => {
  handleRibbonCommand(b.ribbon, command)
  await settle()
}
const undo = async (b: { univerAPI?: Book['univerAPI'] }, api = b.univerAPI!) => {
  await api.undo()
  await settle()
}
const values = (b: Book, a1: string) => b.sheet.getRange(a1).getValues()
/** Registers a Univer plugin late, as the App's lazy features do, and waits for its flush. */
const withPlugin = async (b: Book, plugin: Parameters<Book['univer']['registerPlugin']>[0]) => {
  b.univer.registerPlugin(plugin)
  await new Promise((resolve) => setTimeout(resolve, 20))
}

describe('Home › Strikethrough (Ctrl+5)', () => {
  it('strike toggles the strikethrough on the selection, saves it and undoes', async () => {
    const b = boot({ 0: { 0: { v: 'a' }, 1: { v: 'b' } } })
    b.select('A1:B1')
    await run(b, 'strike')
    expect(b.sheet.getRange('A1').getCellStyleData()?.st?.s).toBe(1)
    expect(b.sheet.getRange('B1').getCellStyleData()?.st?.s).toBe(1)
    const saved = await b.save()
    const sheet = new DOMParser().parseFromString(saved.sheetXml, 'application/xml')
    const styles = new DOMParser().parseFromString(saved.stylesXml, 'application/xml')
    const xf =
      styles.querySelector('cellXfs')!.children[
        Number(sheet.querySelector('c[r="A1"]')!.getAttribute('s'))
      ]!
    const font = styles.querySelector('fonts')!.children[Number(xf.getAttribute('fontId'))]!
    expect(font.querySelector('strike')).not.toBeNull()
    await undo(b)
    expect(b.sheet.getRange('A1').getCellStyleData()?.st?.s ?? 0).toBe(0)
    // a second press turns it off again
    await run(b, 'strike')
    await run(b, 'strike')
    expect(b.sheet.getRange('A1').getCellStyleData()?.st?.s ?? 0).toBe(0)
  })
})

describe('Ctrl+; and Ctrl+Shift+; (insert-now)', () => {
  it('insert-now:date writes today as a date serial with a date format', async () => {
    const b = boot({}, false, { numberFormats: true })
    b.select('B3')
    const before = new Date()
    await run(b, 'insert-now:date')
    const serial = Math.floor(
      (Date.UTC(before.getFullYear(), before.getMonth(), before.getDate()) -
        Date.UTC(1899, 11, 30)) /
        86400000,
    )
    expect(b.sheet.getSheet().getCellRaw(2, 1)?.v).toBe(serial)
    expect(b.sheet.getRange('B3').getNumberFormat()).toBe('yyyy/m/d')
  })

  // the value and its format are one undo step (one keystroke)
  it('one Undo removes the date Ctrl+; inserted', async () => {
    const b = boot({}, false, { numberFormats: true })
    b.select('B3')
    await run(b, 'insert-now:date')
    await undo(b)
    expect(b.sheet.getSheet().getCellRaw(2, 1)?.v ?? null).toBeNull()
    expect(b.sheet.getRange('B3').getNumberFormat()).not.toBe('yyyy/m/d')
  })

  it('one Undo removes the time Ctrl+Shift+; inserted', async () => {
    const b = boot({}, false, { numberFormats: true })
    b.select('C2')
    await run(b, 'insert-now:time')
    await undo(b)
    expect(b.sheet.getSheet().getCellRaw(1, 2)?.v ?? null).toBeNull()
    expect(b.sheet.getRange('C2').getNumberFormat()).not.toBe('h:mm')
  })

  it('insert-now:time writes the time of day as a fraction with a time format', async () => {
    const b = boot({}, false, { numberFormats: true })
    b.select('C2')
    const now = new Date()
    await run(b, 'insert-now:time')
    const value = b.sheet.getSheet().getCellRaw(1, 2)?.v as number
    expect(value).toBeGreaterThanOrEqual(0)
    expect(value).toBeLessThan(1)
    const minutes = now.getHours() * 60 + now.getMinutes()
    expect(Math.abs(value * 24 * 60 - minutes)).toBeLessThan(2)
    expect(b.sheet.getRange('C2').getNumberFormat()).toBe('h:mm')
  })
})

describe('Row Height and Column Width dialogs (axis-size)', () => {
  it('row-height:<pt> sizes the selected rows in pixels, journals points and undoes', async () => {
    const f = opened()
    f.select('A2:A3')
    await f.run('row-height:30')
    expect(f.sheet().getRowHeight(1)).toBe(40)
    expect(f.sheet().getRowHeight(2)).toBe(40)
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sheetId: 'data', kind: 'set-row-size', start: 1, size: 30 }),
      ]),
    )
    await f.runtime.univerAPI.undo()
    await settle()
    expect(f.sheet().getRowHeight(1)).not.toBe(40)
  })

  it('col-width:<chars> sizes the selected columns and journals the width', async () => {
    const f = opened()
    f.select('C1')
    const before = f.sheet().getColumnWidth(2)
    await f.run('col-width:20')
    const width = f.sheet().getColumnWidth(2)
    expect(width).toBeGreaterThan(before)
    expect(toSaveStructuralOps(f.state.editJournal)).toContainEqual(
      expect.objectContaining({ sheetId: 'data', kind: 'set-col-size', start: 2, end: 2 }),
    )
    await f.runtime.univerAPI.undo()
    await settle()
    expect(f.sheet().getColumnWidth(2)).toBe(before)
  })

  it('refuses a row height above 409.5 points and changes nothing', async () => {
    const f = opened()
    f.select('A2')
    const before = f.sheet().getRowHeight(1)
    await f.run('row-height:500')
    expect(f.sheet().getRowHeight(1)).toBe(before)
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([])
  })
})

describe('Insert Link dialog (Ctrl+K)', () => {
  it('link-open (Ctrl+K) opens the link dialog', () => {
    const dialogs: unknown[] = []
    const handled = runChromeCommand('link-open', {
      snapshot: EMPTY_SNAPSHOT,
      actions: {
        pivotEditSeed: () => null,
        refreshPivot: () => null,
        command: () => {},
        runAiPreset: () => {},
      },
      t: ((key: string) => key) as never,
      openDialog: (dialog) => void dialogs.push(dialog),
    })
    expect(handled).toBe(true)
    expect(dialogs).toEqual([{ kind: 'link' }])
  })

  it('link-set saves a hyperlink on the active cell and link-remove takes it off', async () => {
    const f = opened()
    f.select('B2')
    await f.run(`link-set:${encodeURIComponent('https://example.com/a')}`)
    expect(toSaveHyperlinkEdits(f.state.editJournal)).toEqual([
      { sheetId: 'data', row: 1, column: 1, target: 'https://example.com/a' },
    ])
    await f.run('link-remove')
    expect(toSaveHyperlinkEdits(f.state.editJournal)).toEqual([
      { sheetId: 'data', row: 1, column: 1, target: null },
    ])
  })

  it('link-set refuses a script URL and saves nothing', async () => {
    const f = opened()
    f.select('B2')
    await f.run(`link-set:${encodeURIComponent('javascript:alert(1)')}`)
    expect(toSaveHyperlinkEdits(f.state.editJournal)).toEqual([])
  })
})

describe('Custom Sort dialog', () => {
  // Univer's sort compares numbers only in cells typed as numbers, as typed or loaded cells are
  const NUMBER = CellValueType.NUMBER

  it('sort-custom sorts by two keys under a header row and undoes', async () => {
    const b = boot({
      0: { 0: { v: 'Region' }, 1: { v: 'Amount' } },
      1: { 0: { v: 'West' }, 1: { v: 10, t: NUMBER } },
      2: { 0: { v: 'East' }, 1: { v: 20, t: NUMBER } },
      3: { 0: { v: 'West' }, 1: { v: 30, t: NUMBER } },
      4: { 0: { v: 'East' }, 1: { v: 5, t: NUMBER } },
    })
    await withPlugin(b, UniverSheetsSortPlugin)
    b.select('A1:B5')
    // Region ascending, then Amount descending
    await run(b, 'sort-custom:1:0a,1d')
    expect(values(b, 'A1:B5')).toEqual([
      ['Region', 'Amount'],
      ['East', 20],
      ['East', 5],
      ['West', 30],
      ['West', 10],
    ])
    await undo(b)
    expect(values(b, 'A2:B5')).toEqual([
      ['West', 10],
      ['East', 20],
      ['West', 30],
      ['East', 5],
    ])
  })
})

describe('Data › Sort A to Z', () => {
  const list = () =>
    boot({
      0: { 0: { v: 'Region' }, 1: { v: 'Amount' } },
      1: { 0: { v: 'West' }, 1: { v: 10, t: CellValueType.NUMBER } },
      2: { 0: { v: 'East' }, 1: { v: 20, t: CellValueType.NUMBER } },
      3: { 0: { v: 'North' }, 1: { v: 5, t: CellValueType.NUMBER } },
      5: { 0: { v: 'Apart' } },
    })
  const north = ['North', 5]
  const [east, west] = [
    ['East', 20],
    ['West', 10],
  ]

  it.each([
    ['a selected list', 'A1:B4', [east, north, west]],
    ['one cell, by its column', 'B3', [north, west, east]],
  ])('keeps the header of %s in place', async (_name, selected, rows) => {
    const b = list()
    await withPlugin(b, UniverSheetsSortPlugin)
    b.select(selected)
    await run(b, 'sort:asc')
    expect(values(b, 'A1:B4')).toEqual([['Region', 'Amount'], ...rows])
    expect(values(b, 'A6')).toEqual([['Apart']])
    await undo(b)
    expect(values(b, 'A2:B4')).toEqual([west, east, north])
  })

  it('sorts every selected row where the first is no header', async () => {
    const b = list()
    await withPlugin(b, UniverSheetsSortPlugin)
    b.select('A2:B4')
    await run(b, 'sort:asc')
    expect(values(b, 'A1:B4')).toEqual([['Region', 'Amount'], east, north, west])
  })
})

describe('Remove Duplicates dialog', () => {
  it('remove-duplicates:<header> keeps the first of each row, as one undo step', async () => {
    const b = boot({
      0: { 0: { v: 'Name' } },
      1: { 0: { v: 'ann' } },
      2: { 0: { v: 'bob' } },
      3: { 0: { v: 'ann' } },
      4: { 0: { v: 'cy' } },
    })
    // a fully loaded file workbook (the command refuses partly streamed data)
    Object.assign(b.state, { formulaMode: true })
    b.ribbon.lazyWorkbookRef.current = b.state
    b.select('A1:A5')
    await run(b, 'remove-duplicates:1')
    expect(values(b, 'A1:A5')).toEqual([['Name'], ['ann'], ['bob'], ['cy'], [null]])
    await undo(b)
    expect(values(b, 'A1:A5')).toEqual([['Name'], ['ann'], ['bob'], ['ann'], ['cy']])
  })

  it('refuses a workbook that is still streaming and changes nothing', async () => {
    const b = boot({ 0: { 0: { v: 'x' } }, 1: { 0: { v: 'x' } } })
    // an opened file whose rows are still streaming in
    Object.assign(b.state, { formulaMode: true, flags: { preloadComplete: false } })
    b.ribbon.lazyWorkbookRef.current = b.state
    b.select('A1:A2')
    await run(b, 'remove-duplicates:0')
    expect(values(b, 'A1:A2')).toEqual([['x'], ['x']])
    expect(b.messages.length).toBeGreaterThan(0)
  })
})

describe('Symbol dialog', () => {
  it('Insert appends the symbol to the active cell and undoes', async () => {
    const b = boot({ 1: { 1: { v: 'Price' } } })
    b.select('B2')
    handleInsertSymbol(b.data, '€')
    expect(b.sheet.getRange('B2').getValue()).toBe('Price€')
    handleInsertSymbol(b.data, '©')
    expect(b.sheet.getRange('B2').getValue()).toBe('Price€©')
    await undo(b)
    expect(b.sheet.getRange('B2').getValue()).toBe('Price€')
  })
})

describe('Go To dialog (F5)', () => {
  /** The grid UI services the jump touches (focus hand-off, cell-editor state) are not
   *  part of this headless workbook; they stand in as idle. */
  const withLayout = (b: Book) => {
    const focus = vi.fn()
    const injector = b.univer.__getInjector()
    injector.add([ILayoutService, { useValue: { focus } } as never])
    // a new workbook, not an opened file: nothing to stream in around the target
    ;(b.data.lazyWorkbookRef as { current: unknown }).current = null
    injector.add([
      IEditorBridgeService,
      { useValue: { isVisible: () => ({ visible: false }) } } as never,
    ])
    return focus
  }

  it('goToReference selects the typed cell or range', () => {
    const b = boot()
    const focus = withLayout(b)
    b.select('A1')
    expect(goToReference(b.data, 'C7')).toBeNull()
    expect(b.workbook.getActiveRange()!.getA1Notation()).toBe('C7')
    expect(goToReference(b.data, 'b2:d4')).toBeNull()
    expect(b.workbook.getActiveRange()!.getA1Notation()).toBe('B2:D4')
    expect(focus).toHaveBeenCalled()
  })

  it('goToReference reports an unknown name and keeps the selection', () => {
    const b = boot()
    withLayout(b)
    b.select('A1')
    expect(goToReference(b.data, 'NoSuchName')).not.toBeNull()
    expect(b.workbook.getActiveRange()!.getA1Notation()).toBe('A1')
  })
})

describe('Insert / Delete Cells dialog', () => {
  const grid = () =>
    boot({
      0: { 0: { v: 1 }, 1: { v: 2 } },
      1: { 0: { v: 3 }, 1: { v: 4 } },
    })

  it('delete shift-vertical pulls the cells below up, and undoes', async () => {
    const b = grid()
    b.select('A1')
    runCellsChoice(b.runtime, 'delete', 'shift-vertical')
    await settle()
    expect(values(b, 'A1:B2')).toEqual([
      [3, 2],
      [null, 4],
    ])
    await undo(b)
    expect(values(b, 'A1:B2')).toEqual([
      [1, 2],
      [3, 4],
    ])
  })

  it('insert shift-horizontal pushes the cells right', async () => {
    const b = grid()
    b.select('A1')
    runCellsChoice(b.runtime, 'insert', 'shift-horizontal')
    await settle()
    expect(values(b, 'A1:C1')).toEqual([[null, 1, 2]])
    expect(values(b, 'A2:B2')).toEqual([[3, 4]])
  })

  it('insert entire-row inserts a whole row above the selection', async () => {
    const b = grid()
    b.select('B2')
    runCellsChoice(b.runtime, 'insert', 'entire-row')
    await settle()
    expect(values(b, 'A1:B3')).toEqual([
      [1, 2],
      [null, null],
      [3, 4],
    ])
  })
})

describe('Advanced Filter dialog', () => {
  async function startFilter(b: Book, range: string) {
    await withPlugin(b, UniverSheetsFilterPlugin)
    // The toggle comes with Univer's filter UI plugin.
    b.univer.__getInjector().get(ICommandService).registerCommand(SmartToggleSheetsFilterCommand)
    b.select(range)
    await run(b, 'filter-toggle')
    expect(b.sheet.getFilter()).not.toBeNull()
  }

  it('OK applies the custom criteria to the auto-filter and hides the other rows', async () => {
    const b = boot({
      0: { 0: { v: 'Item' }, 1: { v: 'Amount' } },
      1: { 0: { v: 'a' }, 1: { v: 10 } },
      2: { 0: { v: 'b' }, 1: { v: 50 } },
      3: { 0: { v: 'c' }, 1: { v: 30 } },
    })
    await startFilter(b, 'A1:B4')
    const error = await handleApplyAdvancedFilter(b.data, {
      colId: 1,
      and: true,
      filters: [
        { operator: 'greaterThan', val: '20' },
        { operator: 'lessThan', val: '60' },
      ],
    } as never)
    expect(error).toBeNull()
    await settle()
    const hidden = [1, 2, 3].filter((row) => b.sheet.getSheet().getRowFiltered(row))
    expect(hidden).toEqual([1])
  })

  it("reads a value as the Region's cells do", async () => {
    useRegionFormats('DE')
    const b = boot({ 0: { 0: { v: 'Preis' } }, 1: { 0: { v: 1.5 } }, 2: { 0: { v: 2.5 } } })
    await startFilter(b, 'A1:A3')
    const hidden = async (operator: string, val: string) => {
      const filters = [{ operator, val }]
      await handleApplyAdvancedFilter(b.data, { colId: 0, and: true, filters } as never)
      await settle()
      return [1, 2].filter((row) => b.sheet.getSheet().getRowFiltered(row))
    }
    expect(await hidden('greaterThan', '1,75')).toEqual([1])
    expect(await hidden('equal', '1,50')).toEqual([2])
    useRegionFormats(undefined)
  })

  it('finds a text of the column as it is written, also one that reads as a date, a time or a per cent', async () => {
    const texts = ['1-2', '10:30', '5%', 'Ada']
    const b = boot(
      Object.fromEntries(
        ['Code', ...texts].map((v, row) => [row, { 0: { v, t: CellValueType.STRING } }]),
      ),
    )
    await startFilter(b, 'A1:A5')
    const shown = async (operator: string, val: string) => {
      const filters = [{ operator, val }]
      await handleApplyAdvancedFilter(b.data, { colId: 0, and: true, filters } as never)
      await settle()
      return texts.filter((_, i) => !b.sheet.getSheet().getRowFiltered(i + 1))
    }
    for (const text of texts) {
      expect(await shown('equal', text)).toEqual([text])
      expect(await shown('notEqual', text)).toEqual(texts.filter((other) => other !== text))
    }
    // sizes compare numbers, whatever texts stand among them; 1-2 is a day of the current year
    b.sheet.getRange('A5').setValue(99999)
    await handleApplyAdvancedFilter(b.data, {
      colId: 0,
      and: true,
      filters: [{ operator: 'greaterThan', val: '1-2' }],
    })
    await settle()
    expect(b.sheet.getSheet().getRowFiltered(4)).toBe(false)
  })

  it('a code is a text, and a size may stand beside an equality, as in the saved file', async () => {
    const texts = ['001', '002', 'Apple', 'Zebra']
    const b = boot(
      Object.fromEntries(
        ['Code', ...texts].map((v, row) => [row, { 0: { v, t: CellValueType.STRING } }]),
      ),
    )
    await startFilter(b, 'A1:A5')
    const shown = async (...filters: { operator: string; val: string }[]) => {
      expect(
        handleApplyAdvancedFilter(b.data, { colId: 0, and: false, filters } as never),
      ).toBeNull()
      await settle()
      const { customFilters } = b.sheet.getFilter()!.getColumnFilterCriteria(0)!
      const grid = texts.filter((_, i) => !b.sheet.getSheet().getRowFiltered(i + 1))
      const saved = customFilters!.customFilters.map(({ operator = 'equal', val }) => ({
        operator: operator as 'equal',
        val: String(val),
      }))
      // the CLI's rule for the saved criterion
      expect(texts.filter((v) => customFiltersMatch({ and: false, filters: saved }, v))).toEqual(
        grid,
      )
      return grid
    }
    expect(await shown({ operator: 'notEqual', val: '001' })).toEqual(['002', 'Apple', 'Zebra'])
    expect(
      await shown({ operator: 'greaterThan', val: 'M' }, { operator: 'equal', val: 'Apple' }),
    ).toEqual(['Apple', 'Zebra'])
  })

  it('a filter that something else refuses is said, not reported as applied', async () => {
    const b = boot({ 0: { 0: { v: 'Name' } }, 1: { 0: { v: 'Ada' } } })
    await startFilter(b, 'A1:A2')
    const gate = b.univerAPI.addEvent(b.univerAPI.Event.BeforeCommandExecute, (event) => {
      if (event.id === 'sheet.command.set-filter-criteria') event.cancel = true
    })
    const apply = () =>
      handleApplyAdvancedFilter(b.data, {
        colId: 0,
        and: true,
        filters: [{ operator: 'equal', val: 'Alan' }],
      })
    expect(apply()).toBe('Failed to apply the advanced filter.')
    Object.assign(b.state.flags, { preloadComplete: false, preloadRunning: true })
    expect(apply()).toBe('Loading the entire workbook…')
    gate.dispose()
    expect(apply()).toBeNull()
  })

  it('reports a filter that is gone instead of applying', async () => {
    const b = boot({ 0: { 0: { v: 'Name' } }, 1: { 0: { v: 'Ada' } } })
    await startFilter(b, 'A1:A2')
    await run(b, 'filter-toggle')
    expect(
      await handleApplyAdvancedFilter(b.data, {
        colId: 0,
        and: true,
        filters: [{ operator: 'equal', val: 'Alan' }],
      }),
    ).toBe('The current sheet has no AutoFilter — turn it on again and retry.')
    expect(b.sheet.getFilter()).toBeNull()
    expect(b.sheet.getSheet().getRowFiltered(1)).toBeFalsy()
    expect(values(b, 'A2')).toEqual([['Ada']])
  })
})

it('Consolidate stays open with what was refused, and closes once it is done', async () => {
  let answer: (error: string | null) => void = () => {}
  const ui = mountChromePart(
    ConsolidateDialog,
    {},
    {
      actions: {
        activeCell: () => 'D1',
        consolidateDefault: () => 'Data!A1:B2',
        createConsolidate: () => new Promise((resolve) => (answer = resolve)),
      },
    },
  )
  const closed = vi.spyOn(ui.chrome, 'closeDialog')
  const ok = ui.target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!
  click(ok)
  expect(ok.disabled).toBe(true)
  answer('Too long')
  await vi.waitFor(() => expect(ok.disabled).toBe(false))
  expect(ui.target.querySelector('[role=alert]')!.textContent).toBe('Too long')
  expect(closed).not.toHaveBeenCalled()
  click(ok)
  answer(null)
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce())
  ui.destroy()
})

describe('Flash Fill (Ctrl+E)', () => {
  it('flash-fill fills the column from one example and undoes', async () => {
    const b = boot({
      0: { 0: { v: 'Ada' }, 1: { v: 'Lovelace' }, 2: { v: 'Ada Lovelace' } },
      1: { 0: { v: 'Alan' }, 1: { v: 'Turing' } },
      2: { 0: { v: 'Grace' }, 1: { v: 'Hopper' } },
    })
    b.select('C1:C3')
    await run(b, 'flash-fill')
    expect(values(b, 'C1:C3')).toEqual([['Ada Lovelace'], ['Alan Turing'], ['Grace Hopper']])
    await undo(b)
    expect(values(b, 'C2:C3')).toEqual([[null], [null]])
  })
})

describe('Calculate Now (F9)', () => {
  it('calculateNow recalculates formulas left stale by manual calculation', async () => {
    const b = boot({ 0: { 0: { v: 2 }, 1: { f: '=A1*10' } } }, true)
    await settle()
    await expect.poll(() => b.sheet.getRange('B1').getValue()).toBe(20)
    setManualCalculation(b.runtime, true)
    b.sheet.getRange('A1').setValue(5)
    await settle()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(b.sheet.getRange('B1').getValue()).toBe(20)
    calculateNow(b.runtime)
    await expect.poll(() => b.sheet.getRange('B1').getValue()).toBe(50)
    setManualCalculation(b.runtime, false)
  })
})
