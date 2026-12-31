// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Hidden rows without an element
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { keepSizes } from '../src/renderer/workbook-visuals/install'
import { keptSizes } from '../src/renderer/visual-state'
import { madeWorkbook } from './helpers/edit-workbook'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

const PART = 'xl/worksheets/sheet1.xml'
/** Data in A1:D10; `head` goes before the rows, `rows` after them. */
const book = (head: string, rows = '') => {
  const files = unzipSync(madeWorkbook())
  const xml = strFromU8(files[PART]!).replace('<sheetData>', `${head}<sheetData>`)
  files[PART] = strToU8(xml.replace('</sheetData>', `${rows}</sheetData>`))
  return zipSync(files)
}

type Live = Awaited<ReturnType<typeof liveWorkbook>>
/** The hidden lines of a sheet as `first-last`, numbered from 1. */
function hidden(live: Live, axis: 'row' | 'column' = 'row', name = 'Data') {
  const sheet = live.sheet(name).getSheet()
  const [count, shown] =
    axis === 'row'
      ? [sheet.getRowCount(), (line: number) => sheet.getRowVisible(line)]
      : [sheet.getColumnCount(), (line: number) => sheet.getColVisible(line)]
  const runs: [number, number][] = []
  for (let line = 0; line < count; line += 1) {
    if (shown(line)) continue
    if (runs.at(-1)?.[1] === line) runs.at(-1)![1] = line + 1
    else runs.push([line + 1, line + 1])
  }
  return runs.map((run) => run.join('-')).join(' ')
}
const grow = async (live: Live, rowCount: number, columnCount: number, name = 'Data') => {
  const at = live.at(name)
  await live.run('sheet.mutation.set-worksheet-row-count', { ...at, rowCount })
  await live.run('sheet.mutation.set-worksheet-column-count', { ...at, columnCount })
}
const ZERO = '<sheetFormatPr defaultRowHeight="15" zeroHeight="1"/>'

it('empty rows beyond the declared dimension keep their visibility and height', async () => {
  const rows =
    '<row r="501" hidden="1"/><row r="1200" ht="30" customHeight="1"/><row r="1201" hidden="1"/>'
  const live = await liveWorkbook(book('<dimension ref="A1:T500"/>', rows))
  expect(hidden(live)).toBe('501-501 1201-1201')
  expect(live.sheet('Data').getRowHeight(1199)).toBe(40)
}, 60_000)

const trusted = (tail = '') =>
  book('<dimension ref="A1:CV100"/>', '<row r="1201" hidden="1"/>' + tail)

it('a hidden row below a trusted dimension keeps formulas live', async () => {
  const live = await liveWorkbook(trusted())
  expect(live.state().formulaMode).toBe(true)
  expect(hidden(live)).toBe('1201-1201')
}, 60_000)

it('a final height marker leaves the grid and earlier hidden rows unchanged', async () => {
  const live = await liveWorkbook(trusted('<row r="1048576" ht="12.8"/>'))
  expect(live.sheet('Data').getSheet().getRowCount()).toBe(1201)
  expect(live.state().formulaMode).toBe(true)
  expect(hidden(live)).toBe('1201-1201')
}, 60_000)

it('a sheet that hides the rows it does not name keeps them hidden', async () => {
  // a dimension of 10,000 cells is taken at its word on other sheets
  const live = await liveWorkbook(book(`<dimension ref="A1:J1000"/>${ZERO}`))
  expect(live.state().file.sheets[0]!.hiddenRowRuns).toEqual([{ startRow: 10, endRow: 1_048_575 }])
  expect(hidden(live)).toBe('11-1000')

  const anchor = { fromRow: 8, toRow: 20, fromColumn: 0, toColumn: 2, editAs: 'oneCell' }
  const offsets = { fromRowOffset: 0, toRowOffset: 0, fromColumnOffset: 0, toColumnOffset: 0 }
  const picture = { anchor: { ...anchor, ...offsets, explicitTo: true } }
  keepSizes(live.sheet('Data'), [picture] as never, () => true)
  expect(keptSizes.get(picture.anchor)!.height).toBe(2 * live.sheet('Data').getRowHeight(0))

  await grow(live, 1400, 26)
  expect(hidden(live)).toBe('11-1400')
  const ranges = [{ startRow: 10, endRow: 11, startColumn: 0, endColumn: 25 }]
  await live.run('sheet.command.set-specific-rows-visible', { ...live.at('Data'), ranges })
  expect(hidden(live)).toBe('13-1400')
  await live.run('univer.command.undo')
  expect(hidden(live)).toBe('11-1400')
  await live.run('univer.command.redo')

  live.sheet('Data').insertRows(4, 1)
  await grow(live, 1600, 26)
  expect(hidden(live)).toBe('14-1600')
  live.sheet('Data').getRange('A30').setValue(5)
  const again = await liveWorkbook(await live.save())
  expect(hidden(again)).toBe('14-1001')
  expect(again.cell('Data', 'A30')).toBe(5)
}, 60_000)

it('rows a paste adds past the end of the grid are hidden as the rows below, there and in the save', async () => {
  const live = await liveWorkbook(book(ZERO))
  live.sheet('Data').getRange('A1').activate()
  const cells = Array.from({ length: 1010 }, (_, n) => `<tr><td>${n + 1}</td></tr>`).join('')
  await live.clipboard.legacyPaste!(`<table>${cells}</table>`, '')
  expect(hidden(live)).toBe('11-1010')
  await live.run('univer.command.undo')
  expect(hidden(live)).toBe('11-1000')
  expect(live.state().editJournal.structuralOps.size).toBe(0)
  await live.run('univer.command.redo')
  expect(hidden(live)).toBe('11-1010')
  const again = await liveWorkbook(await live.save())
  expect(hidden(again)).toMatch(/^11-\d+$/)
  expect(again.cell('Data', 'A1010')).toBe(1010)
}, 60_000)

it('Undo and Redo of a paste past the end of the grid leave no empty cells below it in the save', async () => {
  const live = await liveWorkbook(book(''))
  const past = async () => {
    const xml = strFromU8(unzipSync(await live.save())[PART]!)
    const rows = [...xml.matchAll(/<row [^>]*?\br="(\d+)"/g)].map(([, row]) => Number(row))
    return rows.filter((row) => row > 1000)
  }
  live.sheet('Data').getRange('A1').activate()
  const row = `<tr>${'<td>1</td>'.repeat(30)}</tr>`
  await live.clipboard.legacyPaste!(`<table>${row.repeat(1003)}</table>`, '')
  await live.run('univer.command.undo')
  expect(await past()).toEqual([])
  expect(live.state().editJournal.structuralOps.size).toBe(0)
  const wide = [...(live.state().editJournal.cells.get(live.at('Data').subUnitId)?.values() ?? [])]
  expect(wide.filter(({ column }) => column >= 26)).toEqual([])
  await live.run('univer.command.redo')
  expect(await past()).toEqual([1001, 1002, 1003])
}, 60_000)

it('a row inserted below the last row of the grid is shown, there and in the save', async () => {
  const live = await liveWorkbook(book(ZERO))
  live.sheet('Data').insertRowsAfter(999, 1)
  expect(hidden(live)).toBe('11-1000')
  await live.run('univer.command.undo')
  await live.run('univer.command.redo')
  expect(hidden(live)).toBe('11-1000')
  live.sheet('Data').getRange('A1001').setValue(7)
  const again = await liveWorkbook(await live.save())
  expect(hidden(again)).toMatch(/^11-1000( 1002-\d+)?$/)
  expect(again.cell('Data', 'A1001')).toBe(7)
}, 60_000)

it('a copied sheet hides the rows its grid grows by as its source does', async () => {
  const live = await liveWorkbook(book(ZERO))
  await live.run('sheet.command.copy-sheet', live.at('Data'))
  const copy = live.runtime.univerAPI.getActiveWorkbook()!.getSheets()[1]!.getSheetName()
  await grow(live, 1200, 26, copy)
  expect(hidden(live, 'row', copy)).toBe('11-1200')
}, 60_000)

it('hidden rows with an element, and hidden columns past the grid, stay hidden', async () => {
  const cols = '<cols><col min="5" max="16384" width="0" hidden="1" customWidth="1"/></cols>'
  const rows = Array.from({ length: 30 }, (_, n) => `<row r="${n + 11}" hidden="1"/>`).join('')
  const bytes = book(cols, rows)
  const live = await liveWorkbook(bytes)
  expect(hidden(live, 'column')).toBe('5-26')
  await grow(live, 1400, 78)
  expect(hidden(live)).toBe('11-40')
  expect(hidden(live, 'column')).toBe('5-78')
  live.sheet('Data').getRange('A1').setValue(5)
  const saved = strFromU8(unzipSync(await live.save())[PART]!)
  expect(saved).toContain(cols)
  expect(saved).toContain(rows)
}, 60_000)
