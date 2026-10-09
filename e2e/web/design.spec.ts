// SPDX-License-Identifier: Apache-2.0
// Design (the artboard editor): templates on Home open as designs, a blank
// design starts from Home, and both save as .oab files.
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fallbackFileApis } from './helpers'

async function designReady(page: Page) {
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

async function saveOab(page: Page, testInfo: import('@playwright/test').TestInfo) {
  const next = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  expect(download.suggestedFilename()).toMatch(/\.oab$/)
  return JSON.parse(await readFile(path, 'utf8')) as { pages?: unknown[] }
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a template opens as a design and saves as oab', async ({ page }, testInfo) => {
  const strip = page.locator('.templates-section')
  await expect(strip).toBeVisible({ timeout: 15_000 })
  await strip.getByTestId('template-card').first().click()
  const frame = await designReady(page)
  await expect(page.locator('.tab.design[aria-selected="true"]')).toHaveCount(1)
  await frame.locator('body').click({ position: { x: 5, y: 5 } })
  const saved = await saveOab(page, testInfo)
  expect(saved.pages?.length).toBeGreaterThan(0)
})

test('a blank design starts from Home', async ({ page }, testInfo) => {
  await page.getByRole('button', { name: 'New Design', exact: true }).click()
  await designReady(page)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(/design/i)
  const saved = await saveOab(page, testInfo)
  expect(saved.pages?.length).toBe(1)
})

test('fonts load only from our origin', async ({ page }) => {
  const foreign: string[] = []
  page.on('request', (request) => {
    if (!request.url().startsWith(new URL(page.url()).origin) && /^https?:/.test(request.url()))
      foreign.push(request.url())
  })
  await page
    .locator('.templates-section')
    .getByTestId('template-card')
    .first()
    .click({ timeout: 15_000 })
  await designReady(page)
  await page.waitForTimeout(1500)
  expect(foreign).toEqual([])
})

test.describe('with a dark system theme', () => {
  test.use({ colorScheme: 'dark' })

  test('the design editor follows the dark theme', async ({ page }) => {
    await page.getByRole('button', { name: 'New Design', exact: true }).click()
    const frame = await designReady(page)
    await expect(frame.locator('.gladoffice-artboard[data-theme="dark"]').first()).toBeAttached()
  })
})

test('a new document keeps the shell name until it is saved', async ({ page }) => {
  await page.getByRole('button', { name: 'New Doc', exact: true }).click()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
    'Untitled document',
  )
})

test('resized copies open as new unsaved designs', async ({ page }, testInfo) => {
  await page.getByRole('button', { name: 'New Design', exact: true }).click()
  const frame = await designReady(page)
  await frame.getByRole('button', { name: 'Resize', exact: true }).click()
  await frame.getByRole('button', { name: 'Create resized copies' }).click()
  await frame.getByRole('button', { name: /1080 × 1920px/ }).click()
  await frame.getByRole('button', { name: /Create copies \(1\)/ }).click()
  await expect(page.locator('.tab.design')).toHaveCount(2)
  const copy = page.locator('.tab.design[aria-selected="true"]')
  await expect(copy).toHaveClass(/is-dirty/)
  const copyFrame = await designReady(page)
  await copyFrame.locator('body').click({ position: { x: 5, y: 5 } })
  const saved = await saveOab(page, testInfo)
  expect(saved.pages?.length).toBe(1)
  expect((saved as { width?: number; height?: number }).height).toBe(1920)
})
