// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Undo of deleted rows and columns, in the whole app:
// apps/sheets/tests/undo-delete-save.test.ts covers the kinds of file and of edit.
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'
import { api, ribbonControl, select } from './sheets-nightly-helpers'

const FIXTURE = resolve(repoRoot, 'fixtures/sheets/19-charts-column-bar.xlsx')
const partsOf = async (bytes: Buffer) => {
  const zip = await JSZip.loadAsync(bytes)
  const names = Object.keys(zip.files).filter((name) =>
    /^xl\/(charts|drawings|worksheets)\/[^/]+\.xml$/.test(name),
  )
  return Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await zip.file(name)!.async('string')])),
  )
}

test('a deleted row brought back by Undo saves the charts and the sheet as they were', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, FIXTURE)
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('.status-msg')).toContainText(/Workbook fully loaded|rows available/)
  const column = () =>
    api<unknown[][]>(
      frame,
      "return api.getActiveWorkbook().getActiveSheet().getRange('A1:B8').getValues()",
    )
  await expect.poll(async () => (await column())[2]?.[1] ?? null).not.toBeNull()
  const before = await column()
  await select(frame, 'B3')
  await (await ribbonControl(frame, 'ribbon.delete-row-here')).click()
  await expect.poll(column).not.toEqual(before)
  await frame.locator('[data-command="quick.undo"]').click()
  await expect.poll(column).toEqual(before)

  const { bytes } = await saveDownload(page, testInfo, 'undone.xlsx')
  expect(await partsOf(bytes)).toEqual(await partsOf(await readFile(FIXTURE)))
})
