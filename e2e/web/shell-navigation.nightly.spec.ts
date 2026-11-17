// SPDX-License-Identifier: Apache-2.0
// The shell's history and drops on an editor frame (docs/spec/shell.md, Header › Tabs and
// Drag and drop): Back and Forward move between tabs and Home; a file dropped on an editor
// outside its own drop zones opens in a tab of its own.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

const activeTitle = (page: import('@playwright/test').Page) =>
  page.locator('.tab[aria-selected="true"] .tab-title')

test('Back and Forward move between open tabs and Home', async ({ page }) => {
  await page.getByRole('link', { name: 'New Text', exact: true }).click()
  await editor(page, 'code')
  const first = await activeTitle(page).textContent()
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await expect(page.locator('#home-panel')).toBeVisible()
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  await editor(page, 'docs')
  const second = await activeTitle(page).textContent()
  expect(second).not.toBe(first)
  await page.goBack()
  await expect(page.locator('#home-panel')).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveCount(0)
  await page.goBack()
  await expect(activeTitle(page)).toHaveText(first!)
  await page.goForward()
  await page.goForward()
  await expect(activeTitle(page)).toHaveText(second!)
  // the tabs stay open throughout
  await expect(page.locator('.tab')).toHaveCount(2)
})

test('a file dropped on an editor frame opens in its own tab', async ({ page }) => {
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  await editor(page, 'docs')
  const frame = page.frames().find((one) => one.url().includes('editor.html'))!
  await frame.evaluate(() => {
    const data = new DataTransfer()
    data.items.add(new File(['dropped on Docs'], 'dropped.txt', { type: 'text/plain' }))
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
    )
  })
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(activeTitle(page)).toHaveText('dropped.txt')
  await expect((await editor(page, 'code')).locator('.cm-content')).toContainText('dropped on Docs')
})
