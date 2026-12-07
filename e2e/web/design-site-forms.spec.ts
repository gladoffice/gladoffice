// SPDX-License-Identifier: Apache-2.0
// Form submission (docs/spec/editors/website-app.md, Form submission).
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createDocument, createFormControl } from '../../packages/artboard/src/utils/factory'
import { dropFile, fallbackFileApis, fileMenuItem, saveDownload } from './helpers'
import { GLAD_MIME, gladBytes, gladDocument } from './glad-file'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('Website settings set where the forms send', async ({ page }, testInfo) => {
  const doc = { ...createDocument({ width: 1440, height: 900, name: 'Contact' }), kind: 'site' }
  doc.pages[0]!.elements = [createFormControl('button', { id: 'send', label: 'Send' })]
  await dropFile(page, 'Contact.glad', gladBytes(doc), GLAD_MIME)
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  await expect(frame.locator('[data-el-id="send"]').first()).toBeVisible({ timeout: 30_000 })
  await fileMenuItem(page, /^Website settings…/)
  const dialog = frame.locator('[data-site-settings]')
  const method = dialog.locator('[data-site-form-method]')
  await expect(method).toBeDisabled()
  await dialog.locator('[data-site-form-action]').fill('javascript:alert(1)')
  await dialog.locator('[data-site-save]').click()
  // refused, and said so under the field
  await expect(dialog.locator('[data-site-form-action]')).toHaveAttribute('aria-invalid', 'true')
  await dialog.locator('[data-site-form-action]').fill('https://example.com/hook')
  await expect(method).toBeEnabled()
  await method.click()
  await dialog.locator('[role="option"][data-value="get"]').click()
  await dialog.locator('[data-site-save]').click()
  await expect(dialog).toBeHidden()
  const saved = await saveDownload(page, testInfo, 'Contact.glad')
  const file = await gladDocument(await readFile(saved.path))
  expect(file.site).toEqual({ form: { action: 'https://example.com/hook', method: 'get' } })
})
