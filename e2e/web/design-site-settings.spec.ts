// SPDX-License-Identifier: Apache-2.0
// Website settings (docs/spec/editors/website-app.md, Website settings).
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { dropFile, fallbackFileApis, fileMenuItem, saveDownload } from './helpers'
import { GLAD_MIME, gladBytes, gladDocument } from './glad-file'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('Website settings are saved with the website and written into its export', async ({
  page,
}, testInfo) => {
  const doc = { ...createDocument({ width: 1440, height: 900, name: 'Bakery' }), kind: 'site' }
  doc.pages[0]!.elements = [createText({ id: 'hello', text: 'Fresh bread', x: 80, y: 120 })]
  await dropFile(page, 'Bakery.glad', gladBytes(doc), GLAD_MIME)
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  await expect(frame.locator('[data-el-id="hello"]').first()).toBeVisible({ timeout: 30_000 })
  await fileMenuItem(page, /^Website settings…/)
  const dialog = frame.locator('[data-site-settings]')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-site-title]')).toHaveAttribute('placeholder', 'Bakery')
  await dialog.locator('[data-site-title]').fill('Corner Bakery')
  await dialog.locator('[data-site-description]').fill('Fresh bread every morning.')
  await dialog.locator('[data-site-lang]').click()
  await dialog.locator('[role="option"][data-value="fr"]').click()
  // a site address that is not one is refused and said so
  await dialog.locator('[data-site-url]').fill('example.com/?x')
  await dialog.locator('[data-site-save]').click()
  await expect(dialog.locator('[data-site-url]')).toHaveAttribute('aria-invalid', 'true')
  await dialog.locator('[data-site-url]').fill('https://example.com')
  await dialog.locator('[data-site-save]').click()
  await expect(dialog).toBeHidden()
  const saved = await saveDownload(page, testInfo, 'Bakery.glad')
  const file = await gladDocument(await readFile(saved.path))
  expect(file.site).toEqual({
    title: 'Corner Bakery',
    description: 'Fresh bread every morning.',
    lang: 'fr',
    url: 'https://example.com/',
  })
  // the exported site's link preview names its picture absolutely
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const exporter = frame.getByRole('dialog', { name: 'Export' })
  await exporter.getByTitle('Export as HTML').click()
  const next = page.waitForEvent('download')
  await exporter.getByRole('button', { name: 'Export', exact: true }).click()
  const zip = unzipSync(new Uint8Array(await readFile((await (await next).path())!)))
  const home = strFromU8(zip['index.html']!)
  expect(home).toMatch(
    /<meta property="og:image" content="https:\/\/example\.com\/share\.(jpg|png)">/,
  )
  expect(home).toContain('<link rel="canonical" href="https://example.com/">')
})
