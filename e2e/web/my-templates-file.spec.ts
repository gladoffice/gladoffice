// SPDX-License-Identifier: Apache-2.0
// My templates (Slides) outlive the browser's data (docs/spec/editors/design-slides-more.md,
// My templates (Slides)): File › Save as template writes a template file as well as the
// browser copy; with the browser's data cleared, File › Open template file… brings the file
// back as one of My templates, on the template library's preview, and it applies from there.
import { readFile } from 'node:fs/promises'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import {
  chooseEditorTemplate,
  dropFile,
  editor,
  fallbackFileApis,
  openEditorTemplateLibrary,
} from './helpers'
import { GLAD_MIME, gladBytes, gladDocument } from './glad-file'

const TITLE = 'Northwind brand title'

/** a File menu entry of the deck */
async function fileMenu(frame: FrameLocator, name: string) {
  await frame.locator('.gladoffice-file-menu-trigger').first().click()
  await frame.getByRole('menuitem', { name }).click()
}

/** the library's My templates entry (listed first, only while there are some) */
const myTemplates = (frame: FrameLocator) =>
  frame
    .locator('[data-template-library] [data-gallery-frame] aside nav .category-link')
    .filter({ hasText: /^My templates/ })

/** The browser's data cleared: the app's IndexedDB database deleted with no page open. */
async function clearBrowserData(page: Page): Promise<Page> {
  const context = page.context()
  const origin = new URL(page.url()).origin
  await page.close()
  const blank = await context.newPage()
  // a page of the app's origin that is not the app; a plain-text one, which every browser
  // shows (Firefox downloads the web manifest instead)
  await blank.goto(`${origin}/robots.txt`)
  const outcome = await blank.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const request = indexedDB.deleteDatabase('gladoffice-browser-v1')
        // blocked is no outcome: the closed page's connection may take a moment to go, and
        // success follows then
        request.onsuccess = () => resolve('deleted')
        request.onerror = () => resolve('error')
      }),
  )
  expect(outcome).toBe('deleted')
  await blank.evaluate(() => localStorage.clear())
  return blank
}

test('save as template, clear the browser copy, open the template file and apply it', async ({
  page,
}, testInfo) => {
  test.slow()
  await page.setViewportSize({ width: 1440, height: 900 })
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

  // File › Save as template: a browser copy and a template file
  const download = page.waitForEvent('download')
  await fileMenu(frame, 'Save as template')
  const file = await download
  expect(file.suggestedFilename()).toBe('Northwind template.glad')
  const path = testInfo.outputPath('Northwind template.glad')
  await file.saveAs(path)
  const saved = await gladDocument(await readFile(path))
  expect(saved).toMatchObject({ kind: 'deck', name: 'Northwind' })
  expect(JSON.stringify(saved.pages)).toContain(TITLE)
  // the browser copy: My templates, first in the deck's library, with the one template
  let library = await openEditorTemplateLibrary(frame)
  await expect(myTemplates(frame)).toHaveCount(1)
  await myTemplates(frame).click()
  await expect(library.getByTestId('template-card')).toHaveCount(1)
  await frame.locator('[data-command="library.Close"]').click()
  await expect(library).toBeHidden()

  // the browser's data cleared: no My templates in a new presentation
  page = await clearBrowserData(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.slides').click()
  frame = await editor(page, 'slides')
  library = await openEditorTemplateLibrary(frame)
  await expect(library.getByTestId('template-card').first()).toBeVisible({ timeout: 30_000 })
  await expect(myTemplates(frame)).toHaveCount(0)
  await frame.locator('[data-command="library.Close"]').click()
  await expect(library).toBeHidden()

  // File › Open template file… opens the library on its preview; a new deck of empty
  // placeholders takes it whole, and it is cached again
  const chooser = page.waitForEvent('filechooser')
  await fileMenu(frame, 'Open template file…')
  await (await chooser).setFiles(path)
  await expect(library.locator('.template-preview')).toBeVisible({ timeout: 30_000 })
  await expect(
    library.locator('.template-preview').getByRole('heading', { name: 'Northwind', exact: true }),
  ).toBeVisible()
  await chooseEditorTemplate(library, 'use')
  await expect(frame.getByText(TITLE).first()).toBeVisible()
  library = await openEditorTemplateLibrary(frame)
  await expect(myTemplates(frame)).toHaveCount(1)
  await myTemplates(frame).click()
  await expect(library.getByTestId('template-card')).toHaveCount(1)
  await expect(library.getByTestId('template-card').first()).toHaveAttribute(
    'title',
    /^Northwind — /,
  )
})
