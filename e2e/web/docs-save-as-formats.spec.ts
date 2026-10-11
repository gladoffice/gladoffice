// SPDX-License-Identifier: Apache-2.0
// Save As › Save as type in Docs, and doc/odt/rtf without the converter
// (docs/spec/docs-format-entry.md). With the converter, docs-converter.spec.ts covers them.
import { expect, test } from '@playwright/test'
import JSZip from 'jszip'
import { buildBlankDocx } from '@gladoffice/docx-engine'
import { converterAvailable, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const PROBE = 'GladOffice Save As probe'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function typedDocument(page: import('@playwright/test').Page) {
  await dropFile(page, 'Formats.docx', Buffer.from(await buildBlankDocx()), DOCX)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await content.click()
  await content.pressSequentially(PROBE)
  await expect(content).toContainText(PROBE)
  return frame
}

for (const [format, check] of [
  ['md', (text: string) => expect(text.trim()).toBe(PROBE)],
  ['txt', (text: string) => expect(text).toBe(`${PROBE}\n`)],
  [
    'html',
    (text: string) => {
      expect(text).toMatch(/^<!doctype html>/)
      expect(text).toContain(`<p>${PROBE}</p>`)
      expect(text).toContain('<title>Formats</title>')
    },
  ],
] as const)
  test(`docx saves as ${format} with the right content and reopens`, async ({ page }, info) => {
    await typedDocument(page)
    const saved = await saveDownload(page, info, `Formats.${format}`, format)
    expect(saved.download.suggestedFilename()).toBe(`Formats.${format}`)
    check(new TextDecoder().decode(saved.bytes))
    // the tab now edits the saved file, still in Docs
    const tab = page.locator('.tab[aria-selected="true"]')
    await expect(tab).toContainText(`Formats.${format}`)
    const reopened = await editor(page, 'docs')
    await expect(reopened.locator('.editor-scroll .tiptap').first()).toContainText(PROBE)
    // and a later Save writes that format again
    const again = await saveDownload(page, info, `Formats-again.${format}`)
    expect(again.download.suggestedFilename()).toBe(`Formats.${format}`)
    expect(new TextDecoder().decode(again.bytes)).toContain(PROBE)
  })

test('docx saves as dotx with the template content type and reopens', async ({ page }, info) => {
  await typedDocument(page)
  const saved = await saveDownload(page, info, 'Formats.dotx', 'dotx')
  expect(saved.download.suggestedFilename()).toBe('Formats.dotx')
  const zip = await JSZip.loadAsync(saved.bytes)
  expect(await zip.file('[Content_Types].xml')!.async('string')).toContain(
    'wordprocessingml.template.main+xml',
  )
  expect(await zip.file('word/document.xml')!.async('string')).toContain(PROBE)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Formats.dotx')
  const reopened = await editor(page, 'docs')
  await expect(reopened.locator('.editor-scroll .tiptap').first()).toContainText(PROBE)
})

test('the Save as type chooser cancels cleanly and names what a format loses', async ({ page }) => {
  const frame = await typedDocument(page)
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Save As…/ }).click()
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).toBeVisible()
  await expect(chooser.locator('select')).toHaveValue('docx')
  await expect(chooser.locator('.save-format-notice')).toHaveText('')
  await chooser.locator('select').selectOption('txt')
  await expect(chooser.locator('.save-format-notice')).toContainText('formatting')
  // doc, odt and rtf are listed only when the converter can write them here
  const converted = (await converterAvailable(page))
    ? ['Word 97–2003 Document (.doc)', 'OpenDocument Text (.odt)', 'Rich Text Format (.rtf)']
    : []
  await expect(chooser.locator('select option')).toHaveText([
    'Word Document (.docx)',
    'Word Macro-Enabled Document (.docm)',
    'Word Template (.dotx)',
    'Word Macro-Enabled Template (.dotm)',
    ...converted,
    'Plain Text (.txt)',
    'Markdown (.md)',
    'Web Page (.html)',
  ])
  await chooser.getByRole('button', { name: 'Cancel' }).click()
  await expect(chooser).toBeHidden()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Formats.docx')
  await expect(page.locator('.notice-error')).toHaveCount(0)
})

for (const [extension, mime] of [
  ['rtf', 'application/rtf'],
  ['odt', 'application/vnd.oasis.opendocument.text'],
] as const)
  test(`${extension} shows the unavailable converter message cleanly`, async ({ page }) => {
    test.skip(await converterAvailable(page), 'the converter is available here')
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await dropFile(page, `Legacy.${extension}`, Buffer.from('{\\rtf1 Legacy}'), mime)
    const panel = page.locator('.editor-panel:not([hidden]) .editor-error')
    await expect(panel).toBeVisible()
    await expect(panel).toContainText(
      'This format needs the document converter, which is not available in this build.',
    )
    expect(errors).toEqual([])
  })
