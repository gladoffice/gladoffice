// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Filters: what a file's filter says beside the criteria the
// grid shows (date groups, top 10, colours, icons, hidden buttons, the sort) outlasts a change
// of another column's filter.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, afterEach, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { applyFilterCriteria } from '../src/renderer/univer-sync/filters'
import { applyRowProperties } from '../src/renderer/univer-sync/row-properties'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

const SHEET = 'xl/worksheets/sheet1.xml'
const DATES =
  '<filterColumn colId="0"><filters><dateGroupItem year="2026" month="5" dateTimeGrouping="month"/></filters></filterColumn>'
const TOP = '<filterColumn colId="2"><top10 val="3" filterVal="81"/></filterColumn>'
const SORT = '<sortState ref="A2:D10"><sortCondition ref="B2:B10"/></sortState>'
const values = (colId: number, value: number) =>
  `<filterColumn colId="${colId}"><filters><filter val="${value}"/></filters></filterColumn>`
const filter = (inside: string) => `<autoFilter ref="A1:D10">${inside}</autoFilter>`

/** The workbook with these rows (as Excel counts them) hidden. */
const hiding = (bytes: Uint8Array, ...rows: number[]) => {
  const files = unzipSync(bytes)
  const xml = strFromU8(files[SHEET]!).replace(/<row r="(\d+)"/g, (tag, row: string) =>
    rows.includes(Number(row)) ? `${tag} hidden="1"` : tag,
  )
  return zipSync({ ...files, [SHEET]: strToU8(xml) })
}
const open = async (inside: string, ...hidden: number[]) => {
  f = await editWorkbook(client, hiding(madeWorkbook(filter(inside)), ...hidden))
  const rows = hidden.map((row) => ({ row: row - 1, hidden: true }))
  applyRowProperties(f.runtime, f.worksheet, f.state, 'data', rows)
}
const only = (column: string, ...shown: number[]) =>
  applyFilterCriteria(f.worksheet, column, { values: shown.map(String) })
const saved = async () => {
  const { parts } = await f.saved()
  const xml = parts[SHEET]!
  return {
    filter: /<autoFilter\b(?:[^>]*\/>|.*?<\/autoFilter>)/.exec(xml)?.[0],
    hidden: Array.from(xml.matchAll(/<row r="(\d+)"[^>]*hidden="1"/g), ([, row]) => Number(row)),
  }
}

it('a date group, a top 10 and the sort stay when another column is filtered', async () => {
  await open(DATES + TOP + SORT)
  only('B', 21, 31)
  const { filter: xml, hidden } = await saved()
  expect(xml).toBe(
    filter(
      `${DATES}<filterColumn colId="1"><filters><filter val="21"/><filter val="31"/></filters></filterColumn>${TOP}${SORT}`,
    ),
  )
  expect(hidden).toEqual([4, 5, 6, 7, 8, 9, 10])
})

it('the rows a date group hides stay hidden in the file as on the screen', async () => {
  await open(DATES, 2, 3)
  only('B', 21, 41, 51)
  expect((await saved()).hidden).toEqual([2, 3, 6, 7, 8, 9, 10])
})

it('a criterion set on the column of a date group takes its place', async () => {
  await open(DATES + TOP)
  only('A', 20)
  expect((await saved()).filter).toBe(filter(values(0, 20) + TOP))
})

it('a filter taken off goes with all its criteria', async () => {
  await open(DATES + values(1, 21), 3, 4)
  f.worksheet.getFilter()!.remove()
  expect(await saved()).toMatchObject({ filter: undefined, hidden: [] })
})

it('a filter set over other cells starts without the old criteria', async () => {
  await open(DATES + TOP)
  f.worksheet.getFilter()!.remove()
  f.worksheet.getRange('B1:D8').createFilter()
  only('B', 21)
  expect((await saved()).filter).toBe(`<autoFilter ref="B1:D8">${values(0, 21)}</autoFilter>`)
})

it('kept criteria move with their columns', async () => {
  await open(DATES + TOP)
  f.worksheet.insertColumnsBefore(1, 1)
  only('A', 20)
  expect((await saved()).filter).toBe(
    `<autoFilter ref="A1:E10">${values(0, 20)}${TOP.replace('"2"', '"3"')}</autoFilter>`,
  )
})

it('a hidden button of a column stays hidden, filtered or not', async () => {
  await open('<filterColumn colId="0" hiddenButton="1"/><filterColumn colId="1" hiddenButton="1"/>')
  only('B', 21)
  expect((await saved()).filter).toBe(
    filter(
      '<filterColumn colId="0" hiddenButton="1"/><filterColumn colId="1" hiddenButton="1"><filters><filter val="21"/></filters></filterColumn>',
    ),
  )
})
