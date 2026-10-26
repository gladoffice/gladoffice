// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

const hiddenKey = 'gladoffice-home-layout'

test('hidden Home items open and restore from one persistent dropdown', async ({ page }) => {
  const menu = page.locator('#home-hidden-items')
  const trigger = page.getByRole('button', { name: 'Hidden items', exact: true })
  await expect(trigger).toHaveCount(0)
  for (const id of ['docs', 'sheets', 'slides', 'design', 'web', 'pdf', 'code', 'music']) {
    const slot = page.locator(`.create-card.${id}`).locator('../..')
    await slot.hover()
    await slot.getByRole('button', { name: /^Hide / }).click()
  }
  await page.locator('#install-hint-dismiss').click()
  await page.reload()
  await expect(page.locator('.create-card')).toHaveCount(0)
  await trigger.hover()
  await expect(menu.getByRole('group')).toHaveCount(9)
  const code = menu.getByRole('group', { name: 'Code & Text', exact: true })
  await code.getByRole('button', { name: 'Open', exact: true }).click()
  await editor(page, 'code')
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await trigger.hover()
  await menu
    .getByRole('group', { name: 'Install app', exact: true })
    .getByRole('button', { name: 'Open', exact: true })
    .click()
  const guide = page.getByRole('dialog', { name: 'Install GladOffice' })
  await expect(guide).toBeVisible()
  await guide.getByRole('button', { name: 'Close', exact: true }).click()
  await trigger.hover()
  while (await menu.getByRole('group').count())
    await menu
      .getByRole('group')
      .first()
      .getByRole('button', { name: 'Restore', exact: true })
      .click()
  await expect(trigger).toHaveCount(0)
  await expect(page.locator('.create-card')).toHaveCount(8)
  await expect(page.locator('#install-hint')).toBeVisible()
})

test('Home sections reorder by drag and keyboard and retain their order after reload', async ({
  page,
}) => {
  const sections = page.locator('[data-home-section]')
  await expect(page.locator('.templates-section [data-strip-row]')).toBeVisible()
  const handle = page.getByRole('button', { name: 'Reorder Recent files' })
  await handle.scrollIntoViewIfNeeded()
  const source = (await handle.boundingBox())!
  const target = (await page.locator('.templates-section [data-strip-row]').boundingBox())!
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
  await page.mouse.down()
  await page.mouse.move(source.x + source.width / 2 + 10, source.y + source.height / 2, {
    steps: 3,
  })
  await page.mouse.move(target.x + 20, target.y + target.height / 2, { steps: 12 })
  await page.mouse.move(target.x + 21, target.y + target.height / 2)
  await page.mouse.up()
  await expect(sections.first()).toHaveAttribute('data-home-section', 'recent')
  await page.reload()
  await expect(sections.first()).toHaveAttribute('data-home-section', 'recent')
  const down = page.getByRole('button', { name: 'Move Recent files down' })
  await down.focus()
  await page.keyboard.press('Enter')
  await expect(sections.first()).toHaveAttribute('data-home-section', 'templates')
  await page.getByRole('button', { name: 'Hide Templates', exact: true }).click()
  await page.getByRole('button', { name: 'Hide Recent files', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Recent files' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Hidden items', exact: true }).hover()
  const menu = page.locator('#home-hidden-items')
  await menu
    .getByRole('group', { name: 'Templates', exact: true })
    .getByRole('button', { name: 'Open', exact: true })
    .click()
  await expect(page.locator('.templates-section [data-strip-row]')).toBeVisible()
  expect(
    await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).hidden, hiddenKey),
  ).toContain('templates')
  await page.getByRole('button', { name: 'Hidden items', exact: true }).hover()
  await menu
    .getByRole('group', { name: 'Recent files', exact: true })
    .getByRole('button', { name: 'Restore', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'Recent files' })).toBeVisible()
})

test('Home hiding works by keyboard and touch', async ({ page, browser }) => {
  const hide = page.getByRole('button', { name: 'Hide Document', exact: true })
  await hide.focus()
  await expect(hide).toBeVisible()
  await page.keyboard.press('Enter')
  const trigger = page.getByRole('button', { name: 'Hidden items', exact: true })
  await trigger.focus()
  await expect(page.locator('#home-hidden-items')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#home-hidden-items')).toBeVisible()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Restore', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('#home-hidden-items')).toBeHidden()
  await expect(trigger).toBeFocused()
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  })
  const phone = await context.newPage()
  await phone.goto(page.url())
  await expect(phone.getByRole('button', { name: 'Hide Document', exact: true })).toHaveCSS(
    'opacity',
    '1',
  )
  await phone.getByRole('button', { name: 'Hide Document', exact: true }).tap()
  await phone.getByRole('button', { name: 'Hidden items', exact: true }).tap()
  await expect(phone.locator('#home-hidden-items')).toBeVisible()
  await phone.getByRole('button', { name: 'Restore', exact: true }).tap()
  await expect(phone.locator('.create-card.docs')).toBeVisible()
  await context.close()
})

test('Home keeps file picking and whole-page drops without the old drop box', async ({ page }) => {
  await expect(page.locator('.drop-hint')).toHaveCount(0)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Open or drop a file/ }).click()
  await (
    await chooser
  ).setFiles({
    name: 'picked.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('picked from Home'),
  })
  await expect((await editor(page, 'code')).locator('.cm-content')).toContainText(
    'picked from Home',
  )
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await dropFile(page, 'dropped.txt', Buffer.from('dropped anywhere on Home'), 'text/plain')
  await expect((await editor(page, 'code')).locator('.cm-content')).toContainText(
    'dropped anywhere on Home',
  )
})

test('Home template search submits from its inset button and Enter', async ({ page }) => {
  const input = page.locator('#template-search')
  await input.fill('resume')
  const search = page
    .locator('.template-search')
    .getByRole('button', { name: 'Search templates', exact: true })
  await expect(search).toHaveCSS('cursor', 'pointer')
  const bounds = await input.locator('../..').boundingBox()
  const button = await search.boundingBox()
  expect(button!.x).toBeGreaterThan(bounds!.x)
  expect(button!.x + button!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width)
  await input.focus()
  await page.keyboard.press('Tab')
  await expect(search).toBeFocused()
  await search.click()
  const gallery = page.locator('#template-gallery')
  await expect(gallery).toBeVisible()
  await expect(gallery.getByPlaceholder('Search by name, tag or style')).toHaveValue('resume')
  await gallery.getByRole('button', { name: 'Close', exact: true }).click()
  await input.fill('poster')
  await input.press('Enter')
  await expect(gallery).toBeVisible()
  await expect(gallery.getByPlaceholder('Search by name, tag or style')).toHaveValue('poster')
})

test('Home card hover keeps a stable bottom edge and respects reduced motion', async ({ page }) => {
  const slot = page.locator('.create-slot').first()
  const card = slot.locator('.create-surface')
  await page.evaluate(() => document.fonts.ready)
  const shadow = await slot
    .locator('.create-card')
    .evaluate((element) => getComputedStyle(element).boxShadow)
  const before = await slot.boundingBox()
  await page.mouse.move(before!.x + before!.width / 2, before!.y + before!.height - 1)
  await expect(card).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -3)')
  expect(await slot.boundingBox()).toEqual(before)
  await page.waitForTimeout(450)
  await expect(card).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -3)')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(card).toHaveCSS('transform', 'none')
  await expect(slot.locator('.create-card')).not.toHaveCSS('box-shadow', shadow)
})
