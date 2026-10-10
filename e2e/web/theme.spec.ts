// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { keepColorScheme } from './helpers'

test.describe('with a dark system theme', () => {
  test.use({ colorScheme: 'dark' })
  test.beforeEach(({ page, colorScheme }) => keepColorScheme(page, colorScheme))

  test('a first visit follows the system and shows the moon', async ({ page }) => {
    await page.goto('/')
    const button = page.locator('#theme-button')
    await expect(button).toHaveAccessibleName('Theme: dark')
    await expect(button.locator('svg')).toHaveAttribute('data-icon', 'moon')
    // Nothing chosen yet: the page keeps following the system setting.
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./)
  })

  test('a chosen theme is remembered across reloads', async ({ page }) => {
    await page.goto('/')
    await page.locator('#theme-button').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('#theme-button')).toHaveAccessibleName('Theme: light')
    await expect(page.locator('#theme-button svg')).toHaveAttribute('data-icon', 'sun')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('#theme-button svg')).toHaveAttribute('data-icon', 'sun')
  })
})

test('the open shortcut hint names Ctrl outside macOS', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'Linux x86_64' })
    Object.defineProperty(navigator, 'userAgentData', { get: () => undefined })
  })
  await page.goto('/')
  await expect(page.locator('.keyboard-hint')).toHaveText('Ctrl+O')
})

test('the open shortcut hint names Command on macOS', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
    Object.defineProperty(navigator, 'userAgentData', { get: () => undefined })
  })
  await page.goto('/')
  await expect(page.locator('.keyboard-hint')).toHaveText('⌘ O')
})
