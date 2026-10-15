// SPDX-License-Identifier: Apache-2.0
import { afterAll, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { planCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-core'
import { applyBrowserPlan, browserEntrySource } from '../src/web/archive-source'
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
        path === name ? Promise.resolve(projectedXml(parts)) : source.readText(path),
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

it('streamed prefixed worksheets retain namespace bindings for skipped rows', async () => {
  const entries = unzipSync(new Uint8Array(await blankXlsxBuffer('Data')))
  const name = 'xl/worksheets/sheet1.xml'
  entries[name] = strToU8(
    '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:dimension ref="A1:A2"/><x:sheetData><x:row r="1"><x:c r="A1"><x:v>1</x:v></x:c></x:row><x:row r="2"><x:c r="A2"><x:v>2</x:v></x:c></x:row></x:sheetData></x:worksheet>',
  )
  const bytes = zipSync(entries)
  const archive = await engine.archive()
  const parts = await archive.readSheetRows(bytes, name, [1])
  const source = await browserEntrySource(archive, bytes)
  const plan = await planCellEditsToXlsx(
    {
      ...source,
      readText: (path) =>
        path === name ? Promise.resolve(projectedXml(parts)) : source.readText(path),
    },
    [{ sheetName: 'Data', row: 0, column: 0, writeValue: true, cell: { value: 42 } }],
  )
  const saved = await applyBrowserPlan(
    archive,
    bytes,
    finishStreamingPlan(plan, new Map([[name, parts]])),
  )
  const xml = strFromU8(unzipSync(saved)[name]!)
  expect(xml).toContain('xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')
  expect(xml).toContain('<x:row r="2"><x:c r="A2"><x:v>2</x:v></x:c></x:row>')
  expect(xml).toContain('<v>42</v>')
})
