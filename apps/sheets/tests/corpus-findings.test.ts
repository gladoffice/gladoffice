// SPDX-License-Identifier: Apache-2.0
// Minimal cases for what the workbook corpus sweep (corpus-roundtrip.test.ts) found, each
// through the real WebAssembly engine the way the browser opens such a file
// (src/web/bridge.ts, importable).
import { Worker as NodeWorker } from 'node:worker_threads'
import { afterAll, describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { csvToXlsxBufferForOpen } from '@gladoffice/xlsx-gateway/gateway/csv-import'

function nodeWorker(): Worker {
  const thread = new NodeWorker(new URL('./helpers/xlsx-node-worker.mjs', import.meta.url))
  const listeners: Array<(event: unknown) => void> = []
  thread.on('message', (data) => listeners.forEach((fn) => fn({ data })))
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

  // 54 of LibreOffice's 666 test .ods files did not open ("Unable to read workbook: Cannot
  // detect file format"): their content.xml is indented, and calamine 0.36's ODS reader
  // fails on the whitespace between table:table-row and table:table-cell ("Expecting
  // 'table-cell', found Text"). The converter now drops that whitespace first.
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
})
