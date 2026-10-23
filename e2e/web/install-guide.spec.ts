// SPDX-License-Identifier: Apache-2.0
// Installing the web app (docs/spec/shell.md, Install). Chromium: the steps shown
// first follow the browser, and only Chromium offers an install prompt.
import { expect, test } from '@playwright/test'

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium install steps')

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#panels')).toBeVisible()
})

test("the About dialog's Install app opens the guide with the reader's steps first", async ({
  page,
}) => {
  await page.locator('#about-button').click()
  const about = page.getByRole('dialog', { name: 'About GladOffice' })
  await about.getByRole('button', { name: 'Install app' }).click()
  await expect(about).toBeHidden()

  const guide = page.getByRole('dialog', { name: 'Install GladOffice' })
  await expect(guide).toBeVisible()
  await expect(guide.locator('#install-guide-mine')).toHaveAttribute('data-guide', 'chrome')
  await expect(guide.locator('#install-guide-mine')).toContainText('Install page as app')
  // the other browsers sit in a closed disclosure until asked for
  const others = guide.locator('details.install-others')
  await expect(others.getByText('Safari on a Mac')).toBeHidden()
  await others.locator('summary').click()
  await expect(others.getByText('Safari on a Mac')).toBeVisible()
  await expect(others.locator('dt')).toHaveCount(8)

  // the browser's install prompt, once offered, is behind the Install button
  await expect(guide.locator('#install-now')).toHaveCount(0)
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: () => {
        ;(window as unknown as { prompted: boolean }).prompted = true
        return Promise.resolve()
      },
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    })
    window.dispatchEvent(event)
  })
  await guide.locator('#install-now').click()
  await expect(guide).toBeHidden()
  expect(await page.evaluate(() => (window as unknown as { prompted?: boolean }).prompted)).toBe(
    true,
  )

  // installed: no entry is left
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(page.locator('#install-hint')).toHaveCount(0)
  await page.locator('#about-button').click()
  await expect(about.getByRole('button', { name: 'Install app' })).toHaveCount(0)
})

test('the Home install hint opens the guide and stays dismissed after a reload', async ({
  page,
}) => {
  const hint = page.locator('#install-hint')
  await expect(hint).toBeVisible()
  await hint.getByRole('button', { name: 'How to install' }).click()
  const guide = page.getByRole('dialog', { name: 'Install GladOffice' })
  await expect(guide).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(guide).toBeHidden()

  await hint.getByRole('button', { name: 'Hide this tip' }).click()
  await expect(hint).toHaveCount(0)
  await page.reload()
  await expect(page.locator('#panels')).toBeVisible()
  await expect(page.locator('.create-card').first()).toBeVisible()
  await expect(hint).toHaveCount(0)
  // the palette still offers the guide
  await page.keyboard.press('Control+k')
  await page.keyboard.type('Install app')
  await page.keyboard.press('Enter')
  await expect(guide).toBeVisible()
})
