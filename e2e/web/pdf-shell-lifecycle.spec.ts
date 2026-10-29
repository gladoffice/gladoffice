// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported gladoffice-pdf browser suite (cb677b18).
import { expect, test, type Page } from '@playwright/test'
import { closeActive, editor, fallbackFileApis } from './helpers'
import { openPdf, subsetPdf } from './pdf-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function preventsUnload(page: Page) {
  return page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })
}

test('pdf tabs preserve edits and ask before discarding them', async ({ page }) => {
  const first = await openPdf(page)
  const second = await openPdf(page, subsetPdf)
  const tabs = page.locator('.tab')
  await expect(tabs).toHaveCount(2)
  expect(await preventsUnload(page)).toBe(false)
  await second.getByTestId('tab-layout').click()
  await second.getByTestId('layout-rotate').click()
  await second.getByTestId('rotate-right').click()
  await expect(tabs.nth(1)).toHaveClass(/dirty/)
  expect(await preventsUnload(page)).toBe(true)
  await tabs.nth(0).click()
  await expect(first.getByTestId('page-count')).toHaveText(/2/)
  await expect(tabs.nth(0)).not.toHaveClass(/dirty/)
  await tabs.nth(1).click()
  await expect(second.getByTestId('page-count')).toHaveText(/1/)
  await closeActive(page)
  const dialog = page.getByRole('dialog').filter({ hasText: 'Save your changes?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(tabs).toHaveCount(2)
  await tabs.nth(0).locator('.tab-close').click()
  await expect(dialog).toHaveCount(0)
  await expect(tabs).toHaveCount(1)
  await closeActive(page)
  await dialog.getByRole('button', { name: 'Discard changes', exact: true }).click()
  await expect(tabs).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Open or drop a file', exact: false }),
  ).toBeVisible()
})

test('pdf recent files reopen after reload without native file handles', async ({ page }) => {
  await openPdf(page)
  await closeActive(page)
  await expect(page.locator('#recent-list .recent-file-name')).toHaveText('sample.pdf')
  await page.reload()
  await page.locator('#recent-list').getByRole('button').filter({ hasText: 'sample.pdf' }).click()
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-count')).toHaveText(/2/)
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
})

test('pdf language switches live without losing an edit', async ({ page }) => {
  const frame = await openPdf(page, subsetPdf)
  await frame.getByTestId('home-edit').click()
  const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
  await run.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' the fox')
  await page.keyboard.press('Escape')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await frame.locator('body').evaluate(() => {
    ;(window as unknown as Record<string, number>).pdfLanguageMarker = 1
  })
  await page.locator('#language-button').click()
  await page.getByRole('menuitemradio', { name: 'Français', exact: true }).click()
  await expect(frame.locator('html')).toHaveAttribute('lang', 'fr-FR')
  await expect(frame.getByTestId('tab-home')).not.toHaveText('Home')
  expect(
    await frame
      .locator('body')
      .evaluate(() => (window as unknown as Record<string, number>).pdfLanguageMarker),
  ).toBe(1)
  await expect(run).toContainText('the fox')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await page.locator('#language-button').click()
  await page.getByRole('menuitemradio', { name: 'English', exact: true }).click()
  await expect(frame.getByTestId('tab-home')).toHaveText('Home')
})
