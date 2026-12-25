// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Cell writes: what closing the cell editor does to a cell a file
// filled, through Univer's own commit (helpers/enter-cell.ts); the browser test (sheets-csv-save.spec.ts) uses the real flag.
import { BooleanNumber, CellValueType, type ICellData, type IRange } from '@univerjs/core'
import { afterEach, describe, expect, it } from 'vitest'
import { enterCell as enter, text } from './helpers/enter-cell'
import { disposeGrids, openedCsv } from './helpers/live-grid'

afterEach(disposeGrids)

type Grid = Awaited<ReturnType<typeof openedCsv>>

const column = (startRow: number, endRow: number): IRange => ({
  startRow,
  endRow,
  startColumn: 0,
  endColumn: 0,
})
const cell = ({ sheet }: Grid, row = 0) => sheet.getSheet().getCellRaw(row, 0)

describe('closing the cell editor without a change never changes the cell', () => {
  it.each(['007', 'TRUE', '5%', '2024-01-05', '12345678901234567890', "'quoted", '=1+1', '1.50'])(
    'the field %s',
    async (field) => {
      const grid = await openedCsv(`${field},end\r\n`)
      expect(await enter(grid)).toMatchObject({ writes: 0 })
      expect(await grid.save()).toBe(`${field},end\r\n`)
    },
  )

  it('text with line breaks, plain or partly formatted', async () => {
    const grid = await openedCsv('"l1\r\nl2",end\r\n')
    expect(await enter(grid)).toEqual({ opened: 'l1\rl2\r\n', writes: 0 })
    // as an .xlsx holds it without wrap: the value beside a document of its joined lines
    const runs = [{ st: 0, ed: 2, ts: { bl: BooleanNumber.TRUE } }]
    const p = { id: 'd', documentStyle: {}, body: { dataStream: 'l1l2\r\n', textRuns: runs } }
    grid.sheet.getRange('A1').setValue({ v: 'l1\nl2', t: CellValueType.STRING, p })
    expect(await enter(grid)).toEqual({ opened: 'l1l2\r\n', writes: 0 })
    expect(cell(grid)?.v).toBe('l1\nl2')
  })

  it('Ctrl+Enter still fills the selection with the cell as it is', async () => {
    const grid = await openedCsv('007,end\r\nx,end\r\n5,end\r\n')
    grid.sheet.getRange('A1').setFontWeight('bold')
    grid.sheet.getRange('A3').setValue({ f: '=1+1' })
    await enter(grid, { fill: column(0, 2) })
    expect(await grid.save()).toBe('007,end\r\n007,end\r\n007,end\r\n')
    expect(cell(grid, 2)).toMatchObject({ v: '007', t: CellValueType.STRING })
    expect(cell(grid, 2)?.f).toBeUndefined()
    // nothing to fill
    expect(await enter(grid, { fill: column(0, 0) })).toMatchObject({ writes: 0 })
  })
})

describe('an edit in the cell editor', () => {
  it('typing 100 over the text 100 makes it a number', async () => {
    const grid = await openedCsv('x,end\r\n')
    grid.sheet.getRange('A1').setValue({ v: '100', t: CellValueType.STRING })
    await enter(grid, { type: text('100') })
    expect(cell(grid)).toMatchObject({ v: 100, t: CellValueType.NUMBER })
  })

  it('typing in text with line breaks keeps the other lines', async () => {
    const grid = await openedCsv('"l1\r\nl2",end\r\n')
    await enter(grid, { type: text('l1\nl2 more') })
    expect(await grid.save()).toBe('"l1\nl2 more",end\r\n')
    expect(cell(grid)?.p).toBeUndefined()
  })

  it('a word made bold stays bold', async () => {
    const grid = await openedCsv('"l1\r\nl2",end\r\n')
    await enter(grid, {
      type: (doc) => {
        doc.body!.textRuns = [{ st: 0, ed: 2, ts: { bl: BooleanNumber.TRUE } }]
      },
    })
    const { body } = (cell(grid) as ICellData).p!
    expect(body?.textRuns).toHaveLength(1)
    expect(body?.dataStream).toBe('l1\rl2\r\n')
  })

  it('a typed formula stays when a double click on a cell it refers to resets the flag', async () => {
    const grid = await openedCsv('007,end\r\n')
    await enter(grid, { type: text('=B1'), dirty: false })
    expect(cell(grid)?.f).toBe('=B1')
  })

  it('a picture pasted on a cell goes in, though no editor was open', async () => {
    const grid = await openedCsv('007,end\r\n')
    await enter(grid, {
      type: (doc) => {
        doc.drawingsOrder = ['picture']
      },
      dirty: false,
    })
    expect(cell(grid)?.p?.drawingsOrder).toEqual(['picture'])
  })
})
