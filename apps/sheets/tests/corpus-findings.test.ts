// SPDX-License-Identifier: Apache-2.0
// Minimal cases for what the workbook corpus sweep (corpus-roundtrip.test.ts) found, each
// through the real WebAssembly engine the way the browser opens such a file
// (src/web/bridge.ts, importable).
import { Worker as NodeWorker } from 'node:worker_threads'
import { afterAll, describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { MAX_ENTRY_BYTES, XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import {
  blankXlsxBuffer,
  csvToXlsxBufferForOpen,
  decodeCsvBuffer,
} from '@gladoffice/xlsx-gateway/glad/csv-import'
import { workbookFileSchema, type WorkbookFile } from '../src/shared/desktop-api'
import { workbookMetadata } from '../src/web/bridge'
import { save, saveRequest } from './helpers/browser-save'
import { withTable } from './helpers/table-workbook'

let peakWasmBytes = 0

function nodeWorker(): Worker {
  const thread = new NodeWorker(new URL('./helpers/xlsx-node-worker.mjs', import.meta.url))
  const listeners: Array<(event: unknown) => void> = []
  thread.on('message', (data) => {
    peakWasmBytes = Math.max(peakWasmBytes, data.wasmBytes ?? 0)
    listeners.forEach((fn) => fn({ data }))
  })
  return {
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      if (type === 'message') listeners.push(fn)
    },
    postMessage: (message: unknown) => thread.postMessage(message),
    terminate: () => void thread.terminate(),
  } as unknown as Worker
}

const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
afterAll(() => client.dispose())

describe('workbook corpus findings', () => {
  // the reader gives a table's filter, which the strict schema of the open did not know
  it('a workbook with a filtered table opens', async () => {
    const files = unzipSync(withTable())
    const part = 'xl/tables/table1.xml'
    const bytes = zipSync({
      ...files,
      [part]: strToU8(
        strFromU8(files[part]!).replace(
          '<autoFilter ref="A1:B10"/>',
          () =>
            '<autoFilter ref="A1:B10"><filterColumn colId="0"><filters><filter val="20"/></filters></filterColumn></autoFilter>',
        ),
      ),
    })
    const name = 'filtered.xlsx'
    const raw = await client.open<Record<string, unknown>>(bytes, name)
    const meta = await workbookMetadata(raw, { id: name, name, bytes })
    expect(meta.sheets[0]!.tables[0]!.filterColumns).toEqual([{ colId: 0, values: ['20'] }])
    expect(meta.sheets[0]!.valueRowCount).toBe(10)
    await client.close(meta.sessionId)
  })

  // The owner's 9–14 MB ip-to-country CSVs (well under Excel's row limit) did not open:
  // the CSV import wrote every text cell as an inline string, so the worksheet part grew
  // past the engine's 64 MiB per-part limit ("An archive entry exceeds the browser's
  // 64 MiB limit"). Text cells now go to a shared strings table.
  it('a 9 MB CSV opens in Sheets', { timeout: 120_000 }, async () => {
    // the shape of those files: quoted IP ranges and country codes and names
    const countries = ['AU","AUS","Australia', 'CN","CHN","China', 'FR","FRA","France']
    const lines: string[] = []
    for (let i = 0; i < 230_000; i++)
      lines.push(`"${16777216 + i * 256}","${16777471 + i * 256}","${countries[i % 3]}"`)
    const csv = lines.join('\r\n')
    expect(csv.length).toBeGreaterThan(9_000_000)
    const { buffer } = await csvToXlsxBufferForOpen(csv, 'ip-to-country')
    const meta = await client.open<{
      sessionId: string
      sheets: Array<{ id: string; rowCount: number; columnCount: number }>
    }>(new Uint8Array(buffer), 'book.xlsx')
    const sheet = meta.sheets[0]!
    expect([sheet.rowCount, sheet.columnCount]).toEqual([230_000, 5])
    const last = await client.readRange<{ cells: Array<{ column: number; value: unknown }> }>({
      sessionId: meta.sessionId,
      sheetId: sheet.id,
      range: { startRow: 229_999, endRow: 229_999, startColumn: 0, endColumn: 4 },
    })
    expect(last.cells.map((cell) => cell.value)).toEqual([
      16777216 + 229_999 * 256,
      16777471 + 229_999 * 256,
      'CN',
      'CHN',
      'China',
    ])
    await client.close(meta.sessionId)
  })

  // From about 15 MB the converted sheet still broke the 64 MiB part limit (a 43 MB,
  // 1,000,000-row CSV made 181 MB of sheet XML). The engine builds the sheet from the
  // text itself, as the bridge opens a CSV (editors/spreadsheet.md, Large CSVs).
  // hang guard: about 90 s alone, past 180 s with the full suite at load 10–30
  it("a 40 MB CSV saves edits and reopens at Excel's row limit", { timeout: 600_000 }, async () => {
    const rows = 1_048_576
    const countries = ['AU","AUS","Australia', 'CN","CHN","China', 'FR","FRA","France']
    const lines: string[] = []
    for (let i = 0; i < rows; i++)
      lines.push(`"${16777216 + i * 256}","${16777471 + i * 256}","${countries[i % 3]}"`)
    const bytes = new TextEncoder().encode(lines.join('\r\n'))
    lines.length = 0
    expect(bytes.length).toBeGreaterThan(40_000_000)
    let peakRss = process.memoryUsage().rss
    const sample = setInterval(() => {
      peakRss = Math.max(peakRss, process.memoryUsage().rss)
    }, 10)
    const started = performance.now()
    let elapsed = 0
    try {
      const opened = await client.openCsv<Record<string, unknown>>(
        new TextEncoder().encode(decodeCsvBuffer(bytes)),
        new Uint8Array(await blankXlsxBuffer('ip-to-country')),
        'ip-to-country.xlsx',
      )
      elapsed = performance.now() - started
      // the bridge's own check of the engine's result
      const meta: WorkbookFile = await workbookMetadata(opened.metadata, {
        id: 'ip',
        name: 'ip-to-country.xlsx',
        bytes: opened.bytes,
      })
      const sheet = meta.sheets[0]!
      expect([sheet.name, sheet.rowCount, sheet.columnCount]).toEqual(['ip-to-country', rows, 5])
      expect([opened.truncatedRows, opened.truncatedColumns]).toEqual([0, false])
      // The worksheet is larger than one safe allocation.
      expect(sheet.sourceXmlBytes).toBeGreaterThan(MAX_ENTRY_BYTES)
      const last = await client.readRange<{ cells: Array<{ value: unknown }> }>({
        sessionId: meta.sessionId,
        sheetId: sheet.id,
        range: { startRow: rows - 1, endRow: rows - 1, startColumn: 0, endColumn: 4 },
      })
      expect(last.cells.map((cell) => cell.value)).toEqual([
        16777216 + (rows - 1) * 256,
        16777471 + (rows - 1) * 256,
        'AU',
        'AUS',
        'Australia',
      ])
      const saveStarted = performance.now()
      const edits = [0, rows - 1].map((row) => ({
        sheetId: sheet.id,
        row,
        column: 1,
        writeValue: true,
        value: `edited ${row}`,
      }))
      const { saved } = await save(client, opened.bytes, meta, saveRequest(meta.sessionId, edits))
      const saveMs = performance.now() - saveStarted
      await client.close(meta.sessionId)
      const reopenStarted = performance.now()
      const reopened = await client.open<WorkbookFile>(saved, 'edited.xlsx')
      for (const row of [0, rows - 1]) {
        const result = await client.readRange<{ cells: Array<{ value: unknown }> }>({
          sessionId: reopened.sessionId,
          sheetId: reopened.sheets[0]!.id,
          range: { startRow: row, endRow: row, startColumn: 0, endColumn: 4 },
        })
        expect(result.cells.map((cell) => cell.value)).toEqual([
          16777216 + row * 256,
          `edited ${row}`,
          'AU',
          'AUS',
          'Australia',
        ])
      }
      console.info(
        `large CSV: ${bytes.length} input bytes, ${sheet.sourceXmlBytes} sheet XML bytes, ${saved.length} saved bytes`,
      )
      console.info(
        `large CSV: open ${elapsed.toFixed(0)} ms, save ${saveMs.toFixed(0)} ms, reopen/read ${(performance.now() - reopenStarted).toFixed(0)} ms`,
      )
      await client.close(reopened.sessionId)
    } finally {
      clearInterval(sample)
      console.info(
        `large CSV: open ${elapsed.toFixed(0)} ms, peak RSS ${(peakRss / 2 ** 20).toFixed(0)} MiB, WASM ${(peakWasmBytes / 2 ** 20).toFixed(0)} MiB`,
      )
    }
  })

  it('a CSV the engine built saves an edit and reopens', async () => {
    const opened = await client.openCsv<Record<string, unknown>>(
      new TextEncoder().encode('Item,Qty\n"A, large",007\nB,42\n'),
      new Uint8Array(await blankXlsxBuffer('prices')),
      'prices.xlsx',
    )
    const meta = await workbookMetadata(opened.metadata, {
      id: 'prices',
      name: 'prices.xlsx',
      bytes: opened.bytes,
    })
    const sheetId = meta.sheets[0]!.id
    const edit = { sheetId, row: 2, column: 1, writeValue: true, value: 'x' }
    const { saved } = await save(client, opened.bytes, meta, saveRequest(meta.sessionId, [edit]))
    await client.close(meta.sessionId)
    const reopened = await client.open<{ sessionId: string; sheets: Array<{ id: string }> }>(
      saved,
      'prices.xlsx',
    )
    const cells = await client.readRange<{ cells: Array<{ value: unknown }> }>({
      sessionId: reopened.sessionId,
      sheetId: reopened.sheets[0]!.id,
      range: { startRow: 0, endRow: 2, startColumn: 0, endColumn: 1 },
    })
    expect(cells.cells.map((cell) => cell.value)).toEqual([
      'Item',
      'Qty',
      'A, large',
      '007',
      'B',
      'x',
    ])
    await client.close(reopened.sessionId)
  })

  // 54 of LibreOffice's 666 test .ods files did not open ("Unable to read workbook: Cannot
  // detect file format"): their content.xml is indented, and calamine's ODS reader fails on
  // the whitespace (0.36 between table:table-row and table:table-cell, 0.39 still before
  // table:named-expressions). The converter drops that whitespace first.
  it('an ods whose content.xml is indented opens in Sheets', async () => {
    const ns =
      'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
      'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
      'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"'
    const content =
      `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${ns} office:version="1.2">\n` +
      ' <office:body>\n  <office:spreadsheet>\n   <table:table table:name="Sheet1">\n' +
      '    <table:table-row>\n     <table:table-cell office:value-type="string">\n' +
      '      <text:p>A1</text:p>\n     </table:table-cell>\n    </table:table-row>\n' +
      '   </table:table>\n  </office:spreadsheet>\n </office:body>\n</office:document-content>\n'
    const manifest =
      '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">' +
      '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>' +
      '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>'
    const ods = zipSync({
      mimetype: [strToU8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }],
      'content.xml': strToU8(content),
      'META-INF/manifest.xml': strToU8(manifest),
    })
    const xlsx = await client.convertWorkbook(ods)
    const meta = await client.open<{
      sessionId: string
      sheets: Array<{ id: string; name: string }>
    }>(xlsx, 'book.xlsx')
    expect(meta.sheets.map((s) => s.name)).toEqual(['Sheet1'])
    const a1 = await client.readRange<{ cells: Array<{ value: unknown }> }>({
      sessionId: meta.sessionId,
      sheetId: meta.sheets[0]!.id,
      range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
    })
    expect(a1.cells.map((cell) => cell.value)).toEqual(['A1'])
    await client.close(meta.sessionId)
  })

  // LibreOffice's tdf107586.xlsx, a workbook whose one sheet is a chart sheet, failed the
  // sweep: the edit went to the chart sheet, and the save plan found no sheetData there.
  it('an xlsx with a chart sheet opens and keeps the chart sheet on save', async () => {
    const xlsx = chartSheetWorkbook()
    const raw = await client.open<Record<string, unknown>>(xlsx, 'book.xlsx', 'en')
    const meta = workbookFileSchema.parse({
      ...raw,
      name: 'book.xlsx',
      sha256: '0'.repeat(64),
      fileBytes: xlsx.byteLength,
      readOnly: false,
      unsavedNew: false,
    })
    expect(meta.sheets.map((s) => [s.name, s.chartSheet])).toEqual([
      ['Chart1', true],
      ['Data', false],
    ])
    expect(meta.visuals.find((v) => v.sheetId === meta.sheets[0]!.id)?.kind).toBe('chart')

    const [chart, data] = meta.sheets as [WorkbookFile['sheets'][0], WorkbookFile['sheets'][0]]
    const edit = (sheetId: string) => ({ sheetId, row: 0, column: 1, writeValue: true, value: 'x' })
    const { saved } = await save(client, xlsx, meta, saveRequest(meta.sessionId, [edit(data.id)]))
    const before = unzipSync(xlsx)
    const after = unzipSync(saved)
    for (const part of [
      'xl/chartsheets/sheet1.xml',
      'xl/chartsheets/_rels/sheet1.xml.rels',
      'xl/drawings/drawing1.xml',
      'xl/charts/chart1.xml',
    ])
      expect(after[part], part).toEqual(before[part])
    expect(strFromU8(after['xl/worksheets/sheet1.xml']!)).toContain('<c r="B1"')

    await expect(
      save(client, xlsx, meta, saveRequest(meta.sessionId, [edit(chart.id)])),
    ).rejects.toThrow('"Chart1" is a chart sheet; its cells cannot be edited.')
    await client.close(meta.sessionId)
  })
})

/** a chart sheet showing the data of the worksheet after it */
function chartSheetWorkbook(): Uint8Array {
  const rels = (body: string) =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`
  const rel = (id: string, type: string, target: string) =>
    `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`
  const type = (part: string, kind: string) =>
    `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/>`
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        type('/xl/workbook.xml', 'spreadsheetml.sheet.main') +
        type('/xl/chartsheets/sheet1.xml', 'spreadsheetml.chartsheet') +
        type('/xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet') +
        type('/xl/drawings/drawing1.xml', 'drawing') +
        type('/xl/charts/chart1.xml', 'drawingml.chart') +
        '</Types>',
    ),
    '_rels/.rels': strToU8(rels(rel('rId1', 'officeDocument', 'xl/workbook.xml'))),
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="Chart1" sheetId="2" r:id="rId1"/><sheet name="Data" sheetId="1" r:id="rId2"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      rels(
        rel('rId1', 'chartsheet', 'chartsheets/sheet1.xml') +
          rel('rId2', 'worksheet', 'worksheets/sheet1.xml'),
      ),
    ),
    'xl/chartsheets/sheet1.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<chartsheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheetPr/><sheetViews><sheetView zoomToFit="1" workbookViewId="0"/></sheetViews><drawing r:id="rId1"/></chartsheet>',
    ),
    'xl/chartsheets/_rels/sheet1.xml.rels': strToU8(
      rels(rel('rId1', 'drawing', '../drawings/drawing1.xml')),
    ),
    'xl/drawings/drawing1.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
        '<xdr:absoluteAnchor><xdr:pos x="0" y="0"/><xdr:ext cx="9000000" cy="6000000"/>' +
        '<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>' +
        '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic>' +
        '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">' +
        '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/>' +
        '</a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:absoluteAnchor></xdr:wsDr>',
    ),
    'xl/drawings/_rels/drawing1.xml.rels': strToU8(
      rels(rel('rId1', 'chart', '../charts/chart1.xml')),
    ),
    'xl/charts/chart1.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:barChart>' +
        '<c:barDir val="col"/><c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>Data!$A$1</c:f>' +
        '<c:numCache><c:ptCount val="1"/><c:pt idx="0"><c:v>8</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>' +
        '</c:barChart></c:plotArea></c:chart></c:chartSpace>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<sheetData><row r="1"><c r="A1"><v>8</v></c></row></sheetData></worksheet>',
    ),
  })
}
