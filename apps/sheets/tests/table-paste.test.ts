// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Moved blocks: a table cut and pasted.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { CellValueType } from '@univerjs/core'
import { UniverSheetsDataValidationUIPlugin } from '@univerjs/preset-sheets-data-validation'
import { controllers } from './helpers/format-grid'
import { TableManager } from '@univerjs/preset-sheets-table'
import type { FRange } from '@univerjs/sheets/facade'
import { ISheetClipboardService, PREDEFINED_HOOK_NAME_PASTE } from '@univerjs/sheets-ui'
import { IClipboardInterfaceService } from '@univerjs/ui'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { cellImagesNow } from '../src/renderer/workbook-visuals/cell-images-now'
import { installCellClipboard } from '../src/renderer/clipboard-tsv'
import { installCopyMaterialize } from '../src/renderer/copy-materialize'
import { installRegionPaste } from '../src/renderer/region-paste'
import { loadWorkbookVisuals } from '../src/renderer/visuals-loader'
import { refuseTablePaste, TABLE_ON_TABLE } from '../src/renderer/line-moves'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import { fileSparklinesNow } from '../src/renderer/moved-file-state'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { trickyBook } from './helpers/formula-book'
import { InProcessWorker } from './helpers/in-process-worker'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { withTable } from './helpers/table-workbook'
import { sheetClipboard } from './helpers/sheet-clipboard'
vi.hoisted(() => (globalThis.Path2D ??= class {} as never))

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

async function pictureSheet() {
  const bytes = readFileSync(resolve(__dirname, '../../../fixtures/sheets/22-images-shapes.xlsx'))
  await loadWorkbookVisuals() // as the opening of a workbook with pictures does
  const f = await editWorkbook(client, bytes, 1)
  const injector = f.runtime.univer.__getInjector()
  const sheet = f.worksheet
  const write = vi.fn(async () => {})
  const clipboard = sheetClipboard(injector, () => sheet.getSheet(), write)
  injector.add([ISheetClipboardService, { useValue: clipboard as never }])
  installCellClipboard(f.runtime, f.refs.lazyWorkbookRef, f.ribbon.setMessage)
  return { f, sheet, write, clipboard, injector }
}

const refusal =
  'This moves values only and would lose the images placed in cells. Select a range without them.'

it('Fill Down refuses the whole row when it would replace a picture', async ({
  onTestFinished,
}) => {
  const { f, sheet } = await pictureSheet()
  onTestFinished(f.dispose)
  sheet.getRange('A1:B2').activate()
  await f.command('sheet.command.copy-down')
  expect(sheet.getRange('A2').getValue()).toBe('Logo')
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  expect(f.messages).toEqual([refusal])
})

it('a text copied into another workbook stays text, whatever it looks like', async ({
  onTestFinished,
}) => {
  const { f, sheet, write, clipboard } = await pictureSheet()
  onTestFinished(f.dispose)
  installRegionPaste(f.runtime, () => false)
  const texts = ['=A1', '00123', '1-2', 'TRUE', 'Logo "A" & 2']
  for (const [i, v] of texts.entries())
    sheet.getRange(9 + i, 3).setValue({ v, t: CellValueType.STRING })
  sheet.getRange('D10:D14').activate()
  await clipboard.copy!()
  const [, html] = write.mock.lastCall as unknown as [string, string]
  sheet.getRange('F10').activate()
  // the other workbook does not know the copy by its id
  await clipboard.legacyPaste!(html.replace(/ data-copy-id="[^"]*"/, ''), '')
  const pasted = texts.map((_, i) => sheet.getSheet().getCellRaw(9 + i, 5))
  expect(pasted.map((cell) => cell?.v)).toEqual(texts)
  expect(pasted.every((cell) => !cell?.f)).toBe(true)
})

it('Fill skips pictures and their destinations and explains once', async ({ onTestFinished }) => {
  const { f, sheet } = await pictureSheet()
  onTestFinished(f.dispose)
  sheet.getRange('A2:B2').activate()
  await f.command('sheet.command.copy-right')
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  const notice = 'Pictures in cells are not copied. Use Cut and paste to move them.'
  sheet.getRange('B5').setValue(42)
  sheet.getRange('A2:B5').activate()
  await f.command('sheet.command.copy-down')
  expect(sheet.getRange('A5:B5').getValues()).toEqual([['Logo', 42]])
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  expect(f.messages).toEqual([refusal, notice])
})

it('Fill upwards skips the picture in a partial repeat', async ({ onTestFinished }) => {
  const { f, sheet } = await pictureSheet()
  onTestFinished(f.dispose)
  sheet.getRange('B1:B2').setValues([['keep'], ['old']])
  sheet.getRange('B5').setValue('label')
  await f.command('sheet.command.auto-fill', {
    sourceRange: sheet.getRange('B3:B5').getRange(),
    targetRange: sheet.getRange('B1:B5').getRange(),
    applyType: 'COPY',
  })
  expect(sheet.getRange('B1:B2').getValues()).toEqual([['keep'], ['label']])
  expect(cellImagesNow(f.state, 'data')).toHaveLength(2)
  expect(f.messages).toEqual(['Pictures in cells are not copied. Use Cut and paste to move them.'])
})

function fill(
  b: Awaited<ReturnType<typeof liveWorkbook>>,
  source: string,
  target: string,
  applyType: string,
) {
  return b.run('sheet.command.auto-fill', {
    sourceRange: parseRange(source),
    targetRange: parseRange(target),
    applyType,
  })
}

it('Fill skips filtered rows but counts hidden rows', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(trickyBook())
  const sheet = b.sheet('Ledger')
  sheet.getRange('J7:L10').setValues([
    ['a', '=A7', 10],
    ['b', '=B8', 11],
    ['skip', 'skip', 'skip'],
    ['c', '=C10', 12],
  ])
  sheet.getRange('Q7:S10').setValues([
    ['a', 'b', 'c'],
    ['=Q1', '=R2', '=S3'],
    ['skip', 'skip', 'skip'],
    [10, 11, 12],
  ])
  const filter = sheet.getRange('I1:I15')
  filter.setValues(
    Array.from({ length: 15 }, (_, i) => [[4, 9, 13].includes(i + 1) ? 'no' : 'yes']),
  )
  filter.createFilter()!.setColumnFilterCriteria(8, { colId: 8, filters: { filters: ['yes'] } })
  sheet.hideRows(2, 1)
  sheet.hideRows(7, 1)
  for (const type of ['COPY', 'SERIES'])
    for (const reverse of [true, false]) {
      await fill(b, 'J7:L10', reverse ? 'J2:L10' : 'J7:L15', type)
      await fill(b, 'Q7:S10', reverse ? 'M7:S10' : 'Q7:W10', type)
      for (let i = 0; i < 4; i++) {
        const row = (reverse ? [2, 3, 5, 6] : [11, 12, 14, 15])[i]!
        const col = (reverse ? 'MNOP' : 'TUVW')[i]!
        const at = reverse ? i - 4 : i + 3
        const source = (at + 6) % 3
        const n = 10 + (type === 'SERIES' ? at : source)
        expect(sheet.getRange('J' + row).getValue()).toBe('abc'[source])
        expect(sheet.getRange('K' + row).getFormula()).toBe('=' + 'ABC'[source] + row)
        expect(sheet.getRange('L' + row).getValue()).toBe(n)
        expect(sheet.getRange(col + '7').getValue()).toBe('abc'[source])
        expect(sheet.getRange(col + '8').getFormula()).toBe('=' + col + (source + 1))
        expect(sheet.getRange(col + '9').getValue()).toBeNull()
        expect(sheet.getRange(col + '10').getValue()).toBe(n)
      }
      expect(sheet.getRange(reverse ? 'J4' : 'J13').getValue()).toBeNull()
    }
})

it('Fill upwards shifts relative references', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(
    trickyBook({ H4: { f: 'A4' }, H5: { f: 'A5' }, I4: { f: 'A4' }, I5: { f: 'B5' } }),
  )
  await fill(b, 'H4:I5', 'H1:I5', 'COPY')
  expect(b.sheet('Ledger').getRange('H1:I3').getFormulas()).toEqual([
    ['=A1', '=B1'],
    ['=A2', '=A2'],
    ['=A3', '=B3'],
  ])
})

it('Fill left shifts each formula to its destination', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(trickyBook({ D9: { f: 'D8' }, E9: { f: 'E8' }, D10: { f: 'D9' } }))
  const sheet = b.sheet('Ledger')
  await fill(b, 'D9:E9', 'A9:E9', 'COPY')
  expect(sheet.getRange('A9:C9').getFormulas()).toEqual([['=A8', '=B8', '=C8']])
  await fill(b, 'D10', 'A10:D10', 'COPY')
  expect(sheet.getRange('A10:C10').getFormulas()).toEqual([['=A9', '=B9', '=C9']])
  await fill(b, 'D9:E9', 'D9:H9', 'COPY')
  expect(sheet.getRange('F9:H9').getFormulas()).toEqual([['=F8', '=G8', '=H8']])
})

it('Fill upwards repeats mixed cells from the end', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(trickyBook({ I3: 1, I4: 5, I5: 6, J3: 2, J4: 'end', J2: 'old' }))
  const target = b.sheet('Ledger').getRange('I1:J2')
  await fill(b, 'I3:J5', 'I1:J5', 'COPY')
  expect(target.getValues().flat()).toEqual([5, 'end', 6, null])
  await b.run('univer.command.undo')
  expect(target.getValues().flat()).toEqual([null, null, null, 'old'])
  await b.run('univer.command.redo')
  expect(target.getValues().flat()).toEqual([5, 'end', 6, null])
})

it('Copy Cells upwards keeps whole blocks in order', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(trickyBook({ I5: 5, I6: 6 }))
  await fill(b, 'I5:I6', 'I1:I6', 'COPY')
  expect(b.sheet('Ledger').getRange('I1:I4').getValues().flat()).toEqual([5, 6, 5, 6])
})

it('Copy Cells after Series upwards repeats the original values', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(trickyBook({ I5: 5, I6: 6 }))
  const column = b.sheet('Ledger').getRange('I1:I4')
  await fill(b, 'I5:I6', 'I1:I6', 'SERIES')
  expect(column.getValues().flat()).toEqual([1, 2, 3, 4])
  await b.run('sheet.command.refill', { type: 'COPY' })
  expect(column.getValues().flat()).toEqual([5, 6, 5, 6])
  await b.run('sheet.command.refill', { type: 'SERIES' })
  expect(column.getValues().flat()).toEqual([1, 2, 3, 4])
  await fill(b, 'I5:I6', 'I5:I9', 'COPY')
  expect(b.sheet('Ledger').getRange('I7:I9').getValues().flat()).toEqual([5, 6, 5])
})

it('Fill left can switch between a date series and copies', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(trickyBook({ D9: 45004, E9: 45005 }))
  const sheet = b.sheet('Ledger')
  sheet.getRange('D9:E9').setNumberFormat('yyyy-mm-dd')
  const dates = sheet.getRange('A9:C9')
  await fill(b, 'D9:E9', 'A9:E9', 'SERIES')
  expect(dates.getValues()).toEqual([['2023-03-16', '2023-03-17', '2023-03-18']])
  await b.run('sheet.command.refill', { type: 'COPY' })
  expect(dates.getValues()).toEqual([['2023-03-20', '2023-03-19', '2023-03-20']])
  await b.run('sheet.command.refill', { type: 'SERIES' })
  expect(dates.getValues()).toEqual([['2023-03-16', '2023-03-17', '2023-03-18']])
})

it('Paste after Cut refuses to replace a picture', async ({ onTestFinished }) => {
  const { f, sheet } = await pictureSheet()
  onTestFinished(f.dispose)
  const paste = pasting(f.runtime, f.state, f.messages)
  const from = sheet.getRange('A2')
  expect(await paste(from, sheet.getRange('B2'))).toBe(false)
  expect(from.getValue()).toBe('Logo')
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  expect(f.messages).toEqual([refusal])
})

it('Paste Special after Cut refuses to replace a picture', async ({ onTestFinished }) => {
  const { f, sheet } = await pictureSheet()
  onTestFinished(f.dispose)
  const paste = pasting(f.runtime, f.state, f.messages)
  const from = sheet.getRange('C1').setFormula('=1+2')
  await paste(from, sheet.getRange('B2'), 'cut', PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE)
  await paste(from, sheet.getRange('B3'), 'cut', PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMULA)
  expect(from.getFormula()).toBe('=1+2')
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  expect(f.messages).toEqual([refusal, refusal])
})

it('a paste from another workbook refuses to replace a picture', async ({ onTestFinished }) => {
  const { f, sheet, clipboard } = await pictureSheet()
  onTestFinished(f.dispose)
  sheet.getRange('A2').activate()
  await clipboard.legacyPaste!('<table><tr><td>new</td><td>3</td></tr></table>', '')
  expect(sheet.getRange('A2').getValue()).toBe('Logo')
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  expect(f.messages).toEqual([refusal])
})

it('Paste and Paste Special skip picture cells and explain once', async ({ onTestFinished }) => {
  const { f, sheet, write, clipboard, injector } = await pictureSheet()
  onTestFinished(f.dispose)
  sheet.getRange('B6').setValue(42)
  sheet.getRange('A2:B2').activate()
  await clipboard.copy!()
  expect(write).toHaveBeenCalledWith('Logo\t', expect.stringContaining('Logo'))
  const id = injector.get(ISheetClipboardService).copyContentCache().getLastCopyId()
  sheet.getRange('A6').activate()
  await clipboard.pasteByCopyId!(id)
  expect(sheet.getRange('A6:B6').getValues()).toEqual([['Logo', 42]])
  expect(f.messages).toEqual(['Pictures in cells are not copied. Use Cut and paste to move them.'])
  await f.command('univer.command.undo')
  expect(sheet.getRange('A6:B6').getValues()).toEqual([[null, 42]])
  sheet.getRange('B7').setValue('keep')
  sheet.getRange('B2').setValue('changed after copy')
  sheet.getRange('A6:B7').activate()
  await clipboard.pasteByCopyId!(id, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE)
  expect(sheet.getRange('A6:B7').getValues()).toEqual([
    ['Logo', 42],
    ['Logo', 'keep'],
  ])
  expect(f.messages).toHaveLength(2)
})

function pasting(runtime: UniverRuntime, state: LazyWorkbookState, messages: string[]) {
  const injector = runtime.univer.__getInjector()
  const book = runtime.univerAPI.getActiveWorkbook()!
  if (!injector.has(ISheetClipboardService)) {
    const made = sheetClipboard(injector, () => book.getActiveSheet().getSheet())
    injector.add([ISheetClipboardService, { useValue: made as never }])
  }
  const clipboard = injector.get(ISheetClipboardService)
  injector.createInstance(controllers.get('ConditionalFormattingCopyPasteController')!)
  UniverSheetsDataValidationUIPlugin.prototype.onStarting.call({
    _injector: {
      add: ([item]: [new () => unknown]) => {
        if (item.name === 'DataValidationCopyPasteController') injector.createInstance(item)
      },
    },
    _commandService: { registerCommand() {} },
  } as never)
  refuseTablePaste(runtime, { current: state }, (text) => messages.push(text))
  return async (from: FRange, to: FRange, how: 'cut' | 'copy' = 'cut', type?: string) => {
    from.activate()
    await clipboard[how]()
    to.activate()
    return clipboard.pasteByCopyId(clipboard.copyContentCache().getLastCopyId()!, type)
  }
}

it('is refused at once where another table stands, a copy and another place are not', async () => {
  const f = await editWorkbook(client, madeWorkbook())
  const injector = f.runtime.univer.__getInjector()
  const paste = pasting(f.runtime, f.state, f.messages)
  for (const [cell, value] of [
    ['A1', 'Item'],
    ['F1', 'Region'],
    ['F2', 'North'],
  ] as const)
    f.worksheet.getRange(cell).setValue(value)
  await f.runOps([
    { op: 'add_table', sheetId: 'data', range: 'A1:A3', name: 'Items' },
    { op: 'add_table', sheetId: 'data', range: 'F1:F2', name: 'Regions' },
  ] as never)
  const tables = () =>
    injector
      .get(TableManager)
      .getTablesBySubunitId(f.workbook.getId(), 'data')
      .map((table) => table.getRange())
      .map(({ startRow, startColumn }) => [startRow, startColumn])
  const regions = f.worksheet.getRange('F1:F2')
  expect(tables()).toEqual([
    [0, 0],
    [0, 5],
  ])
  expect(await paste(regions, f.worksheet.getRange('A2'))).toBe(false)
  expect(f.messages.at(-1)).toBe(TABLE_ON_TABLE)
  expect(await paste(regions, f.sheet('total').getRange('B2'))).toBe(false)
  expect(f.messages.at(-1)).toContain('Use Copy')
  const before = f.messages.length
  expect(f.worksheet.getRange('F2').getValue()).toBe('North')
  await paste(regions, f.worksheet.getRange('A12'), 'copy')
  await paste(regions, f.worksheet.getRange('C12'))
  expect(f.messages).toHaveLength(before)
  expect(tables()).toEqual([
    [0, 0],
    [11, 2],
  ])
  f.dispose()
})

const sparklineBook = madeWorkbook(
  '<extLst><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}"><x14:sparklineGroups>' +
    '<x14:sparklineGroup type="column"><x14:sparklines>' +
    '<x14:sparkline><xm:f>Data!A2:C2</xm:f><xm:sqref>D2</xm:sqref></x14:sparkline>' +
    '<x14:sparkline><xm:f>Data!A3:C3</xm:f><xm:sqref>D3</xm:sqref></x14:sparkline>' +
    '</x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst>',
)

it('Cut moves part of a sparkline group across sheets and back through Undo and Redo', async ({
  onTestFinished,
}) => {
  onTestFinished(closeWorkbooks)
  const f = await liveWorkbook(sparklineBook)
  const paste = pasting(f.runtime, f.state(), f.messages)
  const groups = (name: string) => fileSparklinesNow(f.state(), f.at(name).subUnitId)
  const other = f.sheet('Other').getRange('B2')
  expect(await paste(f.sheet('Data').getRange('D2'), other)).toBe(true)
  const stayed = { type: 'column', cells: [{ cell: 'D3', sourceRef: 'Data!A3:C3' }] }
  const moved = { type: 'column', cells: [{ cell: 'B2', sourceRef: 'Data!A2:C2' }] }
  expect(other.getValue()).toBe(23)
  expect(groups('Data')).toMatchObject([stayed])
  expect(groups('Other')).toMatchObject([moved])
  expect(await paste(other, f.sheet('Data').getRange('F4'))).toBe(true)
  const back = { type: 'column', cells: [{ cell: 'F4', sourceRef: 'Data!A2:C2' }] }
  expect(groups('Data')).toMatchObject([stayed, back])
  expect(groups('Other')).toEqual([])
  await f.run('univer.command.undo')
  expect(groups('Other')).toMatchObject([moved])
  expect(groups('Data')).toMatchObject([stayed])
  await f.run('univer.command.redo')
  expect(groups('Data')).toMatchObject([stayed, back])
  const reopened = await liveWorkbook(await f.save(), 'again.xlsx')
  expect(reopened.state().file.sheets[0]!.sparklines).toMatchObject([stayed, back])
  expect(reopened.state().file.sheets[1]!.sparklines).toEqual([])
})

it("Cut takes a copied sheet's sparkline and its data together", async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const f = await liveWorkbook(sparklineBook)
  const paste = pasting(f.runtime, f.state(), f.messages)
  await f.run('sheet.command.copy-sheet', f.at('Data'))
  const copy = f.runtime.univerAPI
    .getActiveWorkbook()!
    .getSheets()
    .find((s) => !['Data', 'Other'].includes(s.getSheetName()))!
  expect(await paste(copy.getRange('A2:D2'), f.sheet('Other').getRange('B4'))).toBe(true)
  const moved = [{ type: 'column', cells: [{ cell: 'E4', sourceRef: 'Other!B4:D4' }] }]
  expect(fileSparklinesNow(f.state(), f.at('Other').subUnitId)).toMatchObject(moved)
  expect(fileSparklinesNow(f.state(), copy.getSheetId())[0]!.cells).toHaveLength(1)
  expect(fileSparklinesNow(f.state(), f.at('Data').subUnitId)[0]!.cells).toHaveLength(2)
  const reopened = await liveWorkbook(await f.save(), 'copy.xlsx')
  expect(reopened.state().file.sheets.find((s) => s.name === 'Other')!.sparklines).toMatchObject(
    moved,
  )
})

it('Cut across sheets warns and preserves bytes even with the last row filtered', async () => {
  const first = await editWorkbook(client, withTable())
  await first.runOps([
    { op: 'set_filter_criteria', sheetId: 'data', tableName: 'Sales', column: 'A', values: ['20'] },
  ])
  const { bytes } = await first.saved()
  first.dispose()
  const f = await editWorkbook(client, bytes, 0, { rows: true })
  const paste = pasting(f.runtime, f.state, f.messages)
  expect(f.worksheet.getSheet().getRowFiltered(9)).toBe(true)
  expect(await paste(f.worksheet.getRange('A1:B10'), f.sheet('total').getRange('A1'))).toBe(false)
  expect(f.messages.at(-1)).toBe(
    "Sheets can't move this table to another sheet. Use Copy to keep the original table.",
  )
  expect(f.worksheet.getRange('A1').getValue()).toBe('Item')
  expect(f.sheet('total').getRange('A1').getValue()).toBeNull()
  expect((await f.saved()).bytes).toEqual(bytes)
  f.dispose()
})

it('Paste Special copies a cut header across sheets without moving it', async () => {
  const f = await editWorkbook(client, withTable())
  const paste = pasting(f.runtime, f.state, f.messages)
  const from = f.worksheet.getRange('A1')
  const to = f.sheet('total').getRange('C1')
  from.setFontWeight('bold')
  await paste(from, to, 'cut', PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE)
  expect(to.getValue()).toBe('Item')
  await paste(from, to, 'cut', PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMAT)
  expect(to.getCellStyleData()?.bl).toBe(1)
  expect(from.getValue()).toBe('Item')
  f.dispose()
})

it('a table on a duplicated sheet can be copied across sheets but not cut', async () => {
  const f = await editWorkbook(client, withTable())
  const paste = pasting(f.runtime, f.state, f.messages)
  await f.runOps([{ op: 'duplicate_sheet', sheetId: 'data', name: 'Copy' }])
  const from = f.workbook.getSheetByName('Copy')!.getRange('A1:B10')
  const to = f.sheet('total').getRange('C1')
  expect(await paste(from, to)).toBe(false)
  expect(f.messages.at(-1)).toContain('Use Copy')
  expect(await paste(from, to, 'copy')).toBe(true)
  expect(to.getValue()).toBe('Item')
  f.dispose()
})

it('Undoing a formula paste leaves no destination edits', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const bytes = new Uint8Array(
    readFileSync(resolve(__dirname, '../../../fixtures/sheets/17-tables.xlsx')),
  )
  const b = await liveWorkbook(bytes)
  const paste = pasting(b.runtime, b.state(), b.messages)
  const to = b.sheet('Staff').getRange('J3')
  expect(await paste(b.sheet('Sales').getRange('G2:H3'), to)).toBe(true)
  expect(to.getFormula()).toContain('SalesTbl')
  await b.run('univer.command.undo')
  expect(b.edits()).toEqual([])
  expect(await b.save()).toEqual(bytes)
})

it('a cut over its own picture cell takes the picture along', async ({ onTestFinished }) => {
  const { f, sheet } = await pictureSheet()
  onTestFinished(f.dispose)
  const paste = pasting(f.runtime, f.state, f.messages)
  expect(await paste(sheet.getRange('A2:B2'), sheet.getRange('B2:C2'))).toBe(true)
  expect(f.messages).toEqual([])
})

type Live = Awaited<ReturnType<typeof liveWorkbook>>
async function assistant(
  b: Live,
  dest: string,
  source: string,
  target: string,
  cut = false,
  transpose = false,
) {
  const workbook = b.runtime.univerAPI.getActiveWorkbook()!
  const range = {
    sourceSheetId: b.at('Data').subUnitId,
    sheetId: b.at(dest).subUnitId,
    source,
    target,
    transpose,
  }
  const plan = planFromOps(
    [cut ? { op: 'move_range', ...range } : { op: 'copy_range', ...range, paste: 'all' }],
    workbook,
    'Copy or cut',
  )
  const state = b.state()
  const result = await applyChangePlan(plan, {
    runtime: b.runtime,
    workbook,
    state,
    lazyWorkbookRef: { current: state },
    setMessage: (m) => b.messages.push(m),
    setPendingEdits() {},
    queueChartDataSync() {},
    sparklineDisposablesRef: { current: [] },
    sparklineTimerRef: { current: null },
    shapeEditRef: { current() {} },
    chartEditRef: { current() {} },
    visualContext() {
      throw Error()
    },
    pivotContext() {
      throw Error()
    },
  })
  expect(result).toMatchObject({ ok: true })
}

it.for(['Clipboard', 'Assistant'])(
  '%s keeps one scale and trims the other rule',
  { timeout: 60000 },
  async (mode, { onTestFinished }) => {
    onTestFinished(closeWorkbooks)
    const b = await liveWorkbook(
      madeWorkbook(
        '<conditionalFormatting sqref="D1:D5"><cfRule type="colorScale" priority="1"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FFFF0000"/><color rgb="FF00FF00"/></colorScale></cfRule></conditionalFormatting>' +
          '<conditionalFormatting sqref="B1:B5"><cfRule type="expression" dxfId="0" priority="2"><formula>C1&gt;0</formula></cfRule></conditionalFormatting>',
      ),
    )
    const sheet = b.sheet('Data')
    const paste = pasting(b.runtime, b.state(), b.messages)
    const read = (book: Live) =>
      book
        .sheet('Data')
        .getConditionalFormattingRules()
        .map(({ ranges }) => ranges.map(areaText).sort())
    const before = [['D1:D5'], ['B1:B5']]
    expect(read(b)).toEqual(before)
    const grid = mode === 'Clipboard'
    if (grid) await paste(sheet.getRange('D1'), sheet.getRange('D3'), 'copy')
    else await assistant(b, 'Data', 'D1', 'D3')
    expect(read(b)).toEqual(before)
    // a rule that says the same is not written again
    expect(grid || b.state().editJournal.cfDirty.size).toBe(grid || 0)
    if (grid) await paste(sheet.getRange('D1'), sheet.getRange('B1:B3'), 'copy')
    else await assistant(b, 'Data', 'D1:D2', 'B1', false, true)
    const after = grid ? [['B1:B3', 'D1:D5'], ['B4:B5']] : [['B1:C1', 'D1:D5'], ['B2:B5']]
    expect(read(b)).toEqual(after)
    await b.runtime.univerAPI.undo()
    expect(read(b)).toEqual(before)
    await b.runtime.univerAPI.redo()
    expect(read(b)).toEqual(after)
    expect(read(await liveWorkbook(await b.save(), 'scale.xlsx'))).toEqual(after)
  },
)

it.for(['Cut', 'All', 'Formats', 'Values', 'Formulas', 'Assistant cut', 'Assistant copy'] as const)(
  '%s carries cell rules through Undo, Redo and reopen',
  { timeout: 60000 },
  async (mode, { onTestFinished }) => {
    onTestFinished(closeWorkbooks)
    const rules = (cell: string, ref: string) =>
      `<conditionalFormatting sqref="${cell}"><cfRule type="expression" dxfId="0" priority="1"><formula>${ref}&gt;0</formula></cfRule></conditionalFormatting>` +
      `<dataValidations count="1"><dataValidation type="whole" operator="greaterThan" sqref="${cell}"><formula1>${ref}</formula1></dataValidation></dataValidations>`
    const b = await liveWorkbook(madeWorkbook(rules('A2', 'A2'), rules('C1', 'B1')))
    const read = (book: typeof b) =>
      ['Data', 'Other'].map((name) => {
        const sheet = book.sheet(name)
        return [
          sheet.getDataValidations().map(({ rule }) => rule.formula1),
          sheet
            .getConditionalFormattingRules()
            .map(({ rule }) => (rule as { value?: string }).value),
        ]
      })
    const before = read(b)
    expect(before).toEqual([
      [['=A2'], ['=A2>0']],
      [['=B1'], ['=B1>0']],
    ])
    const cut = mode === 'Cut' || mode === 'Assistant cut'
    if (mode === 'Assistant cut' || mode === 'Assistant copy') {
      await assistant(b, 'Other', 'A2', 'C1', cut)
    } else {
      const special = PREDEFINED_HOOK_NAME_PASTE
      const type = {
        Cut: special.DEFAULT_PASTE,
        All: special.DEFAULT_PASTE,
        Formats: special.SPECIAL_PASTE_FORMAT,
        Values: special.SPECIAL_PASTE_VALUE,
        Formulas: special.SPECIAL_PASTE_FORMULA,
      }[mode]
      const paste = pasting(b.runtime, b.state(), b.messages)
      expect(
        await paste(
          b.sheet('Data').getRange('A2'),
          b.sheet('Other').getRange('C1'),
          mode === 'Cut' ? 'cut' : 'copy',
          type,
        ),
      ).toBe(true)
    }
    const all = cut || mode === 'All' || mode === 'Assistant copy'
    const after = [
      cut ? [[], []] : before[0],
      [[all ? '=C1' : '=B1'], [all || mode === 'Formats' ? '=C1>0' : '=B1>0']],
    ]
    expect(read(b)).toEqual(after)
    await b.runtime.univerAPI.undo()
    expect(read(b)).toEqual(before)
    await b.runtime.univerAPI.redo()
    expect(read(b)).toEqual(after)
    expect(read(await liveWorkbook(await b.save(), 'rules.xlsx'))).toEqual(after)
  },
)

it.for([
  ['copy', 'Data'],
  ['copy', 'Other'],
  ['cut', 'Data'],
  ['cut', 'Other'],
] as const)(
  '%s on %s pastes validation bounds from inside a rule',
  async ([how, name], { onTestFinished }) => {
    onTestFinished(closeWorkbooks)
    const b = await liveWorkbook(
      madeWorkbook(
        '<dataValidations count="1"><dataValidation type="whole" operator="between" sqref="B3:B4"><formula1>C3</formula1><formula2>$F3</formula2></dataValidation></dataValidations>',
      ),
    )
    const paste = pasting(b.runtime, b.state(), b.messages)
    const to = b.sheet(name).getRange('D1')
    expect(await paste(b.sheet('Data').getRange('B4'), to, how)).toBe(true)
    expect(to.getDataValidation()!.rule).toMatchObject(
      how === 'copy'
        ? { formula1: '=E1', formula2: '=$F1' }
        : {
            formula1: name === 'Data' ? '=C4' : '=Data!C4',
            formula2: name === 'Data' ? '=$F4' : '=Data!$F4',
          },
    )
  },
)

it('a cut after a copy saves each part once and drops a format reading the old sheet', async ({
  onTestFinished,
}) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(
    madeWorkbook(
      '<conditionalFormatting sqref="A2:A3"><cfRule type="expression" dxfId="0" priority="1"><formula>A2&gt;1</formula></cfRule></conditionalFormatting>' +
        '<conditionalFormatting sqref="A2"><cfRule type="expression" dxfId="0" priority="2"><formula>B2&gt;1</formula></cfRule></conditionalFormatting>' +
        '<dataValidations count="1"><dataValidation type="whole" operator="greaterThan" sqref="A2:A3"><formula1>A2</formula1></dataValidation></dataValidations>',
    ),
  )
  const paste = pasting(b.runtime, b.state(), b.messages)
  const data = b.sheet('Data'),
    other = b.sheet('Other')
  await paste(data.getRange('A3'), other.getRange('D1'), 'copy')
  expect(other.getConditionalFormattingRules()[0]!.rule).toMatchObject({ value: '=D1>1' })
  expect(other.getDataValidations()[0]!.rule.formula1).toBe('=D1')
  await paste(data.getRange('A2'), other.getRange('C1'))
  const read = (book: typeof b) =>
    ['Data', 'Other'].map((name) => {
      const sheet = book.sheet(name)
      return [
        sheet.getConditionalFormattingRules().map(({ ranges }) => ranges.map(areaText)),
        sheet
          .getDataValidations()
          .flatMap(({ rule }) => rule.ranges.map(areaText))
          .sort(),
      ]
    })
  const after = [
    [[['A3']], ['A3']],
    [
      [['D1'], ['C1']],
      ['C1', 'D1'],
    ],
  ]
  expect(read(b)).toEqual(after)
  await b.runtime.univerAPI.undo()
  expect(read(b)[1]).toEqual([[['D1']], ['D1']])
  await b.runtime.univerAPI.redo()
  expect(read(b)).toEqual(after)
  expect(read(await liveWorkbook(await b.save(), 'parts.xlsx'))).toEqual(after)
}, 60000)

const ruled = madeWorkbook(
  '<conditionalFormatting sqref="A1:A10"><cfRule type="expression" dxfId="0" priority="1"><formula>A1&gt;1</formula></cfRule></conditionalFormatting>' +
    '<dataValidations count="1"><dataValidation type="whole" operator="greaterThan" sqref="A1:A10"><formula1>A1</formula1></dataValidation></dataValidations>',
)

it.for([
  { older: 'A2', newer: 'B1:D6', brings: ['F12'] },
  { older: 'A2:A4', newer: 'C9', brings: ['F12', 'F13', 'F14'] },
  { older: 'B2:B3', newer: 'A1:A6', brings: [] },
  { older: 'A2:A4', newer: 'A1:A6', hides: 2, brings: [] },
  { older: 'A2:A4', newer: 'A2:A4', brings: ['F12', 'F13', 'F14'] },
])(
  'an older copy pasted after another one brings its own rules: $older, then $newer, hidden row $hides',
  async ({ older, newer, hides, brings }, { onTestFinished }) => {
    onTestFinished(closeWorkbooks)
    const b = await liveWorkbook(ruled)
    const paste = pasting(b.runtime, b.state(), b.messages)
    const data = b.sheet('Data')
    const clipboard = b.runtime.univer.__getInjector().get(ISheetClipboardService)
    await paste(data.getRange(older), data.getRange('H1'), 'copy')
    const id = clipboard.copyContentCache().getLastCopyId()!
    await paste(data.getRange(newer), data.getRange('J1'), 'copy')
    const newest = clipboard.copyContentCache().getLastCopyId()!
    if (hides)
      vi.spyOn(data.getSheet(), 'getRowFiltered').mockImplementation((row) => row === hides)
    data.getRange('F12').activate()
    expect(await clipboard.pasteByCopyId(id)).toBe(true)
    expect(data.getRange('F12').getValue()).toBe(data.getRange(older).getValue())
    const column = ['F11', 'F12', 'F13', 'F14', 'F15', 'F16', 'F17']
    const checked = () => column.filter((cell) => data.getRange(cell).getDataValidation())
    const painted = () =>
      data
        .getConditionalFormattingRules()
        .flatMap(({ ranges }) => ranges)
        .filter(({ startColumn }) => startColumn === 5)
        .flatMap(({ startRow, endRow }) =>
          column.filter((_, at) => at + 10 >= startRow && at + 10 <= endRow),
        )
    expect(checked()).toEqual(brings)
    expect(painted()).toEqual(brings)
    if (hides) return
    // and the newest copy still has its own
    data.getRange('L12').activate()
    expect(await clipboard.pasteByCopyId(newest)).toBe(true)
    expect(Boolean(data.getRange('L12').getDataValidation())).toBe(newer.startsWith('A'))
  },
)

it('Ctrl+V while a copy is still being written pastes the new copy', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(ruled)
  const paste = pasting(b.runtime, b.state(), b.messages)
  const injector = b.runtime.univer.__getInjector()
  let onClipboard = ''
  let written: (() => void) | undefined
  const service = {
    write: async (_: string, html: string) => {
      await new Promise<void>((done) => (written = done))
      onClipboard = html
    },
    read: async () => onClipboard,
  }
  injector.add([IClipboardInterfaceService, { useValue: service as never }])
  const clipboard = injector.get(ISheetClipboardService)
  const data = b.sheet('Data')
  await paste(data.getRange('B1'), data.getRange('F1'), 'copy')
  const before = `<google-sheets-html-origin data-copy-id="${clipboard.copyContentCache().getLastCopyId()}">`
  onClipboard = before
  Object.assign(clipboard, { _clipboardInterfaceService: service })
  const waits = installCopyMaterialize(b.runtime, { current: null }, () => {})
  onTestFinished(() => waits.dispose())
  data.getRange('A2:A4').activate()
  const copied = clipboard.copy()
  await vi.waitFor(() => expect(written).toBeTypeOf('function'))
  data.getRange('F12').activate()
  const pasted = clipboard.legacyPaste(before)
  const read = service.read()
  await new Promise((done) => setTimeout(done, 50))
  expect(data.getRange('F12').getValue()).toBeNull()
  written!()
  expect(await Promise.all([copied, pasted])).toEqual([true, true])
  expect(await read).not.toBe(before)
  const column = ['F12', 'F13', 'F14']
  expect(column.map((cell) => data.getRange(cell).getValue())).toEqual([20, 30, 40])
  // with no copy under way, what the clipboard holds
  data.getRange('H12').activate()
  expect(await clipboard.legacyPaste('<table><tr><td>7</td></tr></table>')).toBe(true)
  expect(data.getRange('H12').getValue()).toBe(7)
})

it('transpose turns validation and conditional formulas', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(
    madeWorkbook(
      '<conditionalFormatting sqref="B1:B5"><cfRule type="expression" dxfId="0" priority="1"><formula>C1&gt;0</formula></cfRule></conditionalFormatting>' +
        '<dataValidations count="1"><dataValidation type="whole" operator="greaterThan" sqref="B1:B5"><formula1>C1</formula1></dataValidation></dataValidations>',
      '',
    ),
  )
  await assistant(b, 'Data', 'B3:C3', 'F1', false, true)
  const sheet = b.sheet('Data')
  expect.soft(sheet.getDataValidations().map(({ rule }) => rule.formula1)).toContain('=F2')
  expect(
    sheet.getConditionalFormattingRules().map(({ rule }) => (rule as { value?: string }).value),
  ).toContain('=F2>0')
})
