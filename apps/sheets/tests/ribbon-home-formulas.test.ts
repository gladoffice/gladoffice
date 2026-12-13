// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Formulas › Error Checking (the in-memory path: a workbook whose cells are all in the
// grid) and Formulas › Calculation (Calculate Now, Calculation Options › Automatic)
// through the real dispatchers on a real workbook with the formula engine.
import { CommandType, ICommandService } from '@univerjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { ribbonDispatch, type RibbonDispatchDeps } from '../src/renderer/app/ribbon-dispatch'
import { isManualCalculation, setManualCalculation } from '../src/renderer/calc-options'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})

function boot(...args: Parameters<typeof parityWorkbook>) {
  const book = parityWorkbook(...args)
  books.push(book)
  // The grid scroll lives in Univer's UI plugin, which a headless workbook does not
  // load: record the scroll the command asks for instead.
  const scrolls: unknown[] = []
  book.univer
    .__getInjector()
    .get(ICommandService)
    .registerCommand({
      id: 'sheet.command.scroll-to-cell',
      type: CommandType.OPERATION,
      handler: (_, params) => {
        scrolls.push(params)
        return true
      },
    })
  let echoes = 0
  book.ribbon.refreshSelectionFormatRef = { current: () => void echoes++ }
  return { book, scrolls, echoes: () => echoes }
}

type Book = ReturnType<typeof parityWorkbook>
const active = (book: Book) => book.workbook.getActiveRange()?.getA1Notation()

/** The check loads on first use: every run ends with a message. */
async function checkErrors(book: Book) {
  const before = book.messages.length
  handleRibbonCommand(book.ribbon, 'error-checking')
  await vi.waitFor(() => expect(book.messages.length).toBeGreaterThan(before))
}

describe('Formulas › Error Checking on a workbook held in memory', () => {
  /** Errors at C1 (a literal), B2 (a formula) and A4 (a literal); values elsewhere. */
  const errors = () =>
    boot(
      {
        0: { 0: { v: 1 }, 2: { v: '#N/A' } },
        1: { 0: { v: 0 }, 1: { f: '=1/A2' } },
        3: { 0: { v: '#REF!' }, 1: { v: 'fine' } },
      },
      true,
    )

  it('error-checking selects the first error after the active cell and reports the count', async () => {
    const { book, scrolls, echoes } = errors()
    await vi.waitFor(() => expect(book.sheet.getRange('B2').getValue()).toBe('#DIV/0!'))
    book.select('A1')
    await checkErrors(book)
    expect(active(book)).toBe('C1')
    expect(book.messages.at(-1)).toMatch(/3/)
    expect(book.messages.at(-1)).toContain('C1')
    expect(book.messages.at(-1)).toContain('#N/A')
    expect(echoes()).toBe(1)
    await vi.waitFor(() =>
      expect(scrolls).toEqual([
        { range: { startRow: 0, endRow: 0, startColumn: 2, endColumn: 2 } },
      ]),
    )
  })

  it('repeated error-checking steps through the errors in reading order and wraps around', async () => {
    const { book } = errors()
    await vi.waitFor(() => expect(book.sheet.getRange('B2').getValue()).toBe('#DIV/0!'))
    book.select('A1')
    const visited: (string | undefined)[] = []
    for (let i = 0; i < 4; i++) {
      await checkErrors(book)
      visited.push(active(book))
    }
    expect(visited).toEqual(['C1', 'B2', 'A4', 'C1'])
    expect(book.messages.at(-2)).toContain('#REF!')
  })

  it('error-checking from a cell after the last error wraps to the first one', async () => {
    const { book } = errors()
    await vi.waitFor(() => expect(book.sheet.getRange('B2').getValue()).toBe('#DIV/0!'))
    book.select('J20')
    await checkErrors(book)
    expect(active(book)).toBe('C1')
  })

  it('error-checking on a sheet without errors says so and keeps the selection', async () => {
    const { book, scrolls } = boot({ 0: { 0: { v: 1 }, 1: { v: '#hashtag' } } })
    book.select('B2')
    await checkErrors(book)
    expect(active(book)).toBe('B2')
    expect(book.messages).toHaveLength(1)
    expect(book.messages[0]).toMatch(/no/i)
    expect(scrolls).toEqual([])
  })
})

describe('Formulas › Calculation', () => {
  const dispatch = (book: Book) =>
    ribbonDispatch({
      univerRef: book.data.univerRef,
      lazyWorkbookRef: { current: null },
      setMessage: (message: unknown) => void book.messages.push(String(message)),
    } as unknown as RibbonDispatchDeps)

  /** A1 = 2, B1 = A1*3 computed, then manual mode and A1 changed to 5: B1 is stale. */
  const stale = async () => {
    const { book } = boot({ 0: { 0: { v: 2 }, 1: { f: '=A1*3' } } }, true)
    await vi.waitFor(() => expect(book.sheet.getRange('B1').getValue()).toBe(6))
    setManualCalculation(book.runtime, true)
    book.sheet.getRange('A1').setValue(5)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(book.sheet.getRange('B1').getValue()).toBe(6)
    return book
  }

  it('calculate-now recomputes a stale formula in manual mode and stays manual', async () => {
    const book = await stale()
    dispatch(book).handleRibbonCommand('calculate-now')
    await vi.waitFor(() => expect(book.sheet.getRange('B1').getValue()).toBe(15))
    expect(isManualCalculation(book.runtime)).toBe(true)
    expect(book.messages).toHaveLength(1)
  })

  it('calculate-sheet recomputes the active sheet in manual mode and stays manual', async () => {
    const book = await stale()
    dispatch(book).handleRibbonCommand('calculate-sheet')
    await vi.waitFor(() => expect(book.sheet.getRange('B1').getValue()).toBe(15))
    expect(isManualCalculation(book.runtime)).toBe(true)
    expect(book.messages).toHaveLength(1)
    // still manual: the next edit leaves B1 stale again
    book.sheet.getRange('A1').setValue(7)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(book.sheet.getRange('B1').getValue()).toBe(15)
  })

  it('calc-mode:auto switches back to automatic and recalculates what manual mode left stale', async () => {
    const book = await stale()
    dispatch(book).handleRibbonCommand('calc-mode:auto')
    expect(isManualCalculation(book.runtime)).toBe(false)
    await vi.waitFor(() => expect(book.sheet.getRange('B1').getValue()).toBe(15))
    // and later edits recalculate on their own again
    book.sheet.getRange('A1').setValue(7)
    await vi.waitFor(() => expect(book.sheet.getRange('B1').getValue()).toBe(21))
  })

  it('calc-mode:manual stops edits from recalculating', async () => {
    const { book } = boot({ 0: { 0: { v: 2 }, 1: { f: '=A1*3' } } }, true)
    await vi.waitFor(() => expect(book.sheet.getRange('B1').getValue()).toBe(6))
    dispatch(book).handleRibbonCommand('calc-mode:manual')
    expect(isManualCalculation(book.runtime)).toBe(true)
    book.sheet.getRange('A1').setValue(4)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(book.sheet.getRange('B1').getValue()).toBe(6)
  })
})
