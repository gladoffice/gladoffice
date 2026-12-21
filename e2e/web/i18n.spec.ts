// SPDX-License-Identifier: Apache-2.0
// The interface follows the browser language until the reader picks one. A pick
// switches the shell, open editors and the AI settings live, without a reload.
import { expect, test, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import arStrings from '../../apps/web/src/i18n/ar'
import deStrings from '../../apps/web/src/i18n/de'
import zhStrings from '../../apps/web/src/i18n/zh'
import { appMounted, dropFile, editor, fallbackFileApis, homeCardName } from './helpers'
import { openPdf } from './pdf-helpers'

async function newDocFile(page: Page, action: string) {
  await page.getByRole('link', { name: homeCardName(action) }).click()
  const frame = page.frameLocator('iframe[data-editor-kind="docs"]').last()
  await expect(frame.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  return frame
}

async function chooseLanguage(page: Page, name: string): Promise<void> {
  await page.locator('#language-button').click()
  await page.getByRole('menuitemradio', { name, exact: true }).click()
}

test.describe('a Chinese browser', () => {
  test.use({ locale: 'zh-CN' })

  test('gets GladOffice in Chinese, editors included', async ({ page }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(zhStrings.slogan)
    const frame = await newDocFile(page, '新建文档')
    await expect(frame.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expect(frame.locator('.gladoffice-file-menu-trigger')).toHaveText('文件')
    await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(/未命名/)
  })

  test('sees the AI settings in Chinese', async ({ page }) => {
    await page.goto('/')
    await page.locator('#ai-button').click()
    // the settings are the dock's key tab, a form with no heading of its own (ai.md, Where
    // they show)
    await expect(page.getByRole('tab', { name: zhStrings.aiKeyTab })).toBeVisible()
    await expect(
      page.locator('#ai-panel').getByRole('button', { name: '使用这些设置' }),
    ).toBeVisible()
  })
})

test.describe('an Arabic browser', () => {
  test.use({ locale: 'ar' })

  test('lays the interface out right to left', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(arStrings.slogan)
    // The brand starts the header on the right; the tools end it on the left.
    const brand = await page.locator('.brand').boundingBox()
    const tools = await page.locator('.shell-tools').boundingBox()
    expect(brand!.x).toBeGreaterThan(tools!.x)
  })
})

test('the language menu opens on hover and on tap', async ({ page }) => {
  await page.goto('/')
  const menu = page.getByRole('menu', { name: 'Language' })
  await page.locator('#language-button').hover()
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await page.mouse.move(5, 400)
  await expect(menu).toHaveCount(0)
  // A tap (no hover) toggles it.
  await page.locator('#language-button').dispatchEvent('pointerdown', { pointerType: 'touch' })
  await page.locator('#language-button').dispatchEvent('click')
  await expect(menu).toBeVisible()
})

test('a chosen language switches live and is remembered', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
  // Any reload would reset this marker.
  await page.evaluate(
    () => ((window as Window & { gladofficeMarker?: number }).gladofficeMarker = 1),
  )
  await chooseLanguage(page, 'Deutsch')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(deStrings.slogan)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de-DE')
  expect(
    await page.evaluate(() => (window as Window & { gladofficeMarker?: number }).gladofficeMarker),
  ).toBe(1)
  await page.reload()
  await expect(page.getByRole('link', { name: homeCardName('Neues Dokument') })).toBeVisible()
})

test('switching language keeps unsaved work in place and updates the editor', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await frame.locator('.tiptap p').first().click()
  await page.keyboard.type('kept across languages')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  const dialogs: string[] = []
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type())
    void dialog.accept()
  })
  await chooseLanguage(page, 'Français')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr-FR')
  await expect(frame.locator('.gladoffice-file-menu-trigger')).toHaveText('Fichier')
  await expect(frame.locator('html')).toHaveAttribute('lang', 'fr-FR')
  await expect(frame.locator('.tiptap').first()).toContainText('kept across languages')
  await expect(page.locator('.tab.is-dirty[aria-selected="true"]')).toHaveCount(1)
  expect(dialogs).toEqual([])
})

test('switching language updates shortcut labels live', async ({ page }) => {
  // a Mac shows the same glyphs in every language: the names that change are the PC keyboard's
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'Linux x86_64' })
    Object.defineProperty(navigator, 'userAgentData', { get: () => undefined })
  })
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await expect(frame.getByRole('menuitem').filter({ hasText: 'Ctrl+Shift+S' })).toBeVisible()
  await page.keyboard.press('Escape')

  await chooseLanguage(page, 'Français')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await expect(frame.getByRole('menuitem').filter({ hasText: 'Ctrl+Maj+S' })).toBeVisible()
  await page.keyboard.press('Escape')
  await frame.locator('.tiptap').first().click()
  await page.keyboard.press('Control+/')
  const shortcuts = frame.locator('[data-shortcuts-dialog]')
  await expect(shortcuts.locator('kbd').filter({ hasText: /^Ctrl\+Entrée$/ })).toBeVisible()
  await expect(shortcuts.locator('kbd').filter({ hasText: /^Ctrl\+Maj\+S$/ })).toBeVisible()

  await chooseLanguage(page, 'Deutsch')
  await expect(shortcuts.locator('kbd').filter({ hasText: /^Strg\+Eingabetaste$/ })).toBeVisible()
  await expect(shortcuts.locator('kbd').filter({ hasText: /^Strg\+Umschalt\+S$/ })).toBeVisible()
})

test('French Letter paper is labelled Lettre US and changes the page size', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await chooseLanguage(page, 'Français')
  await frame.locator('[data-ribbon-tab="layout"]').click()
  await frame.locator('[data-page-menu="paper"]').click()
  await frame.locator('.layout-menu button').filter({ hasText: 'Lettre US' }).click()
  await frame.locator('[data-page-menu="paper"]').click()
  await expect(
    frame.locator('.layout-menu button').filter({ hasText: 'Lettre US' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
})

test('Ctrl+K opens the command palette and runs a command', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await appMounted(page)
  await page.keyboard.press('ControlOrMeta+k')
  const palette = page.getByRole('dialog', { name: 'Commands' })
  await expect(palette).toBeVisible()
  await page.keyboard.type('new text')
  await page.keyboard.press('Enter')
  await expect(palette).toBeHidden()
  const code = await editor(page, 'code')
  // From inside an in-page editor…
  await code.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette).toBeVisible()
  await page.keyboard.press('Escape')
  // …and from an island that has no Ctrl+K of its own (PDF), which forwards it.
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  const pdf = await openPdf(page)
  await pdf.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette).toBeVisible()
})

test("an editor's own Ctrl+K wins over the command palette", async ({ page }) => {
  test.slow()
  await fallbackFileApis(page)
  await page.goto('/')
  const palette = page.getByRole('dialog', { name: 'Commands' })
  // Docs: Ctrl+K inserts a link, as in Word.
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  const docs = page.frameLocator('iframe[data-editor-kind="docs"]')
  await docs.locator('.tiptap').first().click()
  await page.keyboard.press('ControlOrMeta+k')
  await expect(docs.locator('.modal')).toBeVisible()
  await expect(palette).toBeHidden()
  await page.keyboard.press('Escape')
  // Design: Ctrl+K opens the artboard editors' command search (docs/spec/command-search.md).
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page.locator('.create-card.design').click()
  const design = await editor(page, 'design')
  await design.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ControlOrMeta+k')
  await expect(design.locator('.gladoffice-command-search')).toBeVisible()
  await expect(palette).toBeHidden()
})

test('switching language updates an in-page editor live', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.code').click()
  const code = await editor(page, 'code')
  await code.locator('.cm-content').click()
  await page.keyboard.type('still here')
  await chooseLanguage(page, 'Français')
  await expect(code.locator('.gladoffice-file-menu-trigger')).toHaveText('Fichier')
  await expect(code.locator('.cm-content')).toContainText('still here')
})

test('Sheets chrome follows language and theme live', async ({ page }) => {
  await fallbackFileApis(page)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  await page.evaluate(
    () => ((window as Window & { gladofficeMarker?: number }).gladofficeMarker = 1),
  )
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const tabs = frame.locator('.ribbon-tabs')
  await expect(tabs.getByRole('button', { name: 'Home', exact: true })).toBeVisible()
  await tabs.getByRole('button', { name: 'Data', exact: true }).click()
  await expect(frame.locator('[data-ribbon-body] [aria-label="Sort & Filter"]')).toBeVisible()
  await chooseLanguage(page, 'Français')
  await expect(frame.locator('.gladoffice-file-menu-trigger')).toHaveText('Fichier')
  await expect(tabs.getByRole('button', { name: 'Accueil', exact: true })).toBeVisible()
  // The open tab and its band stay where they were, now in French.
  await expect(tabs.getByRole('button', { name: 'Données', exact: true })).toHaveClass(/active/)
  await expect(frame.locator('[data-ribbon-body] [aria-label="Trier et filtrer"]')).toBeVisible()
  await expect(frame.locator('html')).toHaveAttribute('lang', 'fr-FR')
  expect(
    await page.evaluate(() => (window as Window & { gladofficeMarker?: number }).gladofficeMarker),
  ).toBe(1)
  const header = frame.locator('.excel-header')
  const light = await header.evaluate((node) => getComputedStyle(node).backgroundColor)
  await page.locator('#theme-button').click()
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect
    .poll(() => header.evaluate((node) => getComputedStyle(node).backgroundColor))
    .not.toBe(light)
})

test.describe('a German browser', () => {
  test.use({ locale: 'de-DE', colorScheme: 'light' })

  test('PDF UI follows language and theme', async ({ page }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    const document = await PDFDocument.create()
    document.addPage([300, 300])
    await dropFile(page, 'sprache.pdf', Buffer.from(await document.save()), 'application/pdf')
    const frame = await editor(page, 'pdf')
    await expect(frame.locator('.gladoffice-file-menu-trigger')).toHaveText('Datei')
    await expect(frame.getByTestId('tab-home')).toHaveText('Start')
    await expect(frame.getByTestId('tab-convert')).toHaveText('Konvertieren')
    // the ribbon's one chrome background is on the File row's parent (shell.md, Ribbon tabs)
    const ribbon = frame.getByRole('tablist').locator('../..')
    const light = await ribbon.evaluate((node) => getComputedStyle(node).backgroundColor)
    await page.locator('#theme-button').click()
    await expect(frame.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect
      .poll(() => ribbon.evaluate((node) => getComputedStyle(node).backgroundColor))
      .not.toBe(light)
    // The page itself is document content and keeps its paper colour.
    await expect(frame.getByTestId('page-0')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  })
})
