// SPDX-License-Identifier: Apache-2.0
// The About and Privacy pages (docs/spec/site-pages.md) on the production build.
import { expect, test, type Page } from '@playwright/test'

/** every request the page makes, to check that none leaves the site */
function record(page: Page): string[] {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  return requests
}

const pages = [
  { path: 'about', lang: 'en-US', heading: 'About GladOffice' },
  { path: 'privacy', lang: 'en-US', heading: 'Privacy' },
  { path: 'zh/about', lang: 'zh-CN' },
  { path: 'zh/privacy', lang: 'zh-CN' },
  { path: 'zh-TW/about', lang: 'zh-TW' },
  { path: 'zh-TW/privacy', lang: 'zh-TW' },
]

test('About and Privacy open in English, Chinese and Traditional Chinese with no third-party request', async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin
  const requests = record(page)
  for (const { path, lang, heading } of pages) {
    const response = await page.goto(`/${path}`)
    expect(response?.status(), path).toBe(200)
    expect(new URL(page.url()).pathname, path).toBe(`/${path}`)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    if (heading) await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `https://gladoffice.com/${path}`,
    )
    // the page follows the system theme without a script
    expect(await page.locator('script').count(), path).toBe(0)
    await expect(page.locator('main')).toBeVisible()
  }
  // the date at the end of the privacy page, and the way back to the app
  await page.goto('/zh/privacy')
  await expect(page.locator('main time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}$/)
  await page.goto('/privacy')
  await page.getByRole('navigation').getByRole('link', { name: 'About' }).click()
  await expect(page).toHaveURL(/\/about$/)
  await page.getByRole('link', { name: '简体中文' }).click()
  await expect(page).toHaveURL(/\/zh\/about$/)
  await page.locator('.site-logo').click()
  await expect(page.getByRole('button', { name: /GladOffice/ }).first()).toBeVisible()
  expect(
    requests.filter((url) => !url.startsWith('data:') && new URL(url).origin !== origin),
  ).toEqual([])
})

test('the About dialog links both pages in the interface language', async ({ page, context }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('gladoffice-lang')) localStorage.setItem('gladoffice-lang', 'zh')
  })
  await page.goto('/')
  await page.locator('#about-button').click()
  const about = page.locator('#about-dialog')
  await expect(about).toBeVisible()
  await expect(about.locator('#about-page-link')).toHaveAttribute('href', 'zh/about')
  await expect(about.locator('#privacy-page-link')).toHaveAttribute('href', 'zh/privacy')
  const opened = context.waitForEvent('page')
  await about.locator('#privacy-page-link').click()
  const privacy = await opened
  await privacy.waitForLoadState()
  expect(new URL(privacy.url()).pathname).toBe('/zh/privacy')
  await expect(privacy.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await privacy.close()
  // a language without pages links the English ones
  await page.evaluate(() => localStorage.setItem('gladoffice-lang', 'fr'))
  await page.reload()
  await page.locator('#about-button').click()
  await expect(page.locator('#about-page-link')).toHaveAttribute('href', 'about')
  await expect(page.locator('#privacy-page-link')).toHaveAttribute('href', 'privacy')
})

test("the Home panel's footer links both pages in the interface language", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('gladoffice-lang')) localStorage.setItem('gladoffice-lang', 'zh')
  })
  await page.goto('/')
  const home = page.locator('#home-panel')
  await expect(home.locator('#home-about-link')).toHaveAttribute('href', 'zh/about')
  await expect(home.locator('#home-privacy-link')).toHaveAttribute('href', 'zh/privacy')
  await page.evaluate(() => localStorage.setItem('gladoffice-lang', 'fr'))
  await page.reload()
  await expect(home.locator('#home-about-link')).toHaveAttribute('href', 'about')
  await expect(home.locator('#home-privacy-link')).toHaveAttribute('href', 'privacy')
})

test("the header's About button opens the About dialog", async ({ page, context }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'About GladOffice' }).click()
  const about = page.getByRole('dialog', { name: 'About GladOffice' })
  await expect(about).toBeVisible()
  const opened = context.waitForEvent('page')
  await about.getByRole('link', { name: 'More about GladOffice' }).click()
  const page2 = await opened
  await page2.waitForLoadState()
  expect(new URL(page2.url()).pathname).toBe('/about')
  await expect(page2.getByRole('heading', { level: 1 })).toHaveText('About GladOffice')
  await expect(page2.getByText(/^Version \d+\.\d+\.\d+/)).toBeVisible()
})
