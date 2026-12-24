// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { afterEach, expect, it } from 'vitest'
import {
  applyCellEditsToXlsx,
  readBasicWorkbook,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import {
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { toSaveEdits } from '../src/renderer/edit-journal'
import { journalSuppression } from '../src/renderer/univer-state'
import { value, workbookFixture } from './shared-agent-fixture'

const books: ReturnType<typeof workbookFixture>[] = []
afterEach(() => books.splice(0).forEach((book) => book.dispose()))

async function openChartWorkbook() {
  const source = await readFile(new URL('./fixtures/chart-sheet.xlsx', import.meta.url))
  const imported = await readBasicWorkbook(source)
  const book = workbookFixture()
  books.push(book)
  journalSuppression.active = true
  try {
    for (const [index, id] of ['data', 'total'].entries()) {
      const input = imported.snapshot.sheets[index]!
      const sheet = book.workbook.getSheetBySheetId(id)!
      sheet.setName(input.name)
      sheet.getRange('A1:B1').clearContent()
      for (const [address, cell] of Object.entries(input.cells)) {
        const content = cell.formula ?? cell.value
        if (content !== null && content !== undefined) sheet.getRange(address).setValue(content)
      }
      book.state.file.sheets[index]!.name = input.name
      book.state.file.sheets[index]!.chartSheet = input.name === 'Chart1'
    }
  } finally {
    journalSuppression.active = false
  }
  return { book, source }
}

async function savedChartWorkbook(book: ReturnType<typeof workbookFixture>, source: Buffer) {
  const saved = await applyCellEditsToXlsx(
    source,
    toSaveEdits(book.state.editJournal).map((edit) => ({
      sheetName: book.state.file.sheets.find((sheet) => sheet.id === edit.sheetId)!.name,
      row: edit.row,
      column: edit.column,
      writeValue: edit.writeValue,
      cell: { value: edit.value, formula: edit.formula },
      style: edit.style,
    })),
  )
  const input = await JSZip.loadAsync(source)
  const output = await JSZip.loadAsync(saved.buffer)
  for (const path of [
    'xl/chartsheets/sheet1.xml',
    'xl/chartsheets/_rels/sheet1.xml.rels',
    'xl/drawings/drawing1.xml',
    'xl/drawings/_rels/drawing1.xml.rels',
  ]) {
    expect(await output.file(path)!.async('string')).toBe(await input.file(path)!.async('string'))
  }
  const data = (await readBasicWorkbook(saved.buffer)).snapshot.sheets.find(
    (sheet) => sheet.name === 'Data',
  )!
  // the chart's copy of A1 (8 in the file) says what A1 says now (spreadsheet.md, Copies of cells)
  const chart = (zip: JSZip) => zip.file('xl/charts/chart1.xml')!.async('string')
  const copy = `<c:v>${data.cells.A1?.value}</c:v>`
  expect(await chart(output)).toBe((await chart(input)).replace('<c:v>8</c:v>', copy))
  return data
}

it('refuses AI chart-sheet duplication and preserves chart parts when saving worksheet edits', async () => {
  const { book, source } = await openChartWorkbook()
  await book.begin()
  const result = value(
    await book.execute({
      summary: 'Copy chart',
      operations: [{ op: 'duplicate_sheet', sheetId: 'data', name: 'Chart copy' }],
    }),
  )
  expect(result.isError).toBe(true)
  expect(result.mutated).not.toBe(true)
  expect(book.workbook.getSheets().map((sheet) => sheet.getSheetName())).toEqual(['Chart1', 'Data'])
  expect(book.state.editJournal.sheets.added.size).toBe(0)
  const edit = value(
    await book.execute({
      summary: 'Update data',
      operations: [{ op: 'set_cell', sheetId: 'total', address: 'A1', value: 11 }],
    }),
  )
  expect(edit.isError).not.toBe(true)
  expect((await savedChartWorkbook(book, source)).cells.A1?.value).toBe(11)
})

it('refuses unsupported chart-sheet copies before emitting an XLSX', async () => {
  const source = await readFile(new URL('./fixtures/chart-sheet.xlsx', import.meta.url))
  await expect(
    planCellEditsToXlsx(await createBufferEntrySource(source), [], [], [], {
      renames: [],
      additions: [{ name: 'Chart copy', sourceSheetName: 'Chart1' }],
      removals: [],
      order: ['Chart1', 'Data', 'Chart copy'],
    }),
  ).rejects.toThrow('chart sheet')
})

it('refuses AI chart-sheet cell writes without blocking save or undo of worksheet edits', async () => {
  const { book, source } = await openChartWorkbook()
  await book.begin()
  const result = value(
    await book.execute({
      summary: 'Write chart cell',
      operations: [{ op: 'set_cell', sheetId: 'data', address: 'B1', value: 777 }],
    }),
  )
  expect(result.isError).toBe(true)
  expect(result.mutated).not.toBe(true)
  expect(book.workbook.getSheetBySheetId('data')!.getRange('B1').getValue()).toBeFalsy()
  expect(book.state.editJournal.cells.has('data')).toBe(false)
  const edit = value(
    await book.execute({
      summary: 'Update data',
      operations: [{ op: 'set_cell', sheetId: 'total', address: 'A1', value: 11 }],
    }),
  )
  expect(edit.isError).not.toBe(true)
  await book.end()
  expect((await savedChartWorkbook(book, source)).cells.A1?.value).toBe(11)
  expect(await book.undo()).toBe('undone')
  expect((await savedChartWorkbook(book, source)).cells.A1?.value).toBe(8)
})
