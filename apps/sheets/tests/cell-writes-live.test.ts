// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Cell writes: what a write may change in a cell a file filled,
// through the real load, the ops themselves, undo and redo, and the save.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  BooleanNumber,
  ICommandService,
  IUniverInstanceService,
  WrapStrategy,
  type ICellData,
  type IDocumentData,
  type Workbook,
} from '@univerjs/core'
import {
  BEFORE_CELL_EDIT,
  SetRangeValuesMutation,
  SheetInterceptorService,
  type ISetRangeValuesMutationParams,
} from '@univerjs/sheets'
import { afterEach, describe, expect, it } from 'vitest'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import {
  createEditJournal,
  recordBulkConstantFill,
  recordSetRangeValues,
  toSaveEdits,
} from '../src/renderer/edit-journal'
import { executeCopyRange } from '../src/renderer/op-executor/range-copy'
import { executeFillRange } from '../src/renderer/op-executor/range-fill'
import { executeFindReplace, executeSortRange } from '../src/renderer/op-executor/range-rewrite'
import type { OpRun } from '../src/renderer/op-executor/types'
import type { UniverRuntime, UniverWorksheet } from '../src/renderer/univer-state'
import { applyJournalOverlay } from '../src/renderer/univer-sync/worksheet-patch'
import type { WorkbookRangeResult } from '../src/shared/desktop-api'
import { disposeGrids, liveGrid, openedCsv, type EngineWorkbook } from './helpers/live-grid'
import { XlsxTestEngine, loadXlsxEngine } from './xlsx-wasm-engine'

afterEach(disposeGrids)

type Grid = { runtime: UniverRuntime; sheet: UniverWorksheet }

const run = (runtime: UniverRuntime, command: 'undo' | 'redo') =>
  runtime.univer.__getInjector().get(ICommandService).executeCommand(`univer.command.${command}`)

/** `write`, then its undo and redo; `out()` must be `after`, `before`, `after`. */
async function thereAndBack(
  { runtime }: Grid,
  out: () => unknown,
  write: () => unknown,
  after: unknown,
) {
  const before = out()
  await write()
  expect(out()).toEqual(after)
  expect(await run(runtime, 'undo')).toBe(true)
  expect(out()).toEqual(before)
  expect(await run(runtime, 'redo')).toBe(true)
  expect(out()).toEqual(after)
}

/** What the op executor hands an op on a workbook that is fully loaded. */
function opRun({ runtime, sheet }: Grid): OpRun {
  const state = {
    formulaMode: true,
    flags: { preloadComplete: true },
    file: { sheets: [{ id: sheet.getSheetId(), name: 'Sheet1', rowCount: 50, columnCount: 20 }] },
    editJournal: createEditJournal(),
    formulaText: new Map(),
    loadedRanges: new Map(),
  }
  return {
    ctx: { runtime, state, lazyWorkbookRef: { current: state }, setMessage() {} },
    workbook: null,
    sheetById: () => sheet,
    plannedOps: [],
    plannedCellContents: new Map(),
    notices: [],
    markApplied() {},
    assertCurrent() {},
  } as unknown as OpRun
}

const TYPED = ['007', 'TRUE', 'true', '12345678901234567890', '1.50', '5%', '1e5', '2024-01-05']
const TYPED_CSV = TYPED.map((field) => `${field},end\r\n`).join('')

describe('a write that names no value changes neither value nor type', () => {
  const FORMATS: Record<string, (sheet: UniverWorksheet) => unknown> = {
    bold: (sheet) => sheet.getRange(0, 0, 8, 1).setFontWeight('bold'),
    size: (sheet) => sheet.getRange(0, 0, 8, 1).setFontSize(20),
    fill: (sheet) => sheet.getRange(0, 0, 8, 1).setBackgroundColor('#ff0000'),
    align: (sheet) => sheet.getRange(0, 0, 8, 1).setHorizontalAlignment('center'),
    wrap: (sheet) => sheet.getRange(0, 0, 8, 1).setWrap(true),
    'empty cells': (sheet) => sheet.getRange(0, 0, 8, 1).setValues(TYPED.map(() => [{}])),
    'General format': (sheet) => sheet.getRange(0, 0, 4, 1).setNumberFormat('General'),
    'Text format': (sheet) => sheet.getRange(0, 0, 4, 1).setNumberFormat('@'),
  }
  it.each(Object.keys(FORMATS))('%s', async (name) => {
    const grid = await openedCsv(TYPED_CSV)
    const cells = () => [
      TYPED.map((_, row) => grid.sheet.getRange(row, 0).getCellData()).map((c) => [c?.v, c?.t]),
      grid.exported(),
    ]
    await thereAndBack(grid, cells, () => FORMATS[name]!(grid.sheet), cells())
  })

  it('one style object for a range of text and numbers stays one', async () => {
    const { runtime, sheet, save } = await openedCsv(TYPED_CSV)
    const bold = { s: { bl: BooleanNumber.TRUE } }
    const cellValue = Object.fromEntries(TYPED.map((_, row) => [row, { 0: bold }]))
    const params = { unitId: 'book', subUnitId: sheet.getSheetId(), cellValue }
    runtime.univer
      .__getInjector()
      .get(ICommandService)
      .syncExecuteCommand(SetRangeValuesMutation.id, params)
    expect(bold).toEqual({ s: { bl: BooleanNumber.TRUE } })
    expect(save()).toBe(TYPED_CSV)
  })

  it('an .xlsx keeps its text "007" bold, in the grid and in the saved file', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'cell-writes-'))
    const files = new XlsxTestEngine()
    try {
      const [blank, source, saved] = ['blank', 'source', 'saved'].map((name) =>
        join(folder, `${name}.xlsx`),
      ) as [string, string, string]
      await writeFile(blank, await blankXlsxBuffer('Sheet1', false))
      const at = { sheetName: 'Sheet1', column: 0, writeValue: true }
      await files.save({
        sourcePath: blank,
        targetPath: source,
        edits: ['007', 'TRUE', 'l1\nl2'].map((value, row) => ({ ...at, row, cell: { value } })),
      })
      const engine = await loadXlsxEngine()
      const open = async (path: string) =>
        engine.open(new Uint8Array(await readFile(path)), 'a.xlsx', 'en') as EngineWorkbook
      const { runtime, sheet } = liveGrid(engine, await open(source))
      const journal = createEditJournal()
      const commands = runtime.univer.__getInjector().get(ICommandService)
      commands.onCommandExecuted(({ id, params }) => {
        if (id !== SetRangeValuesMutation.id) return
        const { cellValue } = params as ISetRangeValuesMutationParams
        recordSetRangeValues(journal, sheet.getSheetId(), cellValue)
      })
      const column = sheet.getRange(0, 0, 3, 1)
      column.setFontWeight('bold')
      expect(column.getCellDatas().map(([cell]) => [cell?.v, cell?.t])).toEqual([
        ['007', 1],
        ['TRUE', 1],
        ['l1\nl2', 1],
      ])
      const edits = toSaveEdits(journal)
      expect(edits.map(({ writeValue }) => writeValue)).toEqual([false, false, false])
      await files.save({
        sourcePath: source,
        targetPath: saved,
        edits: edits.map(({ row, column, writeValue, value, style }) => ({
          sheetName: 'Sheet1',
          row,
          column,
          writeValue,
          cell: { value },
          ...(style ? { style } : {}),
        })),
      })
      const reopened = await open(saved)
      const { cells } = engine.read_range(reopened.sessionId, reopened.sheets[0]!.id, {
        startRow: 0,
        endRow: 2,
        startColumn: 0,
        endColumn: 0,
      }) as WorkbookRangeResult
      expect(cells.map(({ value }) => value)).toEqual(['007', 'TRUE', 'l1\nl2'])
      expect(cells.every(({ styleIndex }) => reopened.styles[styleIndex!]?.bold)).toBe(true)
      engine.close(reopened.sessionId)
    } finally {
      files.stop()
      await rm(folder, { recursive: true })
    }
  })
})

/** Text as the cell editor stores it once it holds a line break. */
const lines = (text: string): ICellData => {
  const dataStream = `${text.replace(/\n/g, '\r')}\r\n`
  const paragraphs = [...dataStream.matchAll(/\r/g)].map(({ index }) => ({ startIndex: index }))
  return { p: { id: 'd', documentStyle: {}, body: { dataStream, paragraphs } }, v: null }
}

describe('a plain value replaces rich text', () => {
  // the file's own line breaks, and a cell that holds a document (typed, or wrapped in an .xlsx)
  const KINDS: Record<string, (sheet: UniverWorksheet) => unknown> = {
    'from the file': () => {},
    typed: (sheet) => sheet.getRange('A2').setValue(lines('l1\nl2')),
  }
  const OPS: [string, object, (op: never, run: OpRun) => Promise<void>, string][] = [
    [
      'find and replace',
      { op: 'find_replace', range: 'A1:A3', find: 'l1', replace: 'X1' },
      executeFindReplace,
      'zeta,end\r\n"X1\nl2",end\r\nalpha,end\r\nbeta,end\r\n',
    ],
    [
      'fill',
      { op: 'fill_range', source: 'A3:A4', target: 'A1:A2' },
      executeFillRange,
      'alpha,end\r\nbeta,end\r\nalpha,end\r\nbeta,end\r\n',
    ],
    [
      'fill from empty cells',
      { op: 'fill_range', source: 'D3:D4', target: 'A1:A2' },
      executeFillRange,
      ',end\r\n,end\r\nalpha,end\r\nbeta,end\r\n',
    ],
    [
      'copy',
      { op: 'copy_range', source: 'A3', target: 'A2' },
      executeCopyRange,
      'zeta,end\r\nalpha,end\r\nalpha,end\r\nbeta,end\r\n',
    ],
    [
      'sort',
      { op: 'sort_range', range: 'A1:A4', byColumn: 'A', order: 'asc', hasHeader: false },
      executeSortRange,
      'alpha,end\r\nbeta,end\r\n"l1\nl2",end\r\nzeta,end\r\n',
    ],
  ]
  for (const [kind, prepare] of Object.entries(KINDS))
    it.each(OPS)(`%s over a cell with line breaks ${kind}`, async (_name, op, execute, after) => {
      const grid = await openedCsv('zeta,end\r\n"l1\nl2",end\r\nalpha,end\r\nbeta,end\r\n')
      prepare(grid.sheet)
      const planned = { sheetId: grid.sheet.getSheetId(), ...op } as never
      await thereAndBack(grid, grid.save, () => execute(planned, opRun(grid)), after)
    })

  it('a bulk fill laid over a reloaded window', async () => {
    const { sheet, save } = await openedCsv('"l1\nl2",end\r\nx,end\r\n')
    sheet.getRange('A2').setValue(lines('m1\nm2'))
    const journal = createEditJournal()
    const range = { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 }
    recordBulkConstantFill(journal, { sheetId: sheet.getSheetId(), ...range, value: 'new' })
    applyJournalOverlay(sheet, journal, range)
    expect(save()).toBe('new,end\r\nnew,end\r\n')
  })
})

describe('text with line breaks in the cell editor', () => {
  /** A1 opened in the editor and entered after `type`, as sheets-ui does both. */
  async function edited(type?: (doc: IDocumentData) => void) {
    const { runtime, sheet, save } = await openedCsv('"l1\r\nl2",end\r\n')
    const injector = runtime.univer.__getInjector()
    const service = injector.get(SheetInterceptorService)
    const workbook = injector.get(IUniverInstanceService).getUnit<Workbook>('book')!
    const worksheet = sheet.getSheet()
    const book = { unitId: 'book', subUnitId: sheet.getSheetId(), workbook, worksheet }
    const raw = worksheet.getCellRaw(0, 0)!
    const shown = service.writeCellInterceptor.fetchThroughInterceptors(BEFORE_CELL_EDIT)(
      worksheet.getCell(0, 0),
      { ...book, row: 0, col: 0, origin: raw },
    )
    const doc = structuredClone((shown as ICellData).p as IDocumentData)
    const opened = doc.body!.dataStream
    type?.(doc)
    const typed = { ...raw, t: undefined, p: doc, v: null, f: null, si: null } as ICellData
    const entered = service.onWriteCell(workbook, worksheet, 0, 0, typed)!
    return { opened, raw, entered, sheet, save }
  }

  it('shows its lines, and entering it untouched gives the cell back as it was', async () => {
    const { opened, raw, entered } = await edited()
    expect(opened).toBe('l1\rl2\r\n')
    const set = (cell: ICellData) =>
      Object.fromEntries(Object.entries(cell).filter(([, value]) => value != null))
    expect(set(entered)).toEqual(set(raw))
  })

  it('typing in it keeps the other lines', async () => {
    const { entered, sheet, save } = await edited((doc) => {
      doc.body!.dataStream = 'l1\rl2 more\r\n'
      doc.body!.paragraphs = [{ startIndex: 2 }, { startIndex: 10 }]
    })
    sheet.getRange('A1').setValue(entered)
    expect(save()).toBe('"l1\nl2 more",end\r\n')
    expect(sheet.getRange('A1').getCellData()?.p).toBeUndefined()
  })

  it('a word made bold stays bold', async () => {
    const { entered } = await edited((doc) => {
      doc.body!.textRuns = [{ st: 0, ed: 2, ts: { bl: BooleanNumber.TRUE } }]
    })
    expect(entered.p?.body?.textRuns).toHaveLength(1)
    expect(entered.p?.body?.dataStream).toBe('l1\rl2\r\n')
  })
})

it('text with line breaks draws on one line, and on its own lines once it wraps', async () => {
  const { sheet } = await openedCsv('"l1\nl2",end\r\n')
  const drawn = () => {
    const worksheet = sheet.getSheet()
    const style = worksheet.getComposedCellStyle(0, 0)
    const model = worksheet.getCellDocumentModel(worksheet.getCell(0, 0), style)
    return model?.documentModel?.getBody()?.dataStream
  }
  expect(drawn()).toBe('l1l2\r\n')
  sheet.getRange('A1').setWrapStrategy(WrapStrategy.WRAP)
  expect(drawn()).toBe('l1\rl2\r\n')
})
