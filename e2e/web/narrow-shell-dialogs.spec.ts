// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { clipboardTestOptions, editor, pickMenu } from './helpers'
import {
  clickReachable,
  expectChromeRegion,
  expectReachable,
  startMobile,
} from './mobile-reachability-helpers'
import { chooseProvider } from './bar-menu-helpers'
import { gladDocument } from './glad-file'
import { dismissPhoneDialog, inspectPhoneDialog } from './narrow-dialog-helpers'

test.use({
  ...clipboardTestOptions,
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  actionTimeout: 15_000,
  // provider requests must reach the route mock instead of the service worker
  serviceWorkers: 'block',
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

test('Shell phone palette and Install keep settings and dismissal reachable', async ({ page }) => {
  // the Install dialog carries the version since the About dialog went (shell.md, Version)
  await command(page, 'Install GladOffice')
  const install = page.locator('#install-dialog')
  await inspectPhoneDialog(install)
  await expectReachable(install.locator('#install-version'))
  await expect(install.locator('#install-version')).toContainText('1.0.0-alpha.0')
  await dismissPhoneDialog(install, 'Close')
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
  // the AI button is a row of the bar's Menu on a phone (shell.md, Header › Narrow bar); it
  // opens the agent dock, a bottom sheet, as the AI settings
  await clickReachable(page.locator('#bar-menu-button'))
  await clickReachable(page.locator('#bar-menu-list a[href="#/ai-settings"]'))
  const dialog = page.locator('#agent-dock')
  await expect(dialog.locator('#provider')).toBeVisible()
  // the Provider menu is the shared Select: its list stays inside the phone's window and the
  // Copy prompt row stays inside the list (shell.md, Selects are our own; wrapping a long row is
  // MenuSelect's unit test)
  await dialog.locator('#provider').click()
  const list = dialog.locator('.menu-select-drop[role="listbox"]')
  await expect(list).toBeVisible()
  const box = (await list.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  const prompt = (await list.locator('[data-value="prompt"]').boundingBox())!
  const single = (await list.locator('[data-value="openai"]').boundingBox())!
  // a touch phone's rows are 44 px
  expect(single.height).toBeGreaterThanOrEqual(44)
  expect(prompt.x + prompt.width).toBeLessThanOrEqual(box.x + box.width)
  // the window narrows while the list is open: the list still fits it
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 320, height: size.height })
  await expect
    .poll(async () => {
      const narrow = await list.boundingBox()
      return !!narrow && narrow.x >= 0 && narrow.x + narrow.width <= 320
    })
    .toBe(true)
  await page.setViewportSize(size)
  await page.keyboard.press('Escape')
  await expect(list).toBeHidden()
  await chooseProvider(dialog, 'custom')
  await inspectPhoneDialog(dialog)
  // a host the page may connect to: Use these settings tests the endpoint first, and the
  // mocked model list answers
  await dialog.locator('#endpoint').fill('https://api.deepseek.com/v1')
  await dialog.locator('#model').fill('phone-model')
  await dialog.locator('#key').fill('phone-test-key')
  await page.route('https://api.deepseek.com/v1/models', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ data: [{ id: 'phone-model' }] }),
    }),
  )
  // then one tiny completion shows the key itself works (a model list can be public)
  await page.route('https://api.deepseek.com/v1/chat/completions', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] }),
    }),
  )
  await clickReachable(dialog.locator('button[type="submit"]'))
  const ready = page.getByRole('dialog', { name: 'The AI assistant is ready' })
  await clickReachable(ready.getByRole('button', { name: 'Cancel' }))
  await expect(dialog.locator('#settings-status')).toContainText(
    /until this page closes or reloads/,
  )
  await expect(dialog.locator('#instructions')).toBeVisible()
  await inspectPhoneDialog(dialog)
  // the inspection visits both dock tabs: Forget is on the key tab
  await clickReachable(page.locator('#agent-dock-key-tab'))
  await clickReachable(dialog.locator('#forget'))
  await expect(dialog.locator('#key')).toHaveValue('')
  await expect(dialog.locator('#instructions')).toBeHidden()
  await dismissPhoneDialog(dialog, 'Close AI assistant')
  await noPageScroll(page)
})

test('Shell phone template gallery and preview keep filters pages and actions reachable', async ({
  page,
}) => {
  await clickReachable(page.getByRole('link', { name: /^See all .* templates/ }))
  const gallery = page.locator('#template-gallery')
  await expect(gallery.getByTestId('template-card').first()).toBeVisible()
  await gallery.getByPlaceholder('Search by name, tag or style').fill('Acorn Cloud Storytable')
  await expect(gallery.getByTestId('template-card')).toHaveCount(1, { timeout: 60_000 })
  await inspectPhoneDialog(gallery)
  await clickReachable(gallery.getByTestId('template-card'))
  const preview = gallery.getByRole('dialog')
  await expect(preview.getByRole('button', { name: 'Use this template' })).toBeEnabled()
  await inspectPhoneDialog(preview)
  await clickReachable(preview.getByRole('button', { name: 'Page 7', exact: true }))
  await dismissPhoneDialog(preview, 'Close')
  await dismissPhoneDialog(gallery, 'Close')
  await expect(page.locator('.tab')).toHaveCount(0)
  await noPageScroll(page)
})

test('Shell phone file picker notices and close confirmation handle long names', async ({
  page,
}) => {
  const name = `${'PhoneLongFilename'.repeat(9)}.txt`
  const chooser = page.waitForEvent('filechooser')
  await clickReachable(page.getByRole('button', { name: 'Open or drop a file', exact: false }))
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

test('Shell phone new designs and save formats remain usable', async ({ page }, info) => {
  test.slow()
  await clickReachable(page.locator('.create-card.design'))
  const design = await editor(page, 'design')
  await clickReachable(design.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(design.getByRole('menuitem', { name: /^Save As/ }))
  // a design asks its type (.glad or a folder) and whether to embed fonts first
  // (shell.md, Save as type; font-embedding.md)
  const type = page.locator('#save-format-dialog')
  await inspectPhoneDialog(type)
  // from here: the inspection can outlast the wait's timeout
  const next = page.waitForEvent('download')
  await clickReachable(type.getByRole('button', { name: 'Save', exact: true }))
  const saved = await next
  const path = info.outputPath('phone.glad')
  await saved.saveAs(path)
  expect(await gladDocument(await readFile(path))).toMatchObject({ width: 794, height: 1123 })
  await clickReachable(page.locator('.brand'))
  await clickReachable(page.locator('.create-card.docs'))
  const docs = await editor(page, 'docs')
  await clickReachable(docs.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(docs.getByRole('menuitem', { name: /^Save As/ }))
  const formats = page.locator('#save-format-dialog')
  await inspectPhoneDialog(formats)
  await pickMenu(formats, 'txt')
  await expect(formats.locator('[role="status"]')).not.toBeEmpty()
  await dismissPhoneDialog(formats)
  await expect(page.locator('.tab')).toHaveCount(2)
  await noPageScroll(page)
})

test('Shell phone save continuation and clear history can be cancelled', async ({ page }) => {
  const chooser = page.waitForEvent('filechooser')
  await clickReachable(page.getByRole('button', { name: 'Open or drop a file', exact: false }))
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
