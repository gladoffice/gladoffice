// SPDX-License-Identifier: Apache-2.0
// The bridge's open builds the workbook metadata from the real engine result and checks it
// against the strict schema; web-bridge.test mocks that schema, so it never ran there.
import { afterAll, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { csvToXlsxBufferForOpen } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { workbookMetadata } from '../src/web/bridge'
import { nodeWorker } from './helpers/node-worker'

const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
afterAll(() => client.dispose())

it('a workbook opened through the browser bridge passes the strict metadata check', async () => {
  const { buffer } = await csvToXlsxBufferForOpen('a,b\n1,2\n', 'book')
  const bytes = new Uint8Array(buffer)
  const raw = await client.open<Record<string, unknown>>(bytes, 'book.xlsx', 'en')
  const meta = await workbookMetadata(raw, { id: 'file-1', name: 'book.xlsx', bytes })
  expect(meta.name).toBe('book.xlsx')
  expect(meta.sheets.length).toBeGreaterThan(0)
  await client.close(meta.sessionId)
})
