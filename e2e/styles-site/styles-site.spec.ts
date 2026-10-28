// SPDX-License-Identifier: Apache-2.0
// The style site in a browser (docs/spec/styles-site.md, Acceptance). Our picture, font and
// thumbnail sites are other origins: their requests are answered empty here, and any request
// to an origin that is not ours fails the test.
import { expect, test, type Page } from '@playwright/test'

const OURS = /^https:\/\/(?:[a-z0-9-]+\.)?gladoffice\.com\//

async function guard(page: Page): Promise<string[]> {
  const foreign: string[] = []
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('data:')) return route.continue()
    if (OURS.test(url)) return route.fulfill({ status: 204, body: '' })
    foreign.push(url)
    return route.abort()
  })
  return foreign
}

test('search finds a style and opens its page', async ({ page }) => {
  const foreign = await guard(page)
  await page.goto('/')
  const box = page.getByRole('combobox', { name: 'Search styles' })
  await box.click()
  await box.fill('ukiyo')
  const hit = page.getByRole('option').first()
  await expect(hit).toContainText(/Ukiyo/i)
  await box.press('Enter')
  await expect(page).toHaveURL(/\/ukiyo-e$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Ukiyo/i)
  // in another language, by its English name
  await page.goto('/fr/')
  await page.getByRole('combobox').fill('woodcut')
  await expect(page.getByRole('option').first()).toBeVisible()
  expect(foreign).toEqual([])
})

test('a template card links to the app with the template and the page language', async ({
  page,
}) => {
  const foreign = await guard(page)
  await page.goto('/ja/woodcut')
  const card = page.locator('.template-use').first()
  const id = await card.getAttribute('data-template')
  await expect(card).toHaveAttribute(
    'href',
    `https://gladoffice.com/new?template=${id}&lang=ja`,
  )
  await expect(card).toHaveAttribute('target', '_blank')
  await expect(card).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(page.locator('.template-preview').first()).toHaveAttribute(
    'href',
    /^https:\/\/gladoffice\.com\/\?lang=ja#\/templates\//,
  )
  const count = await page.locator('.template-use').count()
  expect(count).toBeGreaterThan(10)
  expect(foreign).toEqual([])
})

test('a style page reads without JavaScript and switches language', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await guard(page)
  await page.goto('/bauhaus')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Bauhaus/)
  await expect(page.locator('.template-use').first()).toBeVisible()
  await page.locator('details.lang summary').click()
  await page.locator('details.lang').getByRole('link', { name: '日本語' }).click()
  await expect(page).toHaveURL(/\/ja\/bauhaus$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
  await context.close()
})

test("the theme toggle switches the style's light and dark colours", async ({ page }) => {
  await guard(page)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/vaporwave')
  const ground = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--s-ground').trim())
  const light = await ground()
  await page.locator('[data-theme-toggle]').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const dark = await ground()
  expect(dark).not.toBe(light)
  // the choice is kept on the next page
  await page.goto('/woodcut')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('pages fit a 320 px wide screen', async ({ page }) => {
  await guard(page)
  await page.setViewportSize({ width: 320, height: 640 })
  for (const path of ['/', '/zh/woodcut', '/bauhaus', '/vaporwave', '/de/ukiyo-e']) {
    await page.goto(path)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
})
