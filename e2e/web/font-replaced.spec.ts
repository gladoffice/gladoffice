// SPDX-License-Identifier: Apache-2.0
// Fonts that will be replaced (docs/spec/font-embedding.md, 10): Save As and Export name the
// fonts drawn here in another face before anything is written, with Continue and Cancel.
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { GLAD_MIME, gladBytes } from './glad-file'
import { dropFile, editor, fallbackFileApis, fileMenuItem, pickMenu, saveDownload } from './helpers'

/** A family no machine has. */
const MISSING = 'GladOffice Nowhere Sans'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function docxNaming(page: Page, font: string) {
  const bytes = await buildDocx({
    bodyXml: `<w:p><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr><w:t>Replaced probe</w:t></w:r></w:p>`,
  })
  await dropFile(page, 'Replaced.docx', Buffer.from(bytes), DOCX)
  const frame = await editor(page, 'docs')
  await expect(frame.getByText('Replaced probe')).toBeVisible()
  return frame
}

/** Save As with a format chosen, up to the shell's question; null when no question came. */
async function saveAsAsking(page: Page, format: string) {
  const downloads: unknown[] = []
  page.on('download', (download) => downloads.push(download))
  await fileMenuItem(page, /^Save As…/)
  const chooser = page.locator('#save-format-dialog')
  await pickMenu(chooser, format)
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  return downloads
}

test('Save As of a docx naming a missing font asks first and Cancel keeps the file unwritten', async ({
  page,
}, testInfo) => {
  await docxNaming(page, MISSING)
  // Docs' PDF is an Export; of its Save As formats, HTML draws the text
  const downloads = await saveAsAsking(page, 'html')
  const question = page.locator('#confirm-dialog')
  await expect(question).toBeVisible()
  await expect(question).toContainText('These fonts aren’t available here and will be replaced:')
  await expect(question).toContainText(`${MISSING} →`)
  await question.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(question).toBeHidden()
  expect(downloads).toHaveLength(0)
  // Continue writes the page
  const next = page.waitForEvent('download')
  await saveAsAsking(page, 'html')
  await question.getByRole('button', { name: 'Continue', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toBe('Replaced.html')
  await download.saveAs(testInfo.outputPath('Replaced.html'))
})

test('Save As to a format that keeps font names asks nothing', async ({ page }, testInfo) => {
  await docxNaming(page, MISSING)
  const saved = await saveDownload(page, testInfo, 'Replaced.md', 'md')
  expect(saved.download.suggestedFilename()).toBe('Replaced.md')
  await expect(page.locator('#confirm-dialog')).toBeHidden()
})

test("Docs' own Export PDF asks with Continue in the shell's dialog, once per open document", async ({
  page,
}) => {
  await docxNaming(page, MISSING)
  await fileMenuItem(page, /^Export PDF/)
  const question = page.locator('#confirm-dialog')
  await expect(question).toContainText(`${MISSING} →`)
  await expect(question.getByRole('button', { name: 'Continue', exact: true })).toBeVisible()
  await question.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(question).toBeHidden()
  // Cancel remembers nothing; Continue holds for the open document
  const first = page.waitForEvent('download', { timeout: 150_000 })
  await fileMenuItem(page, /^Export PDF/)
  await question.getByRole('button', { name: 'Continue', exact: true }).click()
  await first
  // the download comes only if no question holds the second export
  const second = page.waitForEvent('download', { timeout: 150_000 })
  await fileMenuItem(page, /^Export PDF/)
  await second
  await expect(question).toBeHidden()
})

test("a design's PDF export naming a missing font asks first", async ({ page }) => {
  const doc = createDocument({ width: 1080, height: 1080 })
  doc.pages[0]!.elements = [
    createText({ text: 'Replaced probe', fontFamily: MISSING, fontSize: 64, x: 80, y: 120 }),
  ]
  await dropFile(page, 'Replaced.glad', gladBytes(doc), GLAD_MIME)
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  await expect(frame.getByText('Replaced probe').first()).toBeVisible({ timeout: 30_000 })
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as PDF').click()
  const downloads: unknown[] = []
  page.on('download', (download) => downloads.push(download))
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const question = page.locator('#confirm-dialog')
  await expect(question).toContainText(`${MISSING} → a similar font`)
  await question.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(question).toBeHidden()
  expect(downloads).toHaveLength(0)
})
