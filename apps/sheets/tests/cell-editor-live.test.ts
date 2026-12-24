// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Cell writes: what closing the cell editor does to a cell a file
// filled, through Univer's own commit. Whether the editor counts as edited is given here; the
// browser test (sheets-csv-save.spec.ts) uses the real flag.
import {
  BooleanNumber,
  CellValueType,
  ICommandService,
  IUniverInstanceService,
  IUndoRedoService,
  LocaleService,
  type ICellData,
  type IDocumentData,
  type IRange,
  type Workbook,
} from '@univerjs/core'
import { IFunctionService, LexerTreeBuilder } from '@univerjs/engine-formula'
import { BEFORE_CELL_EDIT, SetRangeValuesMutation, SheetInterceptorService } from '@univerjs/sheets'
import { EditingRenderController, IEditorBridgeService } from '@univerjs/sheets-ui'
import { afterEach, describe, expect, it } from 'vitest'
import { disposeGrids, openedCsv } from './helpers/live-grid'

afterEach(disposeGrids)

type Grid = Awaited<ReturnType<typeof openedCsv>>

/** A cell opened in the editor, changed by `type` and entered; `fill` as Ctrl+Enter does. */
async function enter(
  { runtime, sheet }: Grid,
  {
    row = 0,
    type,
    dirty = !!type,
    fill,
  }: { row?: number; type?: (doc: IDocumentData) => void; dirty?: boolean; fill?: IRange } = {},
) {
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const interceptors = injector.get(SheetInterceptorService)
  const commands = injector.get(ICommandService)
  const at = { unitId: 'book', subUnitId: sheet.getSheetId(), row, col: 0 }
  if (!injector.has(IEditorBridgeService))
    injector.add([IEditorBridgeService, { useValue: {} as IEditorBridgeService }])
  const bridge = Object.assign(injector.get(IEditorBridgeService), {
    getEditCellState: () => ({ unitId: at.unitId, sheetId: at.subUnitId, row, column: 0 }),
    getEditorDirty: () => dirty,
  })

  const worksheet = sheet.getSheet()
  const cell = interceptors.writeCellInterceptor.fetchThroughInterceptors(BEFORE_CELL_EDIT)(
    worksheet.getCell(row, 0),
    {
      ...at,
      workbook: instances.getUnit<Workbook>('book')!,
      worksheet,
      origin: worksheet.getCellRaw(row, 0),
    },
  )!
  const model = worksheet.getCellDocumentModelWithFormula(cell, row, 0)!.documentModel!
  const doc = structuredClone(model.getSnapshot())
  const opened = doc.body!.dataStream
  type?.(doc)

  let writes = 0
  const listener = commands.onCommandExecuted(({ id }) => {
    if (id === SetRangeValuesMutation.id) writes += 1
  })
  const selections = { getCurrentLastSelection: () => ({ range: fill }) }
  const inherited = Object.create(EditingRenderController.prototype, {
    _workbookSelections: { value: selections },
  })
  const controller = Object.assign(inherited, {
    _editorBridgeService: bridge,
    _univerInstanceService: instances,
    _sheetInterceptorService: interceptors,
    _commandService: commands,
    _undoRedoService: injector.get(IUndoRedoService),
    _lexerTreeBuilder: injector.get(LexerTreeBuilder),
    _localService: injector.get(LocaleService),
    _functionService: injector.get(IFunctionService),
  }) as { _submitEdit(doc: IDocumentData, wholeSelection: boolean): Promise<boolean> }
  await controller._submitEdit(doc, !!fill)
  listener.dispose()
  return { opened, writes }
}

const text = (value: string) => (doc: IDocumentData) => {
  doc.body = { dataStream: `${value.replace(/\n/g, '\r')}\r\n` }
  doc.body.paragraphs = [...doc.body.dataStream.matchAll(/\r/g)].map(({ index }) => ({
    startIndex: index,
  }))
}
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
