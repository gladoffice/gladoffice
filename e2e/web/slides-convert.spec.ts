// SPDX-License-Identifier: Apache-2.0
// Slides with the office converter (docs/spec/editors.md, Opening PowerPoint files): a
// .ppt opens through LibreOffice's Impress module as a new .pptx. Runs only on a build
// made with GLADOFFICE_CONVERT_DIR.
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { resolve } from 'node:path'
import { converterManifest, dropFile, fallbackFileApis, repoRoot, saveDownload } from './helpers'

// the first conversion on a page downloads the Impress module (about 29 MB compressed)
test.setTimeout(180_000)
const SLOW = 170_000

test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(SLOW)
  await fallbackFileApis(page)
  await page.goto('/')
  test.skip(!(await converterManifest(page)), 'built without GLADOFFICE_CONVERT_DIR')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
})

test('a .ppt opens in Slides through the converter', async ({ page }) => {
  const bytes = await readFile(
    resolve(repoRoot, 'packages/file-parse/tests/fixtures/legacy-sample.ppt'),
  )
  await dropFile(page, 'legacy-sample.ppt', bytes, 'application/vnd.ms-powerpoint')
  const frame = page.frameLocator('iframe[data-editor-kind="slides"]').last()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: SLOW,
  })
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(2, {
    timeout: SLOW,
  })
  await expect(
    frame.locator('[data-artboard-page]:not([data-page-thumb] *)').first(),
  ).toContainText('Legacy PPT title')
  // a new file: the tab names the .pptx it saves as
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
    'legacy-sample.pptx',
  )
})

test('a .ppt saves as .odp and .ppt through the converter, and reopens', async ({
  page,
}, testInfo) => {
  const bytes = await readFile(
    resolve(repoRoot, 'packages/file-parse/tests/fixtures/legacy-sample.ppt'),
  )
  await dropFile(page, 'legacy-sample.ppt', bytes, 'application/vnd.ms-powerpoint')
  const frame = page.frameLocator('iframe[data-editor-kind="slides"]').last()
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(2)
  // Save as type lists the converted formats once the converter answered
  const odp = await saveDownload(page, testInfo, 'legacy-sample.odp', 'odp')
  const zip = await JSZip.loadAsync(odp.bytes)
  expect(await zip.file('mimetype')!.async('string')).toBe(
    'application/vnd.oasis.opendocument.presentation',
  )
  // the deck keeps saving as .odp; .ppt is an OLE2 compound file
  const ppt = await saveDownload(page, testInfo, 'legacy-sample.ppt', 'ppt')
  expect([...ppt.bytes.subarray(0, 8)]).toEqual([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  // the .odp opens again with its slides and text
  await dropFile(page, 'reopened.odp', odp.bytes, 'application/vnd.oasis.opendocument.presentation')
  const reopened = page.frameLocator('iframe[data-editor-kind="slides"]').last()
  await expect(reopened.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(2)
  await expect(
    reopened.locator('[data-artboard-page]:not([data-page-thumb] *)').first(),
  ).toContainText('Legacy PPT title')
})
