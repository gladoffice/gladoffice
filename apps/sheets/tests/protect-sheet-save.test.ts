// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, protectSheet: what stays permitted reaches the saved file.
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
beforeEach(async () => {
  f = await editWorkbook(client, madeWorkbook())
})
afterEach(() => f.dispose())
const protect = { op: 'protect_sheet', sheetId: 'data', protected: true } as const
const saved = async () =>
  /<sheetProtection\b[^>]*>/.exec((await f.saved()).parts['xl/worksheets/sheet1.xml']!)?.[0]

it('a save writes the permissions of protectSheet beside those the dialog starts with', async () => {
  await f.runOps([{ ...protect, allow: { sort: true } }])
  await f.runOps([protect])
  const written = '<sheetProtection sheet="1" objects="1" scenarios="1" sort="0"/>'
  expect(await saved(), 'an op without allow keeps them').toBe(written)
  await f.command('univer.command.undo')
  await f.command('univer.command.undo')
  expect(await saved()).toBeUndefined()
})

it('a sheet with a password keeps its protection and permissions', async () => {
  f.state.sheetProtections.set('data', { protected: true, hasPassword: true })
  await f.runOps([{ ...protect, protected: false }])
  await f.runOps([{ ...protect, allow: { sort: true } }])
  expect(f.state.editJournal.sheetProtection.size).toBe(0)
})
