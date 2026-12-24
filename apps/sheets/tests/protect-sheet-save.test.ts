// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, protectSheet: what stays permitted reaches the saved file.
import { afterAll, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

it('a save writes the permissions of protectSheet beside those the dialog starts with', async () => {
  const f = await editWorkbook(client, madeWorkbook())
  f.state.editJournal.sheetProtection.set('data', { sort: true })
  expect((await f.saved()).parts['xl/worksheets/sheet1.xml']).toContain(
    '<sheetProtection sheet="1" objects="1" scenarios="1" sort="0"/>',
  )
  f.dispose()
})
