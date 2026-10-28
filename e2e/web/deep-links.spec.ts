// SPDX-License-Identifier: Apache-2.0
// Deep links (docs/spec/shell.md, Deep links): ?lang= and /new?template= from other sites.
import { expect, test } from '@playwright/test'
import { editor } from './helpers'

/** a template every build ships (the first of the catalogue's presentations) */
const TEMPLATE = 'presentation-brno-quiet-circle-report-g8302'

test('lang overrides a stored choice and leaves the address', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('gladoffice-lang', 'de'))
  await page.goto('/?lang=fr&keep=1#/home')
  await expect(page.locator('html')).toHaveAttribute('lang', /^fr\b/)
  expect(await page.evaluate(() => localStorage.getItem('gladoffice-lang'))).toBe('fr')
  // the route and other parameters stay; lang is gone, so a reload keeps the saved choice only
  await expect(page).toHaveURL(/\/\?keep=1#\/home$/)
  await page.goto('/?lang=xx')
  await expect(page.locator('html')).toHaveAttribute('lang', /^fr\b/)
})

test('/new?template= opens a document from the template', async ({ page }) => {
  await page.goto(`/new?template=${TEMPLATE}&lang=ja`)
  await editor(page, 'design')
  await expect(page.locator('.tab.design[aria-selected="true"]')).toHaveCount(1)
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('html')).toHaveAttribute('lang', /^ja\b/)
  // neither parameter is left: Back returns Home and never makes a second document
  await expect(page).not.toHaveURL(/template=|lang=/)
  await page.goBack()
  await expect(page).toHaveURL(/#\/home$/)
  await expect(page.locator('.tab')).toHaveCount(1)
})

test('an unknown template opens Home with a notice', async ({ page }) => {
  await page.goto('/new?template=no-such-template')
  await expect(page.getByText(/This template link leads nowhere/)).toBeVisible()
  await expect(page.locator('.tab')).toHaveCount(0)
  await expect(page).toHaveURL(/#\/home$/)
})
