// SPDX-License-Identifier: Apache-2.0
// Website settings (docs/spec/editors/website-app.md, Website settings).
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { dropFile, fallbackFileApis, fileMenuItem, saveDownload } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('Website settings are saved with the website', async ({ page }, testInfo) => {
  const doc = { ...createDocument({ width: 1440, height: 900, name: 'Bakery' }), kind: 'site' }
  doc.pages[0]!.elements = [createText({ id: 'hello', text: 'Fresh bread', x: 80, y: 120 })]
  await dropFile(
    page,
    'Bakery.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  await expect(frame.locator('[data-el-id="hello"]').first()).toBeVisible({ timeout: 30_000 })
  await fileMenuItem(page, /^Website settings…/)
  const dialog = frame.locator('[data-site-settings]')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-site-title]')).toHaveAttribute('placeholder', 'Bakery')
  await dialog.locator('[data-site-title]').fill('Corner Bakery')
  await dialog.locator('[data-site-description]').fill('Fresh bread every morning.')
  await dialog.locator('[data-site-lang]').selectOption('fr')
  await dialog.locator('[data-site-save]').click()
  await expect(dialog).toBeHidden()
  const saved = await saveDownload(page, testInfo, 'Bakery.glad')
  const file = JSON.parse(await readFile(saved.path, 'utf8'))
  expect(file.site).toEqual({
    title: 'Corner Bakery',
    description: 'Fresh bread every morning.',
    lang: 'fr',
  })
})
