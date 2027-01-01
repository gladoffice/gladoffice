// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Moving cells in a large workbook: one of over 50,000 cells in
// which nothing computes is sorted and rearranged like a small one, once it is loaded.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import type { Component } from 'svelte'
import InsertDeleteCellsDialog from '../src/chrome/dialogs/InsertDeleteCellsDialog.svelte'
import SortDialog from '../src/chrome/dialogs/SortDialog.svelte'
import SubtotalDialog from '../src/chrome/dialogs/SubtotalDialog.svelte'
import { activeSheetCsvRequest } from '../src/renderer/csv-export'
import { fileCellFinder, lazySheetScreenExtent } from '../src/renderer/file-cells'
import { t } from '../src/renderer/i18n/locale'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import { lazyGateFailure } from '../src/renderer/plan-operations/gates'
import { preloadEntireWorkbook } from '../src/renderer/univer-sync'
import { isCellStillLoading } from '../src/renderer/univer-sync/shown-cells'
import { textRequest } from '../src/web/text-save'
import { click, mountChromePart } from './chrome-harness'
import { formatBook } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

vi.setConfig({ testTimeout: 240_000, hookTimeout: 60_000 })
afterEach(async () => {
  await closeWorkbooks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const range = (length: number) => Array.from({ length }, (_, at) => at)
const ROWS = 11_000
/** The numbers 1 to ROWS in no order. */
const numbers = Array.from({ length: ROWS }, (_, at) => ((at * 7919) % ROWS) + 1)
const day = (number: number) =>
  new Date(Date.UTC(1995, 0, 1 + ((number * 31) % ROWS))).toISOString().slice(0, 10)
const word = (number: number) => `w${String((number * 17) % ROWS).padStart(5, '0')}`
const line = (number: number) => `${number},${day(number)},"${word(number)}",1.50,007`

async function opened(bytes: Uint8Array, name: string) {
  const live = await liveWorkbook(bytes, name)
  const book = live.runtime.univerAPI.getActiveWorkbook()!
  const sheet = book.getActiveSheet()
  const ids = { unitId: book.getId(), subUnitId: sheet.getSheetId() }
  const context = { univerRef: { current: live.runtime }, setMessage() {} }
  return {
    ...live,
    book,
    grid: sheet,
    ids,
    load: () => preloadEntireWorkbook(live.runtime, { current: live.state() }, () => {}),
    sort: (column: number, type = 'asc', endRow = ROWS - 1) =>
      live.run('sheet.command.sort-range', {
        ...ids,
        range: { startRow: 0, endRow, startColumn: 0, endColumn: 4 },
        orderRules: [{ type, colIndex: column }],
        hasTitle: false,
      }),
    async cut(from: string, to: string) {
      sheet.setActiveRange(sheet.getRange(from))
      await live.clipboard.cut!()
      sheet.setActiveRange(sheet.getRange(to))
      const cache = live.clipboard.copyContentCache!() as unknown as { getLastCopyId(): string }
      expect(await live.clipboard.pasteByCopyId!(cache.getLastCopyId())).toBe(true)
    },
    /** Until no load runs, and the edits before have their results. */
    async loaded(preloadComplete = true) {
      const flags = { preloadRunning: false, preloadComplete }
      await vi.waitFor(() => expect(live.state().flags).toMatchObject(flags), 30_000)
      await live.settle()
    },
    /** The lines a CSV save writes. */
    async lines() {
      const lazyWorkbookRef = { current: live.state() }
      const text = strFromU8(bytes)
      const saved = await textRequest({ ...context, lazyWorkbookRef }, 'csv', text, vi.fn())
      return typeof saved === 'string' ? [saved] : saved!.content.split('\n')
    },
  }
}
const openedCsv = () => opened(strToU8(numbers.map(line).join('\n')), 'rows.csv')

/** The first lines that are not as expected: a whole file is too long for a message. */
const expectLines = (is: readonly string[], should: readonly string[]) => {
  expect(
    is.flatMap((text, at) => (text === should[at] ? [] : [[at, text, should[at]]])).slice(0, 5),
  ).toEqual([])
  expect(is).toHaveLength(should.length)
}

it('a large CSV is sorted after Load all, by numbers, dates and texts, and saved with its own fields', async () => {
  const file = await openedCsv()
  const original = numbers.map(line)
  // not loaded: the offer, and nothing else
  expect(await file.sort(0)).toBe(false)
  expect(file.dialogs).toEqual([{ kind: 'full-load', tooLarge: false }])
  expect(file.messages.at(-1)).toBe('')
  await file.load()

  const by = (key: (number: number) => string | number) =>
    [...numbers].sort((a, b) => (key(a) < key(b) ? -1 : 1)).map(line)
  expect(await file.sort(0)).toBe(true)
  await file.settle()
  expectLines(await file.lines(), by(Number))
  expectLines(await file.lines(), by(Number))
  await file.run('univer.command.undo')
  await file.settle()
  expectLines(await file.lines(), original)
  await file.run('univer.command.redo')
  await file.settle()
  expectLines(await file.lines(), by(Number))
  await file.sort(1)
  await file.settle()
  expectLines(await file.lines(), by(day))
  await file.sort(2, 'desc')
  await file.settle()
  expectLines(await file.lines(), by(word).reverse())
  expect(file.dialogs).toHaveLength(1)
  // asked for every cell the grid draws: with a look through the sort for each, the page hung
  const finder = () => fileCellFinder(file.state().editJournal, file.ids.subUnitId)
  const sorted = finder()
  expect(finder()).toBe(sorted)
  await file.run('univer.command.undo')
  await file.settle()
  expect(finder()).not.toBe(sorted)
})

it('cells of a large CSV are dragged, inserted and deleted, and rows moved, after Load all', async () => {
  const file = await openedCsv()
  const area = (startRow: number, endRow: number, startColumn: number, endColumn: number) => ({
    ...{ startRow, endRow, startColumn, endColumn },
  })
  // what was cut before the load stays cut
  await file.cut('D1:E1', 'D2')
  await file.load()
  const lines = numbers.map(line)
  lines[0] = lines[0]!.replace(',1.50,007', ',,')
  await file.settle()
  expectLines(await file.lines(), lines)
  const before = [...lines]

  const fields = lines.map((text) => text.split(','))
  const from = (row: number) => ({ ...area(row, row, 2, 2) })
  expect(
    await file.run('sheet.command.move-range', {
      ...file.ids,
      fromRange: from(4),
      toRange: from(6),
    }),
  ).toBe(true)
  fields[6]![2] = fields[4]![2]!
  fields[4]![2] = ''
  expect(
    await file.run('sheet.command.delete-range-move-up', { ...file.ids, range: area(9, 9, 0, 0) }),
  ).toBe(true)
  for (let row = 9; row < ROWS; row++) fields[row]![0] = fields[row + 1]?.[0] ?? ''
  expect(
    await perform(file, {
      ...{ kind: 'reorder', sheet: file.grid.getSheetName(), from: 20, count: 1, before: 30 },
    }),
  ).toBe(true)
  fields.splice(29, 0, ...fields.splice(20, 1))
  await file.settle()
  expectLines(
    await file.lines(),
    fields.map((row) => row.join(',')),
  )
  for (let step = 0; step < 3; step++) await file.run('univer.command.undo')
  await file.settle()
  expectLines(await file.lines(), before)
})

it('rows and columns deleted before Load all come back whole with Undo after it', async () => {
  const file = await openedCsv()
  const lines = numbers.map(line)
  file.grid.deleteRows(7000, 3)
  file.grid.deleteColumns(1, 1)
  await file.settle()
  await file.load()
  const left = lines.filter((_, at) => at < 7000 || at > 7002)
  const narrow = left.map((text) => text.replace(/,[^,]*/, ''))
  expectLines(await file.lines(), narrow)
  // the second comes while the first is still loaded again
  await file.run('univer.command.undo')
  await file.run('univer.command.undo')
  await file.loaded()
  expectLines(await file.lines(), lines)
  expect(await file.sort(0)).toBe(true)
  await file.run('univer.command.undo')
  await file.run('univer.command.redo')
  await file.run('univer.command.undo')
  await file.settle()
  expectLines(await file.lines(), lines)
})

it('Undo and Redo of what came before or during a full load never leave cells blank', async () => {
  const file = await openedCsv()
  const lines = numbers.map(line)
  file.grid.deleteRows(7000, 2)
  // onto cells of which the grid has only the first rows
  await file.cut('A1:A300', 'B1')
  await file.settle()
  await file.load()
  const left = lines.filter((_, at) => at < 7000 || at > 7001)
  const cut = left.map((text, at) => (at < 300 ? text.replace(/^(\d+),[^,]*/, ',$1') : text))
  expectLines(await file.lines(), cut)
  const steps = [
    ['undo', left],
    ['undo', lines],
    ['redo', left],
    ['undo', lines],
    ['redo', left],
    ['redo', cut],
  ] as const
  for (const [step, expected] of steps) {
    await file.run(`univer.command.${step}`)
    await file.loaded()
    expectLines(await file.lines(), expected)
  }

  const other = await opened(strToU8(range(22_000).map(line).join('\n')), 'long.csv')
  other.grid.deleteRows(7000, 2)
  await other.settle()
  const reads = vi.spyOn(window.desktopApi, 'readWorkbookRange')
  const read = reads.getMockImplementation()!
  let undone = false
  reads.mockImplementation(async (request) => {
    // the first block is in the grid
    if (!undone && request.range.startRow > 7002) {
      undone = true
      await other.run('univer.command.undo')
    }
    return read(request)
  })
  await other.load()
  expect(undone).toBe(true)
  expectLines(await other.lines(), range(22_000).map(line))
})

it('a sheet deleted before Load all comes back whole with Undo after it', async () => {
  const file = await openedCsv()
  file.book.insertSheet('Other')
  file.book.deleteSheet(file.grid)
  await file.settle()
  await file.load()
  await file.run('univer.command.undo')
  await file.loaded()
  file.book.setActiveSheet(file.book.getSheetBySheetId(file.ids.subUnitId)!)
  expectLines(await file.lines(), numbers.map(line))
})

it('Load all fills inserted first rows and columns with what was cut into them', async () => {
  const file = await openedCsv()
  file.grid.insertRowsBefore(0, 1)
  file.grid.insertColumnsBefore(0, 1)
  await file.settle()
  file.grid.getRange('C1').setValue('new')
  await file.cut('B3', 'B1')
  await file.cut('B4', 'A4')
  await file.settle()
  // as a scroll far down leaves them
  const cells = file.grid.getSheet().getCellMatrix()
  for (const row of [0, 2, 3]) for (let at = 0; at < 6; at++) cells.realDeleteValue(row, at)
  await file.load()
  const fields = numbers.map((number) => `,${line(number)}`.split(','))
  const moved = [fields[1]![1]!, fields[2]![1]!]
  fields[1]![1] = fields[2]![1] = ''
  fields[2]![0] = moved[1]!
  // a new row is quoted like the last one
  const first = ['', moved[0]!, '"new"', '', '', '']
  expectLines(
    await file.lines(),
    [first, ...fields].map((row) => row.join(',')),
  )
})

it('a dragged number is saved in full where it lands, and a merge leaves one value', async () => {
  const rows = range(11_000).map((at) => [`n${at}`, '12%', 'text', 'x', '1.50'])
  const file = await opened(strToU8(rows.map((row) => row.join(',')).join('\n')), 'share.csv')
  file.grid.getRange('E2:E9000').merge()
  await file.settle()
  await file.load()
  file.grid.getRange('B2').setValue(0.125)
  const at = { startColumn: 1, endColumn: 1 }
  const fromRange = { startRow: 1, endRow: 1, ...at }
  const toRange = { ...fromRange, startColumn: 2, endColumn: 2 }
  expect(await file.run('sheet.command.move-range', { ...file.ids, fromRange, toRange })).toBe(true)
  await file.settle()
  rows[1]![1] = ''
  rows[1]![2] = '0.125'
  for (let row = 2; row < 9000; row++) rows[row]![4] = ''
  expectLines(
    await file.lines(),
    rows.map((row) => row.join(',')),
  )
  const refs = {
    univerRef: { current: file.runtime },
    lazyWorkbookRef: { current: file.state() },
  }
  for (const format of ['csv', 'tsv'] as const) {
    const { content } = (await activeSheetCsvRequest(refs, format)) as { content: string }
    const lastFields = content.split('\r\n').map((text) => text.split(/[,\t]/)[4])
    expect([1, 2, 8000, 8999, 9000].map((row) => lastFields[row])).toEqual([
      '1.5',
      '',
      '',
      '',
      '1.5',
    ])
  }
})

it('empty rows and columns deleted beside the cells of the file take none of them', async () => {
  const file = await openedCsv()
  const reach = () => lazySheetScreenExtent(file.state(), file.ids.subUnitId)
  file.grid.deleteColumns(7, 5)
  // from the last column of the file on, which a new one before it had moved
  file.grid.insertColumnsBefore(4, 1)
  file.grid.deleteColumns(6, 2)
  file.grid.deleteColumns(4, 1)
  file.grid.insertRowsAfter(ROWS - 1, 3)
  file.grid.deleteRows(ROWS, 3)
  await file.settle()
  expect(reach()).toEqual({ rows: ROWS, columns: 5 })
  const last = [file.grid.getSheet(), ROWS - 1, 4] as const
  expect(last[0].getCellRaw(last[1], last[2])?.v ?? null).toBe(null)
  const [meta] = file.state().file.sheets
  expect(isCellStillLoading(file.state(), meta!, last[1], last[2])).toBe(true)
  await file.load()
  expectLines(await file.lines(), numbers.map(line))
})

it.each(['the sheet', 'the row'])(
  '%s of a formula deleted before Load all computes again after Undo',
  async (what) => {
    const file = await opened(await workbook('', formula), 'book.xlsx')
    if (what === 'the row') file.grid.deleteRows(0, 1)
    else {
      file.book.insertSheet('Other')
      file.book.deleteSheet(file.grid)
    }
    await file.settle()
    await file.load()
    await file.run('univer.command.undo')
    await file.loaded()
    const sheet = file.book.getSheetBySheetId(file.ids.subUnitId)!
    file.book.setActiveSheet(sheet)
    sheet.getRange('A1').setValue(12_000)
    await file.settle()
    // computed in the grid, or else closed to sorting
    if (file.state().formulaMode) expect(sheet.getRange('E1').getValue()).toBe(24_000)
    else expect(await file.sort(0)).toBe(false)
  },
)

it('a load that fails is offered again', async () => {
  const file = await openedCsv()
  file.grid.deleteRows(7000, 2)
  await file.settle()
  await file.load()
  const read = vi.spyOn(window.desktopApi, 'readWorkbookRange')
  read.mockRejectedValueOnce(new Error('The file is gone.'))
  await file.run('univer.command.undo')
  await vi.waitFor(() => expect(file.messages).toContain('The file is gone.'))
  await file.loaded(false)
  file.dialogs.length = 0
  expect(await file.sort(0)).toBe(false)
  expect(file.dialogs).toEqual([{ kind: 'full-load', tooLarge: false }])
  await file.load()
  expectLines(await file.lines(), numbers.map(line))
})

it('a sort of a large CSV with a filter keeps every line whole', async () => {
  const file = await openedCsv()
  await file.load()
  file.grid.getRange(0, 0, ROWS, 5).createFilter()
  const shown = numbers.filter((number) => number % 2 === 0).map(String)
  file.grid.getFilter()!.setColumnFilterCriteria(0, {
    colId: 0,
    filters: { filters: shown },
  })
  await file.settle()
  expect(await file.sort(2)).toBe(true)
  await file.settle()
  const saved = await file.lines()
  expectLines([...saved].sort(), numbers.map(line).sort())
  expect(saved).not.toEqual(numbers.map(line))
  await file.run('univer.command.undo')
  await file.settle()
  expectLines(await file.lines(), numbers.map(line))
})

it('the assistant sorts a large CSV once it is loaded, and is told how before', async () => {
  const file = await openedCsv()
  const op = {
    ...{ op: 'sort_range', sheetId: file.ids.subUnitId, range: `A1:E${ROWS}` },
    ...{ byColumn: 'A', order: 'asc', hasHeader: false },
  } as never
  expect(lazyGateFailure(file.state(), op)?.reason).toContain('"Load all"')
  await file.load()
  expect(lazyGateFailure(file.state(), op)).toBeNull()
  const context = {
    ...{ runtime: file.runtime, workbook: file.book, state: file.state() },
    ...{ lazyWorkbookRef: { current: file.state() }, setMessage() {}, setPendingEdits() {} },
  }
  const plan = planFromOps([op], file.book, 'test')
  expect(await applyChangePlan(plan, context as never, { successMessage: null })).toMatchObject({
    ok: true,
  })
  await file.settle()
  const saved = await file.lines()
  expect(saved.map((text) => Number(text.split(',')[0]))).toEqual(numbers.map((_, at) => at + 1))
  await file.run('univer.command.undo')
  await file.settle()
  expectLines(await file.lines(), numbers.map(line))
})

it.each([
  ['sort', SortDialog, {}],
  ['cells', InsertDeleteCellsDialog, { mode: 'insert' }],
  ['subtotal', SubtotalDialog, {}],
] as const)(
  'the offer to load the workbook stays when the %s dialog closes',
  (kind, dialog, props) => {
    const offer = (): void => mounted.chrome.openDialog({ kind: 'full-load', tooLarge: false })
    const columns = () => [{ colIndex: 0, label: 'Region' }]
    const mounted = mountChromePart(dialog as Component<Record<string, unknown>>, props, {
      actions: {
        ...{ sortColumns: columns, pivotFields: columns, command: offer, applyCells: offer },
        createSubtotal: () => (offer(), null),
      },
    })
    mounted.chrome.openDialog({ kind, mode: 'insert' } as never)
    click(mounted.target.querySelector('.gladoffice-dialog-primary')!)
    expect(mounted.chrome.dialog?.kind).toBe('full-load')
    mounted.destroy()
  },
)

const SHEET = 'xl/worksheets/sheet1.xml'
const workbook = async (rules = '', change = (parts: Record<string, string>) => parts) => {
  const cells: Record<string, number | string> = {}
  for (const [at, number] of numbers.entries()) {
    cells[`A${at + 1}`] = number
    cells[`B${at + 1}`] = number + 40_000
    cells[`C${at + 1}`] = word(number)
    cells[`D${at + 1}`] = 1.5
    cells[`E${at + 1}`] = 7
  }
  const files = unzipSync(await formatBook(cells, rules))
  const texts = Object.fromEntries(Object.entries(files).map(([path, b]) => [path, strFromU8(b)]))
  const changed = Object.entries(change(texts)).map(([path, text]) => [path, strToU8(text)])
  return zipSync(Object.fromEntries(changed) as Record<string, Uint8Array>)
}

it('a large workbook without formulas is sorted after Load all, saved and saved again', async () => {
  const rules =
    '<conditionalFormatting sqref="A1:A9"><cfRule type="containsText" dxfId="0" priority="1" operator="containsText" text="x"><formula>NOT(ISERROR(SEARCH("x",A1)))</formula></cfRule></conditionalFormatting>' +
    '<dataValidations count="2"><dataValidation type="list" sqref="G1"><formula1>$C$1:$C$9</formula1></dataValidation><dataValidation type="list" sqref="H1"><formula1>"In-progress,Done"</formula1></dataValidation></dataValidations>'
  const file = await opened(await workbook(rules), 'book.xlsx')
  await file.load()
  expect(await file.sort(0)).toBe(true)
  await file.settle()
  const column = (bytes: Uint8Array) =>
    [...strFromU8(unzipSync(bytes)[SHEET]!).matchAll(/<c r="A\d+"[^>]*><v>(\d+)<\/v>/g)].map(
      ([, value]) => Number(value),
    )
  const sorted = numbers.map((_, at) => at + 1)
  expect(column(await file.save())).toEqual(sorted)
  file.grid.getRange('A1').setValue(0)
  await file.settle()
  expect(column(await file.save())).toEqual([0, ...sorted.slice(1)])
})

const formula = (parts: Record<string, string>) => ({
  ...parts,
  [SHEET]: parts[SHEET]!.replace('<c r="E1"><v>7</v>', '<c r="E1"><f>A1*2</f><v>7</v>'),
})
const name = (parts: Record<string, string>) => ({
  ...parts,
  'xl/workbook.xml': parts['xl/workbook.xml']!.replace(
    '</sheets>',
    '</sheets><definedNames><definedName name="Top">MAX(Sheet1!$A$1:$A$9)</definedName></definedNames>',
  ),
})
const rule =
  '<conditionalFormatting sqref="A1:A9"><cfRule type="expression" dxfId="0" priority="1"><formula>$A1&gt;5</formula></cfRule></conditionalFormatting>'
it.each([
  ['a formula', '', formula],
  ['a name that computes', '', name],
  ['a rule that computes', rule, undefined],
] as const)('a large workbook with %s is not sorted, and says why', async (_, rules, change) => {
  const file = await opened(await workbook(rules, change), 'book.xlsx')
  await file.load()
  expect(file.state().flags.preloadComplete).toBe(true)
  file.dialogs.length = 0
  expect(await file.sort(0)).toBe(false)
  expect(file.messages.at(-1)).toBe(t('appNeedFullLoadSort'))
  expect(file.dialogs).toEqual([])
  await file.settle()
})

it('Load all is not offered for a sort where formulas are known', async () => {
  const file = await opened(await workbook('', formula), 'book.xlsx')
  expect(await file.sort(0)).toBe(false)
  expect(file.messages.at(-1)).toBe(t('appNeedFullLoadSort'))
  expect(file.dialogs).toEqual([])
  await file.settle()
})
