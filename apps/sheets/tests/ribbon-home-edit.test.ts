// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Home tab edits through the real dispatcher on a real workbook (parity-workbook.ts):
// Clear, Fill, Italic, Borders, Increase/Decrease Font Size and AutoSum. Each test checks
// the model (and, where it is a format, the saved file) and that Undo restores the state.
import {
  BorderStyleTypes,
  CommandType,
  ICommandService,
  InterceptorEffectEnum,
} from '@univerjs/core'
import { INTERCEPTOR_POINT, SheetInterceptorService } from '@univerjs/sheets'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
function boot(...args: Parameters<typeof parityWorkbook>) {
  const book = parityWorkbook(...args)
  books.push(book)
  return book
}
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})

type Book = ReturnType<typeof boot>
const values = (b: Book, a1: string) => b.sheet.getRange(a1).getValues()
const style = (b: Book, a1: string) => b.sheet.getRange(a1).getCellStyleData() ?? {}
/** Runs a command and waits for Univer's async command chain to finish. */
const run = async (b: Book, command: string) => {
  handleRibbonCommand(b.ribbon, command)
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}
const undo = async (b: Book) => {
  await b.univerAPI.undo()
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** A1:B2 hold values in bold red with a yellow fill; C1 lies outside the selection. */
const styled = () =>
  boot({
    0: {
      0: { v: 1, s: { bl: 1, cl: { rgb: '#FF0000' }, bg: { rgb: '#FFFF00' } } },
      1: { v: 'two', s: { bl: 1, cl: { rgb: '#FF0000' }, bg: { rgb: '#FFFF00' } } },
      2: { v: 'keep', s: { it: 1 } },
    },
    1: {
      0: { v: 3, s: { bl: 1, cl: { rgb: '#FF0000' }, bg: { rgb: '#FFFF00' } } },
      1: { v: 'four', s: { bl: 1, cl: { rgb: '#FF0000' }, bg: { rgb: '#FFFF00' } } },
    },
  })

describe('Home › Clear', () => {
  it('clear-contents empties the values but keeps the formats, and undo restores them', async () => {
    const b = styled()
    b.select('A1:B2')
    await run(b, 'clear-contents')
    expect(values(b, 'A1:B2')).toEqual([
      [null, null],
      [null, null],
    ])
    expect(style(b, 'B2')).toMatchObject({ bl: 1, cl: { rgb: '#FF0000' }, bg: { rgb: '#FFFF00' } })
    expect(b.sheet.getRange('C1').getValue()).toBe('keep')
    await undo(b)
    expect(values(b, 'A1:B2')).toEqual([
      [1, 'two'],
      [3, 'four'],
    ])
  })

  it('clear-formats drops the formats but keeps the values, and undo restores them', async () => {
    const b = styled()
    b.select('A1:B2')
    await run(b, 'clear-formats')
    expect(values(b, 'A1:B2')).toEqual([
      [1, 'two'],
      [3, 'four'],
    ])
    for (const a1 of ['A1', 'B2']) {
      expect(style(b, a1).bl ?? 0).toBe(0)
      expect(style(b, a1).bg?.rgb ?? null).toBeNull()
      expect(style(b, a1).cl?.rgb ?? null).toBeNull()
    }
    expect(style(b, 'C1').it).toBe(1)
    await undo(b)
    expect(style(b, 'A1')).toMatchObject({ bl: 1, cl: { rgb: '#FF0000' }, bg: { rgb: '#FFFF00' } })
  })

  it('clear-all drops values and formats, and undo restores both', async () => {
    const b = styled()
    b.select('A1:B2')
    await run(b, 'clear-all')
    expect(values(b, 'A1:B2')).toEqual([
      [null, null],
      [null, null],
    ])
    expect(style(b, 'A1').bl ?? 0).toBe(0)
    expect(style(b, 'A1').bg?.rgb ?? null).toBeNull()
    expect(b.sheet.getRange('C1').getValue()).toBe('keep')
    await undo(b)
    expect(values(b, 'A1:B2')).toEqual([
      [1, 'two'],
      [3, 'four'],
    ])
    expect(style(b, 'B1')).toMatchObject({ bl: 1, bg: { rgb: '#FFFF00' } })
  })

  it('clear-all on a saved workbook writes neither the values nor the fill', async () => {
    const b = styled()
    b.select('A1:B2')
    await run(b, 'clear-all')
    const saved = await b.save()
    expect(saved.cells.A1?.value ?? null).toBeNull()
    expect(saved.cells.B2?.value ?? null).toBeNull()
    expect(saved.cells.C1?.value).toBe('keep')
    expect(saved.stylesXml).not.toMatch(/FFFFFF00/)
  })
})

describe('Home › Fill', () => {
  it('fill-down copies the top row into the selection, shifting relative formulas, and undoes', async () => {
    const b = boot(
      {
        0: { 0: { v: 10 }, 1: { v: 'label', s: { bl: 1 } }, 2: { f: '=A1*2' } },
        1: { 0: { v: 20 } },
        2: { 0: { v: 30 } },
      },
      true,
    )
    await vi.waitFor(() => expect(b.sheet.getRange('C1').getValue()).toBe(20))
    b.select('B1:C3')
    await run(b, 'fill-down')
    expect(values(b, 'B2:B3')).toEqual([['label'], ['label']])
    expect(style(b, 'B3').bl).toBe(1)
    expect(b.sheet.getRange('C2').getFormula()).toBe('=A2*2')
    expect(b.sheet.getRange('C3').getFormula()).toBe('=A3*2')
    await vi.waitFor(() => expect(b.sheet.getRange('C3').getValue()).toBe(60))
    // the source column is not touched
    expect(values(b, 'A1:A3')).toEqual([[10], [20], [30]])
    await undo(b)
    expect(values(b, 'B2:C3')).toEqual([
      [null, null],
      [null, null],
    ])
  })

  it('fill-down on one cell copies the cell above it', async () => {
    const b = boot({ 0: { 0: { v: 'above' } } })
    b.select('A2')
    await run(b, 'fill-down')
    expect(b.sheet.getRange('A2').getValue()).toBe('above')
  })

  it('fill-right copies the left column into the selection, shifting relative formulas, and undoes', async () => {
    const b = boot(
      {
        0: { 0: { v: 'left' } },
        1: { 0: { f: '=A3+1' } },
        2: { 0: { v: 1 }, 1: { v: 2 }, 2: { v: 3 } },
      },
      true,
    )
    b.select('A1:C2')
    await run(b, 'fill-right')
    expect(values(b, 'B1:C1')).toEqual([['left', 'left']])
    expect(b.sheet.getRange('B2').getFormula()).toBe('=B3+1')
    expect(b.sheet.getRange('C2').getFormula()).toBe('=C3+1')
    await vi.waitFor(() => expect(b.sheet.getRange('C2').getValue()).toBe(4))
    await undo(b)
    expect(values(b, 'B1:C2')).toEqual([
      [null, null],
      [null, null],
    ])
  })
})

describe('Home › Italic', () => {
  it('italic toggles on, then off, on the selection, persists and undoes', async () => {
    const b = boot({ 0: { 0: { v: 'a' }, 1: { v: 'b' } } })
    b.select('A1:B1')
    await run(b, 'italic')
    expect(style(b, 'A1').it).toBe(1)
    expect(style(b, 'B1').it).toBe(1)
    const saved = await b.save()
    expect(saved.stylesXml).toMatch(/<i\/>|<i val="1"\/>/)
    await run(b, 'italic')
    expect(style(b, 'A1').it ?? 0).toBe(0)
    await undo(b)
    expect(style(b, 'A1').it).toBe(1)
    await undo(b)
    expect(style(b, 'A1').it ?? 0).toBe(0)
  })

  it('italic:on and italic:off set the style absolutely', async () => {
    const b = boot({ 0: { 0: { v: 'a', s: { it: 1 } } } })
    b.select('A1')
    await run(b, 'italic:on')
    expect(style(b, 'A1').it).toBe(1)
    await run(b, 'italic:off')
    expect(style(b, 'A1').it ?? 0).toBe(0)
  })
})

describe('Home › Borders from the ribbon (colour only, default line)', () => {
  type Edge = { s?: number; cl?: { rgb?: string } } | null | undefined
  const edges = (b: Book, a1: string) => {
    const bd = (style(b, a1).bd ?? {}) as Record<'t' | 'b' | 'l' | 'r', Edge>
    return {
      t: bd.t?.s ?? null,
      b: bd.b?.s ?? null,
      l: bd.l?.s ?? null,
      r: bd.r?.s ?? null,
    }
  }
  const THIN = BorderStyleTypes.THIN
  const MEDIUM = BorderStyleTypes.MEDIUM
  const grid = () => {
    const b = boot({ 0: { 0: { v: 1 }, 1: { v: 2 } }, 1: { 0: { v: 3 }, 1: { v: 4 } } })
    b.select('A1:B2')
    return b
  }

  it('border:top draws a thin top line on the top row only, and undoes', async () => {
    const b = grid()
    await run(b, 'border:top:#112233')
    expect(edges(b, 'A1').t).toBe(THIN)
    expect(edges(b, 'B1').t).toBe(THIN)
    expect(edges(b, 'A2').t).toBeNull()
    expect((style(b, 'A1').bd as { t?: Edge }).t?.cl?.rgb).toBe('#112233')
    await undo(b)
    expect(edges(b, 'A1').t).toBeNull()
  })

  it('border:left and border:right draw the outer side lines only', async () => {
    const b = grid()
    await run(b, 'border:left:#000000')
    await run(b, 'border:right:#000000')
    expect(edges(b, 'A1').l).toBe(THIN)
    expect(edges(b, 'A2').l).toBe(THIN)
    expect(edges(b, 'B1').r).toBe(THIN)
    expect(edges(b, 'B2').r).toBe(THIN)
    expect(edges(b, 'B1').l).toBeNull()
    expect(edges(b, 'A1').r).toBeNull()
  })

  it('border:thick-outer draws a medium outline and saves it as medium', async () => {
    const b = grid()
    await run(b, 'border:thick-outer:#000000')
    expect(edges(b, 'A1')).toMatchObject({ t: MEDIUM, l: MEDIUM })
    expect(edges(b, 'B2')).toMatchObject({ b: MEDIUM, r: MEDIUM })
    const saved = await b.save()
    expect(saved.stylesXml).toMatch(/<top style="medium"/)
    await undo(b)
    expect(edges(b, 'A1').t).toBeNull()
  })

  it('border:all without a line style draws thin lines on every edge', async () => {
    const b = grid()
    await run(b, 'border:all:#000000')
    expect(edges(b, 'A1')).toEqual({ t: THIN, b: THIN, l: THIN, r: THIN })
    expect(edges(b, 'B2')).toEqual({ t: THIN, b: THIN, l: THIN, r: THIN })
  })

  it('border:none removes every border in the selection, and undo brings them back', async () => {
    const b = grid()
    await run(b, 'border:all:#000000')
    await run(b, 'border:none:#000000')
    for (const a1 of ['A1', 'B1', 'A2', 'B2'])
      expect(edges(b, a1)).toEqual({ t: null, b: null, l: null, r: null })
    await undo(b)
    expect(edges(b, 'A1').t).toBe(THIN)
  })

  it('an invalid colour falls back to black', async () => {
    const b = grid()
    await run(b, 'border:bottom:red')
    expect((style(b, 'A2').bd as { b?: Edge }).b?.cl?.rgb).toBe('#000000')
  })
})

describe('Home › Increase / Decrease Font Size', () => {
  it('font-size-step:1 walks up the Excel ladder (11 → 12 → 14) and undoes', async () => {
    const b = boot({ 0: { 0: { v: 'a', s: { fs: 11 } } } })
    b.select('A1')
    await run(b, 'font-size-step:1')
    expect(b.sheet.getRange('A1').getFontSize()).toBe(12)
    await run(b, 'font-size-step:1')
    expect(b.sheet.getRange('A1').getFontSize()).toBe(14)
    expect((await b.save()).stylesXml).toContain('<sz val="14"/>')
    await undo(b)
    expect(b.sheet.getRange('A1').getFontSize()).toBe(12)
    const undone = await b.save()
    expect(undone.stylesXml).toContain('<sz val="12"/>')
    expect(undone.stylesXml).not.toContain('<sz val="14"/>')
    await undo(b)
    expect(b.sheet.getRange('A1').getFontSize()).toBe(11)
  })

  it('font-size-step:-1 walks down the Excel ladder (11 → 10, 9 → 8) and undoes', async () => {
    const b = boot({ 0: { 0: { v: 'a', s: { fs: 11 } }, 1: { v: 'b', s: { fs: 9 } } } })
    b.select('A1')
    await run(b, 'font-size-step:-1')
    expect(b.sheet.getRange('A1').getFontSize()).toBe(10)
    b.select('B1')
    await run(b, 'font-size-step:-1')
    expect(b.sheet.getRange('B1').getFontSize()).toBe(8)
    await undo(b)
    expect(b.sheet.getRange('B1').getFontSize()).toBe(9)
  })

  it('font-size-step from an off-ladder size goes to the next ladder size, and stops at 72', async () => {
    const b = boot({ 0: { 0: { v: 'a', s: { fs: 13 } }, 1: { v: 'b', s: { fs: 72 } } } })
    b.select('A1')
    await run(b, 'font-size-step:1')
    expect(b.sheet.getRange('A1').getFontSize()).toBe(14)
    b.select('B1')
    await run(b, 'font-size-step:1')
    expect(b.sheet.getRange('B1').getFontSize()).toBe(72)
  })
})

describe('Home › AutoSum', () => {
  it('a multi-row selection writes the function under each column', async () => {
    const b = boot(
      {
        0: { 0: { v: 1 }, 1: { v: 10 } },
        1: { 0: { v: 2 }, 1: { v: 20 } },
        2: { 0: { v: 3 }, 1: { v: 30 } },
      },
      true,
    )
    b.select('A1:B3')
    await run(b, 'autofn:SUM')
    expect(b.sheet.getRange('A4').getFormula()).toBe('=SUM(A1:A3)')
    expect(b.sheet.getRange('B4').getFormula()).toBe('=SUM(B1:B3)')
    await vi.waitFor(() => expect(values(b, 'A4:B4')).toEqual([[6, 60]]))
    expect(b.messages.at(-1)).toMatch(/SUM/)
  })

  it.each([
    ['AVERAGE', 2],
    ['COUNT', 3],
    ['MAX', 3],
    ['MIN', 1],
  ] as const)('the AutoSum menu entry autofn:%s writes and computes it', async (fn, result) => {
    const b = boot({ 0: { 0: { v: 1 } }, 1: { 0: { v: 2 } }, 2: { 0: { v: 3 } } }, true)
    b.select('A4')
    await run(b, `autofn:${fn}`)
    expect(b.sheet.getRange('A4').getFormula()).toBe(`=${fn}(A1:A3)`)
    await vi.waitFor(() => expect(b.sheet.getRange('A4').getValue()).toBe(result))
  })

  it('Alt+= sums decimals the grid shows with a decimal comma', async () => {
    const b = boot({ 0: { 0: { v: 1.5 } }, 1: { 0: { v: 2 } } }, true)
    // the grid shows numbers as text in the Region (numfmt-fix.ts): `1,5` in Germany
    b.univer
      .__getInjector()
      .get(SheetInterceptorService)
      .intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
        effect: InterceptorEffectEnum.Value,
        handler: (cell, _location, next) =>
          next(
            typeof cell?.v === 'number' ? { ...cell, v: String(cell.v).replace('.', ',') } : cell,
          ),
      })
    b.select('A3')
    await run(b, 'autofn:SUM')
    expect(b.sheet.getRange('A3').getFormula()).toBe('=SUM(A1:A2)')
  })

  it('a one-row selection asks for more cells and writes nothing', async () => {
    const b = boot({ 0: { 0: { v: 1 }, 1: { v: 2 } } })
    b.select('A1:B1')
    await run(b, 'autofn:SUM')
    expect(values(b, 'A2:B2')).toEqual([[null, null]])
    expect(b.messages).toHaveLength(1)
  })

  it('the multi-row AutoSum undoes', async () => {
    const b = boot({ 0: { 0: { v: 1 } }, 1: { 0: { v: 2 } } }, true)
    b.select('A1:A2')
    await run(b, 'autofn:SUM')
    expect(b.sheet.getRange('A3').getFormula()).toBe('=SUM(A1:A2)')
    await undo(b)
    expect(b.sheet.getRange('A3').getFormula()).toBe('')
    expect(b.sheet.getRange('A3').getValue()).toBeNull()
  })
})

describe('Data › Flash Fill', () => {
  it('flash-fill on one cell follows the column to its left down and fills only the empty rows', async () => {
    const b = boot({
      0: { 0: { v: 'Ada' }, 1: { v: 'Lovelace' }, 2: { v: 'Ada Lovelace' } },
      1: { 0: { v: 'Alan' }, 1: { v: 'Turing' } },
      2: { 0: { v: 'Grace' }, 1: { v: 'Hopper' } },
    })
    b.select('C1')
    await run(b, 'flash-fill')
    expect(values(b, 'C1:C4')).toEqual([
      ['Ada Lovelace'],
      ['Alan Turing'],
      ['Grace Hopper'],
      [null],
    ])
    // two rows filled; the example stays
    expect(b.messages.at(-1)).toMatch(/2/)
    await undo(b)
    expect(values(b, 'C1:C3')).toEqual([['Ada Lovelace'], [null], [null]])
  })

  it('flash-fill in the first column, on one row, or without an example writes nothing and says why', async () => {
    const b = boot({ 0: { 0: { v: 'x' } }, 1: { 0: { v: 'y' } } })
    b.select('A1:A2')
    await run(b, 'flash-fill')
    b.select('B2')
    await run(b, 'flash-fill')
    b.select('B1:B2')
    await run(b, 'flash-fill')
    expect(values(b, 'A1:B2')).toEqual([
      ['x', null],
      ['y', null],
    ])
    expect(b.messages).toHaveLength(3)
    expect(new Set(b.messages).size).toBe(3)
  })
})

describe('Home › Format › AutoFit Row Height', () => {
  it('autofit-row-height turns every selected row back to automatic height, and undoes', async () => {
    const b = boot({ 0: { 0: { v: 'a' } }, 1: { 0: { v: 'b' } }, 2: { 0: { v: 'c' } } })
    const rows = b.sheet.getSheet().getRowManager()
    const auto = () => [0, 1, 2].map((row) => rows.getRow(row)?.ia ?? null)
    // rows 1-3 were sized by hand (not automatic, 60 px)
    b.sheet.setRowHeightsForced(0, 3, 60)
    expect(auto()).toEqual([0, 0, 0])
    b.select('B2:C3')
    await run(b, 'autofit-row-height')
    // the selection stretches to whole rows 2-3; row 1 keeps its manual height
    expect(auto()).toEqual([0, 1, 1])
    await undo(b)
    expect(auto()).toEqual([0, 0, 0])
  })
})

describe('Home › Format › AutoFit Column Width', () => {
  it('autofit-col-width sends Univer’s column autofit over the whole selected columns', async () => {
    const b = boot({ 0: { 0: { v: 'a' } } })
    // the measuring command lives in Univer's UI plugin (run in the browser by
    // e2e/web/sheets-clipboard.nightly.spec.ts); record what the ribbon sends it
    const sent: unknown[] = []
    b.univer
      .__getInjector()
      .get(ICommandService)
      .registerCommand({
        id: 'sheet.command.set-col-auto-width',
        type: CommandType.COMMAND,
        handler: (_, params) => {
          sent.push(params)
          return true
        },
      })
    b.select('B2:C3')
    await run(b, 'autofit-col-width')
    expect(sent).toEqual([
      {
        ranges: [
          expect.objectContaining({ startRow: 0, endRow: 99, startColumn: 1, endColumn: 2 }),
        ],
      },
    ])
  })
})
