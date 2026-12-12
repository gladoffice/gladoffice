// SPDX-License-Identifier: Apache-2.0
// Slides with the office converter (docs/spec/editors.md, Opening PowerPoint files): a
// .ppt opens through LibreOffice's Impress module as itself and saves back as a .ppt.
// Runs only on a build made with GLADOFFICE_CONVERT_DIR.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { resolve } from 'node:path'
import { converterManifest, dropFile, fallbackFileApis, repoRoot, saveDownload } from './helpers'

// the first conversion on a page downloads the Impress module (about 29 MB compressed)
test.setTimeout(180_000)
const SLOW = 170_000

test.beforeEach(async ({ page, request }) => {
  test.skip(!(await converterManifest(request)), 'built without GLADOFFICE_CONVERT_DIR')
  page.setDefaultTimeout(SLOW)
  await fallbackFileApis(page)
  await page.goto('/')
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
  // the file itself: the tab names the .ppt it saves back to
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
    'legacy-sample.ppt',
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

const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
const EDIT = 'GladOffice edit marker'
const slide = (frame: FrameLocator) =>
  frame.locator('[data-artboard-page]:not([data-page-thumb] *)').first()

/** The deck in the active tab, once its slides show. */
async function deck(page: Page): Promise<FrameLocator> {
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: SLOW,
  })
  const frame = page.frameLocator('iframe[data-editor-kind="slides"]').last()
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(2, {
    timeout: SLOW,
  })
  return frame
}

test('a .ppt edited and saved stays a .ppt and reopens with the edit', async ({
  page,
}, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const bytes = await readFile(
    resolve(repoRoot, 'packages/file-parse/tests/fixtures/legacy-sample.ppt'),
  )
  await dropFile(page, 'legacy-sample.ppt', bytes, 'application/vnd.ms-powerpoint')
  const frame = await deck(page)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
    'legacy-sample.ppt',
  )
  // a new text box on the first slide
  await slide(frame).click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Escape')
  await page.keyboard.press('t')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(EDIT)
  await page.keyboard.press('Escape')
  await expect(slide(frame)).toContainText(EDIT)
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/is-dirty/)
  // Save (not Save As): the file's own format, under its own name
  const next = page.waitForEvent('download')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Save(?! [Aa]s)/ }).click()
  const download = await next
  expect(download.suggestedFilename()).toBe('legacy-sample.ppt')
  const path = testInfo.outputPath('saved.ppt')
  await download.saveAs(path)
  const saved = await readFile(path)
  expect([...saved.subarray(0, 8)]).toEqual(OLE2)
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/is-dirty/)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
    'legacy-sample.ppt',
  )
  // the saved file opens on its own with the original text and the edit
  await dropFile(page, 'Again.ppt', saved, 'application/vnd.ms-powerpoint')
  const again = await deck(page)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText('Again.ppt')
  await expect(slide(again)).toContainText('Legacy PPT title')
  await expect(slide(again)).toContainText(EDIT)
  expect(errors).toEqual([])
})
