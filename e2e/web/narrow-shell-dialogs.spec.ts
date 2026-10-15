// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { allowClipboard, clipboardTestOptions, editor } from './helpers'
import {
  clickReachable,
  expectChromeRegion,
  expectReachable,
  startMobile,
} from './mobile-reachability-helpers'
import { dismissPhoneDialog, inspectPhoneDialog } from './narrow-dialog-helpers'

test.use({
  ...clipboardTestOptions,
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  actionTimeout: 15_000,
})
test.beforeEach(async ({ page }) => startMobile(page, 'en'))

async function command(page: Page, query: string) {
  await page.locator('.brand').focus()
  await page.keyboard.press('ControlOrMeta+k')
  const palette = page.locator('#command-palette')
  await inspectPhoneDialog(palette)
  await palette.getByRole('searchbox').fill(query)
  await clickReachable(palette.getByRole('option', { name: query, exact: true }))
  await expect(palette).toBeHidden()
}

async function noPageScroll(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1)
}

test('Shell phone palette and About keep settings and dismissal reachable', async ({ page }) => {
  await command(page, 'About GladOffice')
  const about = page.locator('#about-dialog')
  await inspectPhoneDialog(about)
  for (const link of await about.getByRole('link').all()) await expectReachable(link)
  await expect(about.locator('#about-version')).toContainText('0.1.0')
  await dismissPhoneDialog(about, 'Close')
  await command(page, 'Switch to dark theme')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.keyboard.press('ControlOrMeta+k')
  const palette = page.locator('#command-palette')
  const input = palette.getByRole('searchbox')
  for (let i = 0; i < 25; i++) await input.press('ArrowDown')
  const selected = palette.locator('[aria-selected="true"]')
  await expect(selected).toBeInViewport()
  await clickReachable(palette.getByRole('button', { name: 'Close', exact: true }))
  await expect(palette).toBeHidden()
  await noPageScroll(page)
})

test('Shell phone AI settings apply and forget a custom provider', async ({ page }) => {
  await clickReachable(page.locator('#ai-button'))
  const dialog = page.locator('#ai-dialog')
  await expect(dialog.locator('#provider')).toBeVisible()
  await dialog.locator('#provider').selectOption('custom')
  await inspectPhoneDialog(dialog)
  await dialog.locator('#endpoint').fill('https://example.test/v1')
  await dialog.locator('#model').fill('phone-model')
  await dialog.locator('#key').fill('phone-test-key')
  await clickReachable(dialog.locator('button[type="submit"]'))
  await expect(dialog.locator('#settings-status')).toContainText(/session/i)
  await dialog.locator('input[value="jev-openrouter"]').check()
  await inspectPhoneDialog(dialog)
  await dialog.locator('#jev-key').fill('phone-decision-key')
  await clickReachable(dialog.locator('button[type="submit"]'))
  await clickReachable(dialog.locator('#forget'))
  await expect(dialog.locator('#key')).toHaveValue('')
  await expect(dialog.locator('#decisions')).toBeHidden()
  await dismissPhoneDialog(dialog, 'Close AI settings')
  await noPageScroll(page)
})

test('Shell phone template gallery and preview keep filters pages and actions reachable', async ({
  page,
  context,
}) => {
  await allowClipboard(context)
  await clickReachable(page.getByRole('button', { name: /^See all / }))
  const gallery = page.locator('#template-gallery')
  await expect(gallery.getByTestId('template-card').first()).toBeVisible()
  await gallery.getByPlaceholder('Search by name, tag or style').fill('Acorn Cloud Storytable')
  await expect(gallery.getByTestId('template-card')).toHaveCount(1, { timeout: 60_000 })
  await inspectPhoneDialog(gallery)
  await clickReachable(gallery.getByRole('button', { name: 'Preview', exact: true }))
  const preview = gallery.getByRole('dialog')
  await expect(preview.getByRole('button', { name: 'Use this template' })).toBeEnabled()
  await inspectPhoneDialog(preview)
  await clickReachable(preview.getByRole('button', { name: 'Page 7', exact: true }))
  await clickReachable(preview.getByRole('button', { name: 'Copy link' }))
  await expect(preview.getByRole('button', { name: 'Link copied.' })).toBeVisible()
  await dismissPhoneDialog(preview, 'Close')
  await dismissPhoneDialog(gallery, 'Close')
  const search = page.locator('#template-search')
  await search.focus()
  await search.press('ControlOrMeta+v')
  await expect(search).toHaveValue(/#\/templates\//)
  await expect(page.locator('.tab')).toHaveCount(0)
  await noPageScroll(page)
})

test('Shell phone file picker notices and close confirmation handle long names', async ({
  page,
}) => {
  const name = `${'PhoneLongFilename'.repeat(9)}.txt`
  const chooser = page.waitForEvent('filechooser')
  await clickReachable(page.getByRole('button', { name: 'Open file', exact: false }))
  await (
    await chooser
  ).setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('Phone original') })
  const code = await editor(page, 'code')
  await code.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' edited')
  await clickReachable(page.locator('.tab-close'))
  const close = page.locator('#close-dialog')
  await inspectPhoneDialog(close)
  await dismissPhoneDialog(close)
  await expect(code.locator('.cm-content')).toContainText('Phone original edited')
  const next = page.waitForEvent('download')
  await code.locator('.cm-content').press('ControlOrMeta+s')
  await next
  const notice = page.locator('#notices .notice').last()
  await expectChromeRegion(notice)
  await clickReachable(notice.getByRole('button', { name: 'Dismiss' }))
  await noPageScroll(page)
})

test('Shell phone custom sizes and save formats remain usable', async ({ page }, info) => {
  await clickReachable(page.getByRole('button', { name: 'More design sizes' }))
  await clickReachable(page.getByRole('menuitem', { name: 'Custom size…' }))
  const custom = page.getByRole('dialog', { name: 'Custom size' })
  await inspectPhoneDialog(custom)
  await custom.getByLabel('Width (px)').fill('600')
  await custom.getByLabel('Height (px)').fill('400')
  await clickReachable(custom.getByRole('button', { name: 'Create', exact: true }))
  const design = await editor(page, 'design')
  await clickReachable(design.locator('.gladoffice-file-menu-trigger'))
  const next = page.waitForEvent('download')
  await clickReachable(design.getByRole('menuitem', { name: /^Save As/ }))
  const saved = await next
  const path = info.outputPath('phone.gladoffice')
  await saved.saveAs(path)
  expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ width: 600, height: 400 })
  await clickReachable(page.locator('.brand'))
  await clickReachable(page.locator('.create-card.docs'))
  const docs = await editor(page, 'docs')
  await clickReachable(docs.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(docs.getByRole('menuitem', { name: /^Save As/ }))
  const formats = page.locator('#save-format-dialog')
  await inspectPhoneDialog(formats)
  await formats.locator('select').selectOption('txt')
  await expect(formats.locator('[role="status"]')).not.toBeEmpty()
  await dismissPhoneDialog(formats)
  await expect(page.locator('.tab')).toHaveCount(2)
  await noPageScroll(page)
})

test('Shell phone save continuation and clear history can be cancelled', async ({ page }) => {
  const chooser = page.waitForEvent('filechooser')
  await clickReachable(page.getByRole('button', { name: 'Open file', exact: false }))
  await (
    await chooser
  ).setFiles({ name: 'phone.md', mimeType: 'text/markdown', buffer: Buffer.from('# Phone') })
  const code = await editor(page, 'code')
  // The native picker requires a new gesture after a slow export. Only that browser API is simulated.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true,
      value: { isActive: false },
    })
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => {
        throw new DOMException('Cancelled', 'AbortError')
      },
    })
  })
  await clickReachable(code.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(code.getByRole('menuitem', { name: /^Export as Word/ }))
  await inspectPhoneDialog(page.locator('#save-dialog'))
  await dismissPhoneDialog(page.locator('#save-dialog'))
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  await clickReachable(page.locator('.tab-close'))
  await clickReachable(page.getByRole('button', { name: 'Clear history', exact: true }))
  await inspectPhoneDialog(page.locator('#confirm-dialog'))
  await dismissPhoneDialog(page.locator('#confirm-dialog'))
  await expect(page.locator('.recent-file-name')).toHaveText('phone.md')
  await clickReachable(page.getByRole('button', { name: 'Clear history', exact: true }))
  await clickReachable(page.locator('#confirm-dialog button[value="confirm"]'))
  await expect(page.locator('.recent-file-name')).toHaveCount(0)
})
