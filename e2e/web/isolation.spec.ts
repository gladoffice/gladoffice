// SPDX-License-Identifier: Apache-2.0
// The site is cross-origin isolated (docs/HANDOVER.md §3.6): the office-format
// converter's threaded LibreOffice build needs SharedArrayBuffer, in the shell and in
// the editor frames alike.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test('the shell and an editor frame are cross-origin isolated', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
  expect(await page.evaluate(() => typeof SharedArrayBuffer)).toBe('function')
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  expect(await frame.locator('html').evaluate(() => crossOriginIsolated)).toBe(true)
})
