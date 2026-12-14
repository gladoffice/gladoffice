// SPDX-License-Identifier: Apache-2.0
// A range of cells naming one long shared string crosses the worker boundary with the
// text once (docs/spec/editors/spreadsheet.md, Engine): a crafted workbook of 30,000 cells
// naming one 32,767-character string used to send about a billion characters per read.
import { afterAll, expect, it } from 'vitest'
import JSZip from 'jszip'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { nodeWorker } from './helpers/node-worker'

const ROWS = 30_000
const LONG = 'a'.repeat(32_767)
const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 120_000 })
afterAll(() => client.dispose())

async function workbook(): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
  )
  zip.file(
    '_rels/.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  )
  zip.file(
    'xl/workbook.xml',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
  )
  zip.file(
    'xl/sharedStrings.xml',
    `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${ROWS}" uniqueCount="1"><si><r><rPr><b/></rPr><t>${LONG.slice(0, 10)}</t></r><r><t>${LONG.slice(10)}</t></r></si></sst>`,
  )
  let rows = ''
  for (let row = 1; row <= ROWS; row++)
    rows += `<row r="${row}"><c r="A${row}" t="s"><v>0</v></c></row>`
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`,
  )
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

interface Range {
  indexingComplete: boolean
  cells: Array<{ row: number; value: unknown; rich?: unknown[] }>
}

it('a large range of one long shared string reads within a memory and time bound', async () => {
  const opened = await client.open<{ sessionId: string; sheets: Array<{ id: string }> }>(
    await workbook(),
    'long.xlsx',
    'en',
  )
  const range = { startRow: 0, endRow: ROWS - 1, startColumn: 0, endColumn: 0 }
  const read = () =>
    client.readRange<Range>({ sessionId: opened.sessionId, sheetId: opened.sheets[0]!.id, range })
  // the first read indexes the sheet
  let result = await read()
  while (!result.indexingComplete) result = await read()
  const rss = process.memoryUsage().rss
  const started = performance.now()
  result = await read()
  const grew = process.memoryUsage().rss - rss
  // Hang guard: the memory bound below is the check; a gigabyte copied takes far longer
  expect(performance.now() - started).toBeLessThan(10_000)
  // the whole text sent per cell would be about a gigabyte
  expect(grew).toBeLessThan(300 * 1024 * 1024)
  expect(result.cells).toHaveLength(ROWS)
  expect(result.cells[0]!.value).toBe(LONG)
  expect(result.cells[ROWS - 1]!.value).toBe(LONG)
  // one run list, shared by every cell
  expect(result.cells[0]!.rich).toHaveLength(2)
  expect(result.cells[ROWS - 1]!.rich).toBe(result.cells[0]!.rich)
  await client.close(opened.sessionId)
}, 300_000)
