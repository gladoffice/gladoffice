// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Cell writes: what a write may change in a cell a file filled,
// through the real load, the ops themselves, undo and redo, and the save.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BooleanNumber, ICommandService, WrapStrategy, type ICellData } from '@univerjs/core'
import { SetRangeValuesMutation, type ISetRangeValuesMutationParams } from '@univerjs/sheets'
import { afterEach, describe, expect, it } from 'vitest'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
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
import { beginUndoBatch } from '../src/renderer/undo-batch'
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
  const before = await out()
  await write()
  expect(await out()).toEqual(after)
  expect(await run(runtime, 'undo')).toBe(true)
  expect(await out()).toEqual(before)
  expect(await run(runtime, 'redo')).toBe(true)
  expect(await out()).toEqual(after)
}

/** What the op executor hands an op on a workbook that is fully loaded. */
function opRun({ runtime, sheet }: Grid, undoBatch: ReturnType<typeof beginUndoBatch>): OpRun {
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
    write: (apply: () => void) => undoBatch.own(apply),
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
    const cells = async () => [
      TYPED.map((_, row) => grid.sheet.getRange(row, 0).getCellData()).map((c) => [c?.v, c?.t]),
      await grid.exported(),
    ]
    await thereAndBack(grid, cells, () => FORMATS[name]!(grid.sheet), await cells())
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
    expect(await save()).toBe(TYPED_CSV)
  })

  // as Unmerge writes the cells an .xlsx hides under a merge
  it('a style written by its id reaches the edit journal', async () => {
    const { runtime, sheet } = await openedCsv('007,end\r\n008,end\r\n')
    sheet.getRange('A1').setFontWeight('bold')
    const { s } = sheet.getSheet().getCellRaw(0, 0)!
    expect(typeof s).toBe('string')
    const cellValue = { 1: { 0: { s } } }
    const params = { unitId: 'book', subUnitId: sheet.getSheetId(), cellValue }
    runtime.univer
      .__getInjector()
      .get(ICommandService)
      .syncExecuteCommand(SetRangeValuesMutation.id, params)
    const journal = createEditJournal()
    recordSetRangeValues(journal, sheet.getSheetId(), cellValue)
    expect(toSaveEdits(journal)).toMatchObject([
      { row: 1, writeValue: false, style: { bold: true } },
    ])
    expect(sheet.getRange('A2').getCellData()).toMatchObject({ v: '008', t: 1 })
  })

  it('an .xlsx keeps its text "007" bold, in the grid and in the saved file', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'cell-writes-'))
    const files = new XlsxTestEngine()
    try {
      const [blank, source, saved] = ['blank', 'source', 'saved'].map((name) =>
        join(folder, `${name}.xlsx`),
      ) as [string, string, string]
      await writeFile(blank, await blankXlsxBuffer('Sheet1'))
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
      const write = async () => {
        const undoBatch = beginUndoBatch(grid.runtime)
        await execute(planned, opRun(grid, undoBatch))
        undoBatch.settle()
      }
      await thereAndBack(grid, grid.save, write, after)
    })

  it('a bulk fill laid over a reloaded window', async () => {
    const { sheet, save } = await openedCsv('"l1\nl2",end\r\nx,end\r\n')
    sheet.getRange('A2').setValue(lines('m1\nm2'))
    const journal = createEditJournal()
    const range = { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 }
    recordBulkConstantFill(journal, { sheetId: sheet.getSheetId(), ...range, value: 'new' })
    applyJournalOverlay(sheet, journal, range)
    expect(await save()).toBe('new,end\r\nnew,end\r\n')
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

  // edited, and its window loaded again
  const journal = createEditJournal()
  const range = { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
  recordSetRangeValues(journal, sheet.getSheetId(), { 0: { 0: { v: '5\n6', t: 1 } } })
  applyJournalOverlay(sheet, journal, range)
  expect(sheet.getRange('A1').getCellData()?.v).toBe('5\n6')
  expect(drawn()).toBe('56\r\n')

  sheet.getRange('A1').setWrapStrategy(WrapStrategy.WRAP)
  expect(drawn()).toBe('5\r6\r\n')
})
