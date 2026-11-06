// SPDX-License-Identifier: Apache-2.0
// A style page's contents and the narrow top bar (docs/spec/styles-site.md, Style page,
// Contents; Top bar, Narrow screens).
import { expect, test, type Page } from '@playwright/test'

/** our picture, font and thumbnail sites are answered empty, as in styles-site.spec.ts */
async function quiet(page: Page) {
  await page.route(/^https:\/\//, (route) => route.fulfill({ status: 204, body: '' }))
}

test('the contents sit beside a style page on a wide screen: Intro goes to the top and the section in view is current', async ({
  page,
}) => {
  await quiet(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/styles/gouache-flat')
  const toc = page.getByRole('navigation', { name: 'On this page' })
  await expect(toc).toBeVisible()
  await expect(page.locator('.toc-button')).toBeHidden()
  // right of the content, inside the window, narrow
  const body = (await page.locator('.style-body').boundingBox())!
  const column = (await toc.boundingBox())!
  expect(column.x).toBeGreaterThanOrEqual(body.x + body.width)
  expect(column.x + column.width).toBeLessThanOrEqual(1440)
  expect(column.width).toBeLessThanOrEqual(200)
  // Intro first, then the page's sections, every one a heading with that id
  const links = toc.getByRole('link')
  await expect(links.first()).toHaveText('Intro')
  await expect(links.first()).toHaveAttribute('aria-current', 'true')
  for (const id of ['in-gladoffice', 'templates', 'start-blank', 'prompt', 'similar'])
    await expect(toc.locator(`a[href="#${id}"]`)).toHaveCount(1)
  for (const href of await links.evaluateAll((all) =>
    all.slice(1).map((a) => a.getAttribute('href')),
  ))
    await expect(page.locator(`:is(h2, h3, h4)${href}`)).toHaveCount(1)
  // a link puts its heading under the bar and makes it current; the column stays in view
  await toc.locator('a[href="#prompt"]').click()
  await expect(toc.locator('a[href="#prompt"]')).toHaveAttribute('aria-current', 'true')
  await expect(links.first()).not.toHaveAttribute('aria-current', 'true')
  const bar = (await page.locator('header.shell-bar').boundingBox())!
  const heading = (await page.locator('#prompt').boundingBox())!
  expect(heading.y).toBeGreaterThanOrEqual(bar.y + bar.height)
  expect(heading.y).toBeLessThan(bar.height + 60)
  const stuck = (await toc.boundingBox())!
  expect(stuck.y).toBeGreaterThanOrEqual(bar.height)
  expect(stuck.y + stuck.height).toBeLessThanOrEqual(900)
  // scrolling marks the section in view
  await page.mouse.wheel(0, -1)
  await page.locator('#templates').evaluate((el) => el.scrollIntoView())
  await expect(toc.locator('a[href="#templates"]')).toHaveAttribute('aria-current', 'true')
  // Intro goes back to the top
  await links.first().click()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  await expect(links.first()).toHaveAttribute('aria-current', 'true')
  // a 1728 px screen keeps the column, the content in its place and width
  await page.setViewportSize({ width: 1728, height: 1000 })
  await expect(toc).toBeVisible()
  const wide = (await page.locator('.style-body').boundingBox())!
  expect(Math.round(wide.width)).toBe(1248)
  expect(Math.round(wide.x)).toBe(240)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1728)
})

test('on a phone the contents button sits between the menu and the language button and opens the list', async ({
  page,
}) => {
  await quiet(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/styles/gouache-flat')
  const bar = page.locator('header.shell-bar')
  const button = bar.getByRole('button', { name: 'On this page' })
  await expect(button).toBeVisible()
  const menu = (await bar.locator('.site-navigation-button').boundingBox())!
  const own = (await button.boundingBox())!
  const language = (await bar.locator('#language-button').boundingBox())!
  expect(menu.x + menu.width).toBeLessThanOrEqual(own.x)
  expect(own.x + own.width).toBeLessThanOrEqual(language.x)
  expect(await button.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer')
  const toc = page.locator('#toc')
  await expect(toc).toBeHidden()
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await button.click()
  await expect(toc).toBeVisible()
  await expect(button).toHaveAttribute('aria-expanded', 'true')
  const list = (await toc.boundingBox())!
  expect(list.x).toBeGreaterThanOrEqual(0)
  expect(list.x + list.width).toBeLessThanOrEqual(390)
  expect(list.y).toBeGreaterThanOrEqual((await bar.boundingBox())!.height)
  // Esc closes it and gives the focus back to the button
  await toc.locator('a[href="#templates"]').focus()
  await page.keyboard.press('Escape')
  await expect(toc).toBeHidden()
  await expect(button).toBeFocused()
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  // a link closes it and goes to its section
  await button.click()
  await toc.locator('a[href="#prompt"]').click()
  await expect(toc).toBeHidden()
  await expect(page).toHaveURL(/#prompt$/)
  await expect(page.locator('#prompt')).toBeInViewport()
  // 320 px: still in the bar, nothing scrolls sideways
  await page.setViewportSize({ width: 320, height: 700 })
  await expect(button).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  // only style pages have contents
  await page.goto('/styles/calendar')
  await expect(page.locator('.toc-button, #toc')).toHaveCount(0)
})

test("About and the theme switch are in the site links' menu on a phone and in the bar on a wide screen", async ({
  page,
}) => {
  await quiet(page)
  const bar = page.locator('header.shell-bar')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/styles/gouache-flat')
  await expect(bar.locator('#about-button')).toBeVisible()
  await expect(bar.locator('#theme-button')).toBeVisible()
  // About, the theme switch and, below 640 px, GitHub (docs/spec/shell.md, Header)
  await expect(bar.locator('.site-nav-tool')).toHaveCount(3)
  for (const tool of await bar.locator('.site-nav-tool').all()) await expect(tool).toBeHidden()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/styles/zh/gouache-flat')
  await expect(bar.locator('#about-button')).toBeHidden()
  await expect(bar.locator('#theme-button')).toBeHidden()
  await bar.locator('.site-navigation-button').click()
  const about = bar.locator('.site-nav').getByRole('link', { name: '关于GladOffice' })
  const theme = bar.locator('.site-nav [data-theme-item]')
  await expect(about).toBeVisible()
  await expect(about.locator('[data-icon="info"]')).toBeVisible()
  await expect(theme).toBeVisible()
  for (const item of [about, theme]) {
    const box = (await item.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(await item.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer')
  }
  const html = page.locator('html')
  const before = await html.getAttribute('data-theme')
  const after = before === 'dark' ? 'light' : 'dark'
  await expect(theme).toHaveAccessibleName(before === 'dark' ? '切换到浅色主题' : '切换到深色主题')
  await theme.click()
  await expect(html).toHaveAttribute('data-theme', after)
  await expect(theme).toHaveAccessibleName(after === 'dark' ? '切换到浅色主题' : '切换到深色主题')
  await expect(theme.locator(`[data-icon="${after === 'dark' ? 'sun' : 'moon'}"]`)).toBeVisible()
  // About opens the About dialog in place
  await about.click()
  await expect(page.locator('#about-dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('#about-dialog')).toBeHidden()
  // the menu's arrow keys reach them; GitHub is the last item below 640 px
  // (docs/spec/shell.md, Header)
  await bar.locator('.site-navigation-button').focus()
  await page.keyboard.press('End')
  await expect(bar.locator('.site-nav [data-github]')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(theme).toBeFocused()
})
