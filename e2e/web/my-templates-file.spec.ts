// SPDX-License-Identifier: Apache-2.0
// My templates (Slides) outlive the browser's data (docs/spec/editors/design-slides-more.md,
// My templates (Slides)): Save as template writes a template file as well as the browser
// copy; with the browser's data cleared, Open template file… brings the file back as a
// template and applies it.
import { readFile } from 'node:fs/promises'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes, gladDocument } from './glad-file'

const TITLE = 'Northwind brand title'

async function templatesPanel(frame: FrameLocator) {
  const mine = frame.locator('[data-my-templates]')
  await expect(async () => {
    if (!(await mine.isVisible()))
      await frame.getByRole('button', { name: 'Templates', exact: true }).first().click()
    await expect(mine).toBeVisible({ timeout: 2000 })
  }).toPass()
  return mine
}

/** The browser's data cleared: the app's IndexedDB database deleted with no page open. */
async function clearBrowserData(page: Page): Promise<Page> {
  const context = page.context()
  const origin = new URL(page.url()).origin
  await page.close()
  const blank = await context.newPage()
  await blank.goto(`${origin}/manifest.webmanifest`)
  const outcome = await blank.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const request = indexedDB.deleteDatabase('gladoffice-browser-v1')
        request.onsuccess = () => resolve('deleted')
        request.onerror = () => resolve('error')
        request.onblocked = () => resolve('blocked')
      }),
  )
  expect(outcome).toBe('deleted')
  await blank.evaluate(() => localStorage.clear())
  return blank
}

test('save as template, clear the browser copy, open the template file and apply it', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  await fallbackFileApis(page)
  await page.goto('/')
  const deck = { ...createDocument({ name: 'Northwind', width: 1920, height: 1080 }) }
  deck.kind = 'deck'
  deck.pages[0]!.background = '#123456'
  deck.pages[0]!.elements = [
    createText({ text: TITLE, x: 100, y: 100, width: 1200, height: 160, color: '#ffffff' }),
  ]
  await dropFile(page, 'Northwind.glad', gladBytes(deck), GLAD_MIME)
  let frame = await editor(page, 'slides')
  let mine = await templatesPanel(frame)
  // the web says where the browser copies live
  await expect(mine.locator('[data-my-templates-note]')).toBeVisible()

  // Save as template: a browser copy and a template file
  await mine.getByLabel('Template name').fill('Northwind style')
  const download = page.waitForEvent('download')
  await mine.getByRole('button', { name: 'Save as template' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('Northwind style template.glad')
  const path = testInfo.outputPath('Northwind style template.glad')
  await file.saveAs(path)
  await expect(mine.locator('[data-my-template]')).toHaveCount(1)
  const saved = await gladDocument(await readFile(path))
  expect(saved).toMatchObject({ kind: 'deck', name: 'Northwind style' })
  expect(JSON.stringify(saved.pages)).toContain(TITLE)

  // the browser's data cleared: My templates is empty in a new presentation
  page = await clearBrowserData(page)
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.slides').click()
  frame = await editor(page, 'slides')
  mine = await templatesPanel(frame)
  await expect(mine.locator('[data-my-template]')).toHaveCount(0)

  // Open template file… applies it as a library template does, and caches it again
  const chooser = page.waitForEvent('filechooser')
  await mine.getByRole('button', { name: 'Open template file…' }).click()
  await (await chooser).setFiles(path)
  const dialog = frame.getByRole('alertdialog', { name: 'Use this template' })
  const replace = dialog.getByRole('button', { name: /Replace the whole design/ })
  // a new deck of empty placeholders takes the template whole, without asking
  const title = frame.getByText(TITLE).first()
  await expect(title.or(replace)).toBeVisible()
  if (await replace.isVisible()) await replace.click()
  await expect(title).toBeVisible()
  await expect(mine.locator('[data-my-template]')).toHaveCount(1)
  await expect(mine.locator('[data-my-template]')).toContainText('Northwind style')
})
