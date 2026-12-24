// SPDX-License-Identifier: Apache-2.0
import { afterAll, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { planCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { applyBrowserPlan, browserEntrySource, firstCellInside } from '../src/web/archive-source'
import { NonCanonicalPart } from '@gladoffice/xlsx-gateway/gateway/canonical-xml'
import { FormulaResultsError } from '@gladoffice/xlsx-gateway/gateway/formula-results'
import { finishStreamingPlan, projectedXml } from '../src/web/streaming-save'
import { XlsxTestEngine } from './xlsx-wasm-engine'

const engine = new XlsxTestEngine()
afterAll(() => engine.stop())

it('streamed cell edits keep skipped rows and shared formula followers', async () => {
  const entries = unzipSync(new Uint8Array(await blankXlsxBuffer('Data')))
  const name = 'xl/worksheets/sheet1.xml'
  const untouched =
    '<row r="4" customHeight="1" ht="27"><c r="A4" t="inlineStr"><is><t>untouched café 中文</t></is></c></row>'
  entries[name] = strToU8(
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row><c><f t="shared" si="0" ref="A1:A2">B1*2</f><v>4</v></c><c><v>2</v></c></row>' +
      '<row><c><f t="shared" si="0"/><v>6</v></c><c><v>3</v></c></row>' +
      untouched +
      '<row r="7"><c r="C7" t="inlineStr"><is><t>tail</t></is></c></row>' +
      '</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>',
  )
  const bytes = zipSync(entries)
  const archive = await engine.archive()
  const parts = await archive.readSheetRows(bytes, name, [1, 3, 7])
  expect(parts.rows.map((row) => row.row)).toEqual([1, 2, 3, 7])
  const source = await browserEntrySource(archive, bytes)
  const plan = await planCellEditsToXlsx(
    {
      ...source,
      readText: (path) =>
        path === name ? Promise.resolve(projectedXml(parts, name)) : source.readText(path),
    },
    [
      {
        sheetName: 'Data',
        row: 0,
        column: 0,
        writeValue: true,
        cell: { value: 'édité 中文' },
        style: { bold: true },
      },
      { sheetName: 'Data', row: 2, column: 0, writeValue: true, cell: { value: 'inserted' } },
      { sheetName: 'Data', row: 6, column: 2, writeValue: true, cell: { value: null } },
    ],
  )
  const saved = await applyBrowserPlan(
    archive,
    bytes,
    finishStreamingPlan(plan, new Map([[name, parts]])),
  )
  const after = unzipSync(saved)
  const xml = strFromU8(after[name]!)
  expect(xml).toContain('<dimension ref="A1:C7"/>')
  expect(xml).toContain(untouched)
  expect(xml).toContain('édité 中文')
  expect(xml).toContain('<f>B2*2</f>')
  expect(xml).toContain('r="A3"')
  expect(xml).toContain('inserted')
  expect(xml).not.toContain('tail')
  expect(xml).toContain('<pageMargins left="0.7"')
  expect(after['xl/sharedStrings.xml']).toEqual(entries['xl/sharedStrings.xml'])
})

// docs/spec/editors/spreadsheet.md, Canonical parts, or no save (round 12): a large
// worksheet goes through the same canonical reader as a whole one
it('a streamed worksheet with SpreadsheetML on a prefix refuses the save, naming it', async () => {
  const entries = unzipSync(new Uint8Array(await blankXlsxBuffer('Data')))
  const name = 'xl/worksheets/sheet1.xml'
  entries[name] = strToU8(
    '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:dimension ref="A1:A2"/><x:sheetData><x:row r="1"><x:c r="A1"><x:v>1</x:v></x:c></x:row><x:row r="2"><x:c r="A2"><x:v>2</x:v></x:c></x:row></x:sheetData></x:worksheet>',
  )
  const bytes = zipSync(entries)
  const archive = await engine.archive()
  const parts = await archive.readSheetRows(bytes, name, [1])
  expect(() => projectedXml(parts, name)).toThrow(NonCanonicalPart)
  expect(() => projectedXml(parts, name)).toThrow(/can't safely rewrite.*sheet1\.xml/)
})

// Codex review 13: on a worksheet too large to read whole, a value written inside an array
// formula's range (anchor or a cell it fills) refuses; a value elsewhere, or formatting, saves
it('a value edit inside an array formula on a large worksheet refuses; one outside saves', async () => {
  const entries = unzipSync(new Uint8Array(await blankXlsxBuffer('Data')))
  const name = 'xl/worksheets/sheet1.xml'
  entries[name] = strToU8(
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="1"><c r="A1"><f t="arr&#97;y" ref="A1:A3">ROW(1:3)</f><v>1</v></c></row>' +
      '<row r="2"><c r="A2"><v>2</v></c></row><row r="3"><c r="A3"><v>3</v></c></row>' +
      // past the size of the small parts, so only the worksheet counts as large below
      Array.from(
        { length: 200 },
        (_, i) => `<row r="${i + 10}"><c r="B${i + 10}"><v>${i}</v></c></row>`,
      ).join('') +
      '</sheetData></worksheet>',
  )
  const archive = await engine.archive()
  const bytes = zipSync(entries)
  const source = await browserEntrySource(archive, bytes, 4096)
  const prepare = (cells: { row: number; column: number }[]) =>
    source.prepareRows!(
      new Map([['Data', cells.map((cell) => cell.row + 1)]]),
      new Map([['Data', cells]]),
    )
  for (const cell of [
    { row: 0, column: 0 },
    { row: 2, column: 0 },
  ]) {
    await expect(prepare([cell])).rejects.toThrow(FormulaResultsError)
    await expect(prepare([cell])).rejects.toThrow(/sheet1\.xml.*inside an array formula/)
  }
  await expect(prepare([{ row: 3, column: 0 }])).resolves.toBeUndefined()
  await expect(source.prepareRows!(new Map([['Data', [2]]]), new Map())).resolves.toBeUndefined()
  // one outside: saved, and the reopened file has it next to the array kept whole
  await prepare([{ row: 1, column: 1 }])
  const plan = await planCellEditsToXlsx(source, [
    { sheetName: 'Data', row: 1, column: 1, writeValue: true, cell: { value: 99 } },
  ])
  const saved = unzipSync(await applyBrowserPlan(archive, bytes, source.finishPlan!(plan)))
  const xml = strFromU8(saved[name]!)
  expect(xml).toMatch(/<c r="B2"[^>]*><v>99<\/v><\/c>/)
  expect(xml).toContain('ref="A1:A3"')
})

// Codex review 14: one sweep, not ranges times cells
it('firstCellInside finds the first edited cell inside a range', () => {
  const ranges = [
    { top: 0, bottom: 2, left: 0, right: 0 },
    { top: 10, bottom: 20, left: 3, right: 5 },
  ]
  expect(firstCellInside([{ row: 1, column: 1 }], ranges)).toBeUndefined()
  expect(firstCellInside([{ row: 21, column: 4 }], ranges)).toBeUndefined()
  expect(
    firstCellInside(
      [
        { row: 15, column: 5 },
        { row: 2, column: 0 },
      ],
      ranges,
    ),
  ).toEqual({ row: 2, column: 0 })
  // a thousand tall arrays and a hundred thousand cells pasted beside them
  const tall = Array.from({ length: 1000 }, (_, i) => ({
    top: 0,
    bottom: 99_999,
    left: i * 2,
    right: i * 2,
  }))
  const pasted = Array.from({ length: 100_000 }, (_, row) => ({ row, column: 2001 }))
  const started = performance.now()
  expect(firstCellInside(pasted, tall)).toBeUndefined()
  // Hang guard: indexed, milliseconds; every cell against every array is 10^8 tests
  expect(performance.now() - started).toBeLessThan(2000)
})
