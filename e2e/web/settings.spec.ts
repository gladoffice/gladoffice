// SPDX-License-Identifier: Apache-2.0
// The Settings dialog (docs/spec/shell.md, Settings) and the middle-click rule it switches
// (shell.md, Home › Links to routes).
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { openBarMenu } from './bar-menu-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await expect(page.locator('#panels')).toBeVisible()
})

const settingsDialog = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true })

/** closes the Settings dialog by its close button */
async function closeSettings(page: Page) {
  const dialog = settingsDialog(page)
  await dialog.locator('.gladoffice-dialog-close').click()
  await expect(dialog).toBeHidden()
  // closing is a Back the browser finishes later (history-queue.ts): the next navigation
  // waits for it, or the Back lands after it and undoes it
  await expect(page).not.toHaveURL(/#\/settings$/)
}

/** back to Home through the logo */
async function home(page: Page) {
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await expect(page.locator('#home-panel')).toBeVisible()
}

test('Settings opens from the top bar and the Menu and its choices apply at once and survive a reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const button = page.locator('#settings-button')
  await expect(button).toHaveAttribute('href', '#/settings')
  await expect(button).toHaveAccessibleName('Settings')
  // after Download & storage, before GitHub (shell.md, Header)
  expect(
    await button.evaluate((link) => [
      link.previousElementSibling?.id ?? null,
      link.nextElementSibling?.id ?? null,
    ]),
  ).toEqual(['download-button', 'github-link'])
  await button.click()
  const dialog = settingsDialog(page)
  await expect(dialog).toBeVisible()
  // a click opens it in place at its own address (docs/spec/shell.md, Settings › Address)
  await expect(page).toHaveURL(/#\/settings$/)
  const heading = dialog.locator('#settings-home-heading')
  const descriptions = dialog.locator('#settings-home-descriptions')
  const middle = dialog.locator('#settings-middle-click')
  // the defaults
  await expect(heading).toBeChecked()
  await expect(descriptions).toBeChecked()
  await expect(middle).not.toBeChecked()
  // the bar's "+" follows the tabs whatever the setting (docs/spec/shell.md, Header › New tab)
  const open = page.locator('.tab-strip + #bar-open-button')
  await expect(open).toBeVisible()
  await expect(open).toHaveAttribute('title', 'New tab')

  // the Home heading off: it goes at once, and the "+" stays
  await heading.uncheck()
  await expect(page.locator('.home-heading')).toBeHidden()
  await expect(open).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.home.heading'))).toBe('hidden')
  // the card descriptions off
  await descriptions.uncheck()
  await expect(page.locator('#home-panel')).toHaveClass(/\bno-card-descriptions\b/)
  await expect(page.locator('.create-card.docs + .card-description')).toHaveCount(1)
  await expect(page.locator('.create-card.docs + .card-description')).toBeHidden()
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.home.descriptions'))).toBe(
    'hidden',
  )
  await closeSettings(page)

  // both survive a reload
  await page.reload()
  await expect(page.locator('#panels')).toBeVisible()
  await expect(page.locator('.create-card.docs')).toBeVisible()
  await expect(page.locator('.home-heading')).toBeHidden()
  await expect(page.locator('.create-card.docs + .card-description')).toHaveCount(1)
  await expect(page.locator('.create-card.docs + .card-description')).toBeHidden()
  await expect(open).toBeVisible()
  // the "+" opens its menu, whose Open file opens the file picker
  await open.click()
  const chooser = page.waitForEvent('filechooser')
  await page.locator('#new-tab-menu .new-tab-open').click()
  await chooser
  await expect(page.locator('#new-tab-menu')).toHaveCount(0)

  // Restore default Home layout brings a hidden card back at once; Undo hides it again
  const slot = page.locator('.create-slot:has(.create-card.docs)')
  await page.mouse.move(1, 1)
  await slot.hover()
  await slot.getByRole('button', { name: /^Hide / }).click()
  await expect(page.locator('.create-card.docs')).toHaveCount(0)
  await button.click()
  await expect(heading).not.toBeChecked()
  await expect(descriptions).not.toBeChecked()
  await dialog.locator('#settings-restore-layout').click()
  await expect(page.locator('.create-card.docs')).toHaveCount(1)
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.home.layout'))).toBeNull()
  await closeSettings(page)
  const notice = page.locator('#notices .notice', { hasText: 'Home layout restored.' })
  await expect(notice).toBeVisible()
  await notice.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.locator('.create-card.docs')).toHaveCount(0)

  // a phone: the Menu's row opens it
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(button).toBeHidden()
  const menu = await openBarMenu(page)
  await menu.locator('a[href="#/settings"]').click()
  await expect(dialog).toBeVisible()
  await closeSettings(page)

  // its address opens it from a cold load (from Home, a change of hash alone loads nothing)
  await page.goto('about:blank')
  await page.goto('/#/settings')
  await expect(dialog).toBeVisible()
})

test('settings opens at #/settings and closing returns to the previous route', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const hash = () => page.evaluate(() => location.hash)
  const dialog = settingsDialog(page)
  // over an open document
  await page.locator('a.create-card.docs').click()
  await editor(page, 'docs')
  const documentHash = await hash()
  expect(documentHash).toMatch(/^#\/./)
  await page.locator('#settings-button').click()
  await expect(dialog).toBeVisible()
  await expect.poll(hash).toBe('#/settings')
  // closing returns to the document's address, with its editor in front
  await closeSettings(page)
  await expect.poll(hash).toBe(documentHash)
  await expect(page.locator('.editor-panel:not([hidden])')).toBeVisible()
  // Back closes it too
  await page.locator('#settings-button').click()
  await expect(dialog).toBeVisible()
  await expect.poll(hash).toBe('#/settings')
  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect.poll(hash).toBe(documentHash)
  // the address opens it over Home from a cold load, and closing it leaves Home
  await page.goto('about:blank')
  await page.goto('/#/settings')
  await expect(dialog).toBeVisible()
  await expect(page.locator('#home-panel')).toBeVisible()
  await closeSettings(page)
  await expect.poll(hash).toBe('#/home')
})

test('a middle click on a Home card opens a new document in the app unless the browser setting is on', async ({
  page,
  context,
  browserName,
}) => {
  test.slow()
  await page.setViewportSize({ width: 1280, height: 800 })
  let opened = 0
  context.on('page', () => opened++)
  const tabs = page.locator('.tab')
  await expect(tabs).toHaveCount(0)
  // the shell's click rule loads after the first paint (shell.md, Links to routes)
  await expect(page.locator('html[data-in-app-clicks]')).toHaveCount(1)
  // by default a middle click on a card opens its new document in a GladOffice tab
  await page.locator('a.create-card.docs').click({ button: 'middle' })
  await expect(tabs).toHaveCount(1)
  await editor(page, 'docs')
  // and so does a Ctrl or ⌘ click
  await home(page)
  await page.locator('a.create-card.code').click({ modifiers: ['ControlOrMeta'] })
  await expect(tabs).toHaveCount(2)
  await editor(page, 'code')
  // a middle click on another in-app link acts as a plain click: the gallery opens in place
  await home(page)
  await page.locator('a.card-templates.slides').click({ button: 'middle' })
  const gallery = page.getByRole('dialog', { name: 'Template library' })
  await expect(gallery).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(gallery).toBeHidden()
  // no browser tab opened
  await page.waitForTimeout(500)
  expect(opened).toBe(0)
  await expect(tabs).toHaveCount(2)

  // with the browser setting on, a middle click is the browser's: a new browser tab
  await page.locator('#settings-button').click()
  const dialog = settingsDialog(page)
  await dialog.locator('#settings-middle-click').check()
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.shell.middleClick'))).toBe(
    'browser',
  )
  await closeSettings(page)
  const popup = context.waitForEvent('page')
  // Playwright's WebKit on macOS opened no page for a middle click on a link; a ⌘ click, which
  // the setting also gives back, is one it opens (docs/testing/e2e.md, WebKit on macOS)
  const macWebKit = process.platform === 'darwin' && browserName === 'webkit'
  await page
    .locator('a.create-card.docs')
    .click(macWebKit ? { modifiers: ['Meta'] } : { button: 'middle' })
  const tab = await popup
  // a background tab starts at about:blank before it navigates to the link
  await tab.waitForURL((url) => url.protocol !== 'about:')
  expect(new URL(tab.url()).origin).toBe(new URL(page.url()).origin)
  await tab.close()
  await page.waitForTimeout(500)
  await expect(tabs).toHaveCount(2)
})

test('a choice of two lines stands beside its checkbox on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/#/settings')
  const choice = settingsDialog(page).locator('label', {
    has: page.locator('#settings-export-documents'),
  })
  await expect(choice).toBeVisible()
  const box = (await choice.locator('input').boundingBox())!
  const text = (await choice.locator('span').first().boundingBox())!
  expect(text.height).toBeGreaterThan(box.height * 1.8)
  expect(text.x).toBeGreaterThanOrEqual(box.x + box.width)
})

test('settings export and import round trip in the browser', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.evaluate(() => {
    localStorage.setItem('gladoffice.ui.userName', 'Ada')
    localStorage.setItem('gladoffice.docs.measurementUnit', 'cm')
  })
  await page.locator('#settings-button').click()
  const dialog = settingsDialog(page)
  await expect(dialog.locator('#settings-export-keys')).toHaveText(
    'AI provider keys are never exported.',
  )
  // the JSON file, saved as a download
  const saved = page.waitForEvent('download')
  await dialog.locator('#settings-export').click()
  const download = await saved
  expect(download.suggestedFilename()).toMatch(/^gladoffice-settings-\d{4}-\d{2}-\d{2}\.json$/)
  const path = await download.path()
  // documents make it a zip, with their estimated size first
  await dialog.locator('#settings-export-documents').check()
  await expect(dialog.locator('#settings-export-size')).toContainText('about')

  // the settings change, then come back from the file
  await page.evaluate(() => {
    localStorage.setItem('gladoffice.ui.userName', 'Someone else')
    localStorage.removeItem('gladoffice.docs.measurementUnit')
  })
  await dialog.locator('input[type=file]').setInputFiles(path)
  const panel = dialog.locator('#settings-import-panel')
  await expect(panel).toBeVisible()
  await expect(panel.locator('#settings-import-warning')).toHaveText(
    'This replaces your current settings for the checked categories.',
  )
  await expect(panel.getByLabel('Settings in this dialog')).toBeChecked()
  await expect(panel.getByLabel("Editors' preferences")).toBeChecked()
  await panel.locator('#settings-import-apply').click()
  await expect(panel).toBeHidden()
  expect(
    await page.evaluate(() => [
      localStorage.getItem('gladoffice.ui.userName'),
      localStorage.getItem('gladoffice.docs.measurementUnit'),
    ]),
  ).toEqual(['Ada', 'cm'])

  // a file that is not one is refused
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'other.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"hello": 1}'),
  })
  await expect(dialog.locator('#settings-import-invalid')).toHaveText(
    'This is not a GladOffice settings file.',
  )
  await closeSettings(page)
})
