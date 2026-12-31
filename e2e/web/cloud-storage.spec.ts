// SPDX-License-Identifier: Apache-2.0
// A build without a Google client id has nothing of Google Drive (docs/spec/cloud-storage.md, 1).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.skip(!!process.env.GLADOFFICE_GOOGLE_CLIENT_ID, 'checks the build without a client id')

test('without a client id nothing of Google Drive is there', async ({ page }) => {
  await fallbackFileApis(page)
  const requested: string[] = []
  page.on('request', (request) => requested.push(request.url()))
  const response = await page.goto('/')
  expect(Object.values(response!.headers()).join()).not.toMatch(/google/i)
  await expect(page.locator('.create-card.code')).toBeVisible()

  await page.locator('#bar-open-button').click()
  const menu = page.locator('#new-tab-menu')
  await expect(menu).toBeVisible()
  await expect(menu.locator('.new-tab-open')).toHaveCount(1)
  await expect(menu).not.toContainText('Google')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  await page.locator('.create-card.code').click()
  const code = await editor(page, 'code')
  await code.locator('.gladoffice-file-menu-trigger').click()
  await expect(code.locator('[data-command="file-menu.saveAs"]')).toBeVisible()
  await expect(code.locator('[data-command$="Cloud"]')).toHaveCount(0)
  expect(requested.filter((url) => /google/i.test(new URL(url).host))).toEqual([])
})
