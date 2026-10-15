// SPDX-License-Identifier: Apache-2.0
// The converter's hand-off to LibreOffice (docs/spec/architecture.md, The converter):
// Fresh Sheets tabs share the shell's Calc instance. Starting a converter in every
// editor frame exhausted Firefox's shared memory after several closed tabs.
// Runs only on a build made with
// GLADOFFICE_CONVERT_DIR; GLADOFFICE_TEST_CONVERT_ROUNDS runs more rounds when hunting a stall.
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { closeActive, converterManifest, dropFile, fallbackFileApis, repoRoot } from './helpers'

const ROUNDS = Number(process.env.GLADOFFICE_TEST_CONVERT_ROUNDS ?? 2)
/** A workbook here opens in 2–20 s on a busy machine; a stall would wait three minutes. */
const OPEN_MS = 90_000
const WORKBOOKS = {
  'legacy-workbook.xls': 'application/vnd.ms-excel',
  'styled-workbook.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  'styled-workbook.xls': 'application/vnd.ms-excel',
  'legacy-workbook.ods': 'application/vnd.oasis.opendocument.spreadsheet',
}

test.setTimeout(60_000 + ROUNDS * Object.keys(WORKBOOKS).length * OPEN_MS)

test('workbooks opened one after another in fresh tabs never stall in Converting', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(OPEN_MS)
  await fallbackFileApis(page)
  await page.goto('/')
  const manifest = await converterManifest(page)
  test.skip(!manifest, 'built without GLADOFFICE_CONVERT_DIR')
  const runnerUrl = new URL('runner.html', new URL(manifest!.modules.calc, page.url())).href
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)

  for (let round = 0; round < ROUNDS; round++)
    for (const [name, mimeType] of Object.entries(WORKBOOKS)) {
      const bytes = await readFile(resolve(repoRoot, 'fixtures/generated', name))
      await dropFile(page, name, bytes, mimeType)
      const panel = page.locator('.editor-panel:not([hidden])')
      const frame = panel.frameLocator('iframe[data-editor-kind="sheets"]')
      // the converter's status shows over the editor, then goes once the workbook is open
      await expect(panel.locator('.editor-loading')).toHaveCount(0, { timeout: OPEN_MS })
      await expect(frame.locator('#univer-container canvas').first()).toBeVisible({
        timeout: OPEN_MS,
      })
      await expect(frame.locator('.sheets-conversion')).toHaveCount(0, { timeout: OPEN_MS })
      await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(name)
      await expect(page.locator(`iframe[src="${runnerUrl}"]`)).toHaveCount(1)
      await closeActive(page)
    }
  expect(errors).toEqual([])
})
