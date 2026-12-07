// SPDX-License-Identifier: Apache-2.0
// The template's language on the editor library's preview page
// (docs/spec/template-semantics.md, The template's language): the preview's Language list
// chooses the template's text, and the chosen language is the text that comes in.
import { expect, test } from '@playwright/test'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import {
  chooseEditorTemplate,
  dropFile,
  fallbackFileApis,
  openEditorTemplateLibrary,
  previewEditorTemplate,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

const FLYER = 'Birdspeed Sunday Ride'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test("Replace the whole design brings the template's text in the chosen language", async ({
  page,
}) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Ride', width: 794, height: 1123 })
  doc.kind = 'design'
  doc.pages[0]!.elements = [createText({ text: 'Bike day', x: 40, y: 40, width: 700, height: 120 })]
  await dropFile(page, 'Ride.glad', gladBytes(doc), GLAD_MIME)
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  const show = frame.getByTitle('Show pages')
  if (await show.isVisible()) await show.click()

  const library = await openEditorTemplateLibrary(frame)
  const preview = await previewEditorTemplate(library, FLYER)
  // the shared Select: the trigger holds the value, the rows show while its list is open
  const language = preview.getByRole('combobox', { name: 'Language' })
  await expect(language).toBeVisible()
  // the interface language first, the original marked
  await expect(language).toHaveAttribute('value', 'en')
  await language.click()
  await expect(preview.locator('[role="option"][data-value="en"]')).toHaveText('English (original)')
  // the choices keeping content and those bringing the template's text in, side by side
  await expect(library.locator('[data-template-choice="keep-page"]')).toBeVisible()
  await expect(library.locator('[data-template-choice="page"]')).toBeVisible()

  await preview.locator('[role="option"][data-value="fr"]').click()
  // the preview shows the chosen language before the choice takes it
  await expect(preview.locator('.template-preview-stage')).toContainText('Un dimanche à vélo', {
    timeout: 30_000,
  })
  await chooseEditorTemplate(library, 'design')
  const pages = frame.locator('[data-page-thumb]')
  await expect(pages.first()).toContainText('Un dimanche à vélo', { timeout: 30_000 })
  await expect(pages.first()).not.toContainText('A slow Sunday ride')
  await expect(pages.first()).not.toContainText('Bike day')
})
