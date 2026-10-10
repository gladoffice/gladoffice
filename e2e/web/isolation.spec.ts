// SPDX-License-Identifier: Apache-2.0
// The site is cross-origin isolated (docs/HANDOVER.md §4.13): the office-format
// converter's threaded LibreOffice build needs SharedArrayBuffer, in the shell and in
// the editor frames alike.
import { expect, test } from '@playwright/test'
import { fallbackFileApis } from './helpers'

test('the shell and an editor frame are cross-origin isolated', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
  expect(await page.evaluate(() => typeof SharedArrayBuffer)).toBe('function')
  await page.locator('.create-card.slides').click()
  const host = page.locator('iframe[data-editor-kind="slides"]').last()
  await expect(host).toBeVisible({ timeout: 30_000 })
  const frame = (await (await host.elementHandle())!.contentFrame())!
  await expect(frame.locator('.gladoffice-file-menu-trigger').first()).toBeVisible({
    timeout: 30_000,
  })
  expect(await frame.evaluate(() => crossOriginIsolated)).toBe(true)
})
