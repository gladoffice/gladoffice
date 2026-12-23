// SPDX-License-Identifier: Apache-2.0
// The shell's file keys on a Docs tab, each checked by the file it opens or writes:
// Ctrl+O (and File › Open…) opens the chosen file, Ctrl+S saves the document,
// Ctrl+Shift+S asks for the type and writes it (docs/spec/shell.md, File menu).
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, pickMenu } from './helpers'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

async function typedDocument(page: Page, words: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Keys document</w:t></w:r></w:p>' })
  await dropFile(page, 'Keys.docx', Buffer.from(bytes), DOCX)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await content.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(words)
  await expect(content).toContainText(words)
  return content
}

async function opened(page: Page, open: () => Promise<void>) {
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Chosen by the picker</w:t></w:r></w:p>',
  })
  const chooser = page.waitForEvent('filechooser')
  await open()
  await (
    await chooser
  ).setFiles({ name: 'Chosen.docx', mimeType: DOCX, buffer: Buffer.from(bytes) })
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Chosen.docx')
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap').first()).toContainText(
    'Chosen by the picker',
  )
}

test('Docs Ctrl+O opens the chosen Word file in a new tab', async ({ page }) => {
  await typedDocument(page, ' before open')
  await opened(page, () => page.keyboard.press('Control+o'))
})

test('Docs File › Open… opens the chosen Word file in a new tab', async ({ page }) => {
  test.slow()
  await typedDocument(page, ' before open')
  const frame = await editor(page, 'docs')
  await opened(page, async () => {
    await frame.locator('[data-command="file-menu.trigger"]').click()
    await frame.locator('[data-command="file-menu.open"]').click()
  })
})

test('Docs Ctrl+S saves the edited document as Word', async ({ page }, info) => {
  await typedDocument(page, ' saved with the key')
  const next = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await next
  expect(download.suggestedFilename()).toBe('Keys.docx')
  const path = info.outputPath('Keys-saved.docx')
  await download.saveAs(path)
  const zip = await JSZip.loadAsync(await readFile(path))
  expect(await zip.file('word/document.xml')!.async('string')).toContain('saved with the key')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('Docs Ctrl+Shift+S asks for the type and writes the chosen one', async ({ page }, info) => {
  await typedDocument(page, ' saved as Markdown')
  const next = page.waitForEvent('download')
  await page.keyboard.press('Control+Shift+s')
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).toBeVisible()
  await pickMenu(chooser.locator('[data-command="dialog.save-format.type"]'), 'md')
  await chooser.locator('[data-command="dialog.save-format"]').click()
  const download = await next
  expect(download.suggestedFilename()).toBe('Keys.md')
  const path = info.outputPath('Keys.md')
  await download.saveAs(path)
  expect(await readFile(path, 'utf8')).toContain('Keys document saved as Markdown')
  // a text type is a copy: the tab keeps its Word file
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Keys.docx')
})
