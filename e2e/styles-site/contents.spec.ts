// SPDX-License-Identifier: Apache-2.0
// A style page's contents and the narrow top bar (docs/spec/styles-site.md, Style page,
// Contents; Top bar, Narrow screens).
import { expect } from '@playwright/test'
import { focusStop } from '../a11y/focus'
import { test } from './guard'

test('the contents sit beside a style page on a wide screen: Intro goes to the top and the section in view is current', async ({
  page,
}) => {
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

test('Tab shows every contents link, also from the foot of the page, where the list stands behind the bar', async ({
  page,
}) => {
  // low enough for the list to scroll on its own
  await page.setViewportSize({ width: 1280, height: 700 })
  await page.goto('/styles/woodcut')
  const links = page.locator('#toc a')
  await expect(links.first()).toBeVisible()
  await page.locator('.site-footer a').first().focus()
  for (let i = (await links.count()) - 1; i >= 0; i--) {
    await page.keyboard.press('Shift+Tab')
    await expect(links.nth(i)).toBeFocused()
    // WebKit scrolls to it smoothly
    await expect
      .poll(async () => (await focusStop(page)).seen, `link ${i} of the contents is seen`)
      .toBe(true)
  }
  // the section in view changes and the list stays with the focused link
  const listTop = () => page.locator('#toc').evaluate((el) => el.scrollTop)
  const before = await listTop()
  await page.locator('#templates').evaluate((el) => el.scrollIntoView())
  await page.locator('#similar').evaluate((el) => el.scrollIntoView())
  await expect(page.locator('#toc a[href="#similar"]')).toHaveAttribute('aria-current', 'true')
  await expect(links.first()).toBeFocused()
  expect(await listTop()).toBe(before)
})

test('on a phone the contents button sits between the menu and the language button and opens the list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/styles/gouache-flat')
  const bar = page.locator('header.shell-bar')
  const button = bar.getByRole('button', { name: 'On this page' })
  await expect(button).toBeVisible()
  // on a phone the site links' menu and the language menu are in the bar's one Menu, at
  // the bar's end after the contents button (shell.md, Header › Narrow bar)
  await expect(bar.locator('.site-navigation-button, #language-button')).toHaveCount(2)
  for (const hidden of await bar.locator('.site-navigation-button, #language-button').all())
    await expect(hidden).toBeHidden()
  const own = (await button.boundingBox())!
  const menu = (await bar.locator('#bar-menu-button').boundingBox())!
  expect(own.x + own.width).toBeLessThanOrEqual(menu.x)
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

test("the bar's icons are in the Menu on a phone and in the bar on a wide screen", async ({
  browser,
}) => {
  // the Menu's rows are 44 px targets on a touch screen only (shell.md, Header; owner, 2026-11-20)
  const context = await browser.newContext({ hasTouch: true })
  const page = await context.newPage()
  const bar = page.locator('header.shell-bar')
  const icons = ['#language-button', '#theme-button', '#download-button', '#github-link']
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/styles/gouache-flat')
  for (const icon of icons) await expect(bar.locator(icon), icon).toBeVisible()
  await expect(bar.locator('#bar-menu-button')).toBeHidden()
  await expect(bar.locator('#about-button, #info-button, .site-nav-tool')).toHaveCount(0)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/zh/styles/gouache-flat')
  for (const icon of [...icons, '.site-navigation-button'])
    await expect(bar.locator(icon), icon).toBeHidden()
  // the style page's own tools stay in the bar
  await expect(bar.locator('.toc-button')).toBeVisible()
  await bar.locator('#bar-menu-button').click()
  const list = bar.locator('#bar-menu-list')
  await expect(list).toBeVisible()
  // the site links first, Styles current, then the bar's icons
  await expect(list.locator('a.bar-menu-page')).toHaveCount(7)
  await expect(list.locator('a.bar-menu-page[aria-current="page"]')).toHaveAttribute(
    'href',
    '/zh/styles/',
  )
  const theme = list.locator('[data-theme-item]')
  const github = list.locator('[data-github]')
  await expect(list.locator('[data-bar-item]:visible')).toHaveCount(11)
  await expect(list.locator('[data-bar-item]:visible').last()).toHaveAttribute('data-github', '')
  await expect(list.locator('a[data-bar-item][href="/#/install"]')).toBeVisible()
  for (const item of [theme, github]) {
    const box = (await item.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(await item.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer')
  }
  const html = page.locator('html')
  const before = await html.getAttribute('data-theme')
  const after = before === 'dark' ? 'light' : 'dark'
  await expect(theme).toHaveAccessibleName(before === 'dark' ? '切换到浅色主题' : '切换到深色主题')
  // the Menu's arrow keys reach every row; GitHub is the last (docs/spec/shell.md, Header)
  await bar.locator('#bar-menu-button').focus()
  await page.keyboard.press('ArrowDown')
  await expect(list.locator('a.bar-menu-page').first()).toBeFocused()
  await page.keyboard.press('End')
  await expect(github).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(theme).toBeFocused()
  // the theme row switches the theme and closes the Menu
  await theme.click()
  await expect(html).toHaveAttribute('data-theme', after)
  await expect(list).toBeHidden()
  await bar.locator('#bar-menu-button').click()
  await expect(theme).toHaveAccessibleName(after === 'dark' ? '切换到浅色主题' : '切换到深色主题')
  await expect(theme.locator(`[data-icon="${after === 'dark' ? 'sun' : 'moon'}"]`)).toBeVisible()
  await context.close()
})
