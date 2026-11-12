// SPDX-License-Identifier: Apache-2.0
// Apple Pages and Numbers, Visio and Publisher through the office converter (docs/spec/viewers.md,
// More formats): each opens as a new copy in Docs, Sheets or Design. Runs only on a build whose
// converter lists the format in `convert/manifest.json` `reads`, with sample files the tester
// supplies in GLADOFFICE_TEST_RARE_DIR (sample.pages, sample.numbers, sample.vsdx, sample.pub:
// files made in those applications, never downloaded ones); skipped otherwise.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { converterManifest, dropFile, editor, fallbackFileApis, type IslandKind } from './helpers'

test.setTimeout(300_000)

const samples = process.env.GLADOFFICE_TEST_RARE_DIR

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** opens the sample of `format`, or skips when the build or the tester cannot */
async function openSample(page: Page, format: string, mimeType: string, kind: IslandKind) {
  const path = samples ? join(samples, `sample.${format}`) : ''
  test.skip(!path || !existsSync(path), `no sample.${format} in GLADOFFICE_TEST_RARE_DIR`)
  await page.goto('./')
  const manifest = (await converterManifest(page)) as { reads?: string[] } | null
  test.skip(!manifest?.reads?.includes(format), `the converter does not read .${format}`)
  test.skip(!(await page.evaluate(() => crossOriginIsolated)), 'the page is not isolated')
  await dropFile(page, `sample.${format}`, readFileSync(path), mimeType)
  return editor(page, kind)
}

test('a Pages file opens in Docs', async ({ page }) => {
  const root = await openSample(page, 'pages', 'application/vnd.apple.pages', 'docs')
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  // a new copy: saved as .docx, the original stays
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('sample.docx')
})

test('a Numbers file opens in Sheets', async ({ page }) => {
  const root = await openSample(page, 'numbers', 'application/vnd.apple.numbers', 'sheets')
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('sample.xlsx')
})

test('a Visio drawing opens in Design', async ({ page }) => {
  const root = await openSample(page, 'vsdx', 'application/vnd.ms-visio.drawing', 'design')
  await expect(root.locator('[data-kind="design"]').first()).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('sample')
})

test('a Publisher file opens in Design', async ({ page }) => {
  const root = await openSample(page, 'pub', 'application/vnd.ms-publisher', 'design')
  await expect(root.locator('[data-kind="design"]').first()).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('sample')
})
