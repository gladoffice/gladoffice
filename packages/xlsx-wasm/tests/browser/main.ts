// SPDX-License-Identifier: Apache-2.0
import { XlsxWorkerClient } from '../../src/index'
import { defaultXlsxWorker } from '../../src/default-worker'
const client = new XlsxWorkerClient({ workerFactory: defaultXlsxWorker })
Object.assign(window, {
  async runWorkerSmoke() {
    const bytes = new Uint8Array(
      await (await fetch(new URL('../fixture.xlsx', import.meta.url))).arrayBuffer(),
    )
    await client.prewarm()
    const opened = await client.open<{ sessionId: string; sheets: { id: string }[] }>(bytes)
    const range = await client.readRange<{ cells: { value: number }[]; indexingComplete: boolean }>(
      {
        sessionId: opened.sessionId,
        sheetId: opened.sheets[0]!.id,
        range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 2 },
      },
    )
    const saved = await client.saveArchive(bytes, {})
    const entries = await client.readEntries(bytes, ['xl/worksheets/sheet1.xml'])
    const recalc = await client.recalcCells<{ cells: { number: number }[] }>({
      sessionId: opened.sessionId,
      edits: [{ sheet: 'Sheet1', row: 0, column: 0, input: '50' }],
      reads: [{ sheet: 'Sheet1', range: { startRow: 0, endRow: 0, startColumn: 2, endColumn: 2 } }],
    })
    await client.close(opened.sessionId)
    client.dispose()
    return {
      cells: range.cells.map((cell) => cell.value),
      indexed: range.indexingComplete,
      identical: saved.length === bytes.length && saved.every((byte, i) => byte === bytes[i]),
      bytesIntact: bytes.length > 0,
      entryIsBytes: entries[0]?.bytes instanceof Uint8Array,
      calculated: recalc.cells[0]?.number,
    }
  },
})
