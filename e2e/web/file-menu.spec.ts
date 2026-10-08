// SPDX-License-Identifier: Apache-2.0
// Every editor offers the same File menu on every platform, with shortcuts
// written for that platform.
import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { editor, fallbackFileApis, openFile, type Kind } from './helpers'

async function emulatePlatform(page: Page, platform: string): Promise<void> {
  await page.addInitScript((value) => {
    Object.defineProperty(navigator, 'platform', { get: () => value })
    Object.defineProperty(navigator, 'userAgentData', { get: () => undefined })
  }, platform)
}

const created: { kind: Kind; action: string }[] = [
  { kind: 'docs', action: 'New Doc' },
  { kind: 'sheets', action: 'New Sheet' },
  { kind: 'slides', action: 'New Slides' },
  { kind: 'markdown', action: 'New Markdown' },
  { kind: 'html', action: 'New HTML' },
]

for (const [platform, open, saveAs] of [
  ['Linux x86_64', 'Ctrl+O', 'Ctrl+Shift+S'],
  ['MacIntel', '⌘O', '⇧⌘S'],
] as const) {
  test(`every editor has a File menu on ${platform}`, async ({ page }, testInfo) => {
    await emulatePlatform(page, platform)
    await fallbackFileApis(page)
    await page.goto('/')
    const document = await PDFDocument.create()
    document.addPage([300, 300])
    const pdf = testInfo.outputPath('file-menu.pdf')
    await writeFile(pdf, await document.save())
    for (const item of [...created, { kind: 'pdf' as const, action: '' }]) {
      await page.getByRole('button', { name: 'GladOffice home' }).click()
      if (item.kind === 'pdf') await openFile(page, pdf)
      else await page.getByRole('button', { name: item.action, exact: true }).click()
      const frame = await editor(page, item.kind)
      await frame.locator('.gladoffice-file-menu-trigger').click()
      const menu = frame.getByRole('menu')
      await expect(menu.getByRole('menuitem', { name: /^Open…/ })).toContainText(open)
      await expect(menu.getByRole('menuitem', { name: /^Save(?! As)/ })).toBeVisible()
      await expect(menu.getByRole('menuitem', { name: /^Save As…/ })).toContainText(saveAs)
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
    }
  })
}

test('File > Open asks for a file from inside an editor', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Markdown', exact: true }).click()
  const frame = await editor(page, 'markdown')
  const chooser = page.waitForEvent('filechooser')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Open…/ }).click()
  expect(await chooser).toBeTruthy()
})
