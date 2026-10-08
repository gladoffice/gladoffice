// SPDX-License-Identifier: Apache-2.0
// The interface follows the browser language until the reader picks one; the
// choice reaches every editor, the AI settings and right-to-left layout.
import { expect, test, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { dropFile, editor, fallbackFileApis } from './helpers'

async function newDocFile(page: Page, action: string) {
  await page.getByRole('button', { name: action, exact: true }).click()
  const frame = page.frameLocator('iframe[data-editor-kind="docs"]').last()
  await expect(frame.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  return frame
}

test.describe('a Chinese browser', () => {
  test.use({ locale: 'zh-CN' })

  test('gets GladOffice in Chinese, editors included', async ({ page }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('今天想创作点什么？')
    await expect(page.locator('#language-select')).toHaveValue('zh')
    const frame = await newDocFile(page, '新建文档')
    await expect(frame.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expect(frame.locator('.gladoffice-file-menu-trigger')).toHaveText('文件')
    await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(/未命名/)
  })

  test('sees the AI settings in Chinese', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'AI 设置', exact: true }).click()
    await expect(page.locator('#ai-panel').getByText('AI 服务商与本地密钥设置')).toBeVisible()
  })
})

test.describe('an Arabic browser', () => {
  test.use({ locale: 'ar' })

  test('lays the interface out right to left', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('ماذا ستصنع اليوم؟')
    // The brand starts the header on the right; the tools end it on the left.
    const brand = await page.locator('.brand').boundingBox()
    const tools = await page.locator('.shell-tools').boundingBox()
    expect(brand!.x).toBeGreaterThan(tools!.x)
  })
})

test('a chosen language replaces the browser language and is remembered', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
  await page.locator('#language-select').selectOption('de')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Was erschaffen Sie heute?')
  await expect(page.locator('html')).toHaveAttribute('lang', 'de-DE')
  await page.reload()
  await expect(page.locator('#language-select')).toHaveValue('de')
  await expect(page.getByRole('button', { name: 'Neues Dokument', exact: true })).toBeVisible()
})

test('switching language with unsaved work asks once and keeps the work', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Doc', exact: true }).click()
  const frame = await editor(page, 'docs')
  await frame.locator('.tiptap p').first().click()
  await page.keyboard.type('kept across languages')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  const dialogs: string[] = []
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type())
    void dialog.accept()
  })
  await page.locator('#language-select').selectOption('fr')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr-FR')
  expect(dialogs).toEqual(['confirm'])
  // The document comes back as the active tab, now with a French editor.
  await expect(page.locator('.tab.is-dirty[aria-selected="true"]')).toHaveCount(1)
  const restored = page.frameLocator('iframe[data-editor-kind="docs"]').last()
  await expect(restored.locator('.gladoffice-file-menu-trigger')).toHaveText('Fichier')
  await expect(restored.locator('.tiptap').first()).toContainText('kept across languages')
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
    const ribbon = frame.getByRole('tablist').locator('..')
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
