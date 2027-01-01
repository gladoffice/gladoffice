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
import { fileFormulaAt } from '../src/renderer/file-cells'
import { t } from '../src/renderer/i18n/locale'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import { lazyGateFailure } from '../src/renderer/plan-operations/gates'
import { preloadEntireWorkbook } from '../src/renderer/univer-sync'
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
  const start = performance.now()
  for (let row = 0; row < ROWS; row++) fileFormulaAt(file.state(), file.ids.subUnitId, row, 0)
  expect(performance.now() - start).toBeLessThan(2000)
})

it('cells of a large CSV are dragged, inserted and deleted, and rows moved, after Load all', async () => {
  const file = await openedCsv()
  const area = (startRow: number, endRow: number, startColumn: number, endColumn: number) => ({
    ...{ startRow, endRow, startColumn, endColumn },
  })
  // what was cut before the load stays cut
  file.grid.setActiveRange(file.grid.getRange('D1:E1'))
  await file.clipboard.cut!()
  file.grid.setActiveRange(file.grid.getRange('D2'))
  const cache = file.clipboard.copyContentCache!() as unknown as { getLastCopyId(): string }
  expect(await file.clipboard.pasteByCopyId!(cache.getLastCopyId())).toBe(true)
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
  // an emptied field keeps its quotes
  fields[4]![2] = '""'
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
  const loaded = () =>
    vi.waitFor(() => expect(file.state().flags).toMatchObject({ preloadRunning: false }), 30_000)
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
  await loaded()
  await file.settle()
  expectLines(await file.lines(), lines)
  expect(await file.sort(0)).toBe(true)
  await file.run('univer.command.undo')
  await file.run('univer.command.redo')
  await file.run('univer.command.undo')
  await file.settle()
  expectLines(await file.lines(), lines)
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
    '<dataValidations count="1"><dataValidation type="list" sqref="G1"><formula1>$C$1:$C$9</formula1></dataValidation></dataValidations>'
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
