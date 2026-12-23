// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { independentlyReadPdfText } from './pdf-helpers'

async function openDocument(page: Page, readOnly = false) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>First printed page</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Second printed page</w:t></w:r></w:p>',
    sectPrExtra: '<w:headerReference w:type="default" r:id="rIdHeader"/>',
    extraRels:
      '<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' +
      (readOnly
        ? '<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>'
        : ''),
    extraParts: [
      {
        path: 'word/header1.xml',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
        xml: '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Print header </w:t></w:r><w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:hdr>',
      },
      ...(readOnly
        ? [
            {
              path: 'word/settings.xml',
              contentType:
                'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
              xml: '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:documentProtection w:edit="readOnly" w:enforcement="1"/></w:settings>',
            },
          ]
        : []),
    ],
  })
  await dropFile(
    page,
    'Print.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  await expect(content).toContainText('Second printed page')
  return { frame, content }
}

test('Docs print browser preserves ranges and cancellation without changing content', async ({
  page,
}) => {
  const { frame, content } = await openDocument(page)
  // Pagination widgets contain repeated header text, outside the authored body.
  const paragraphs = content.locator(':scope > p')
  const before = await paragraphs.allTextContents()
  expect(before).toEqual(['First printed page', 'Second printed page'])
  // window.print() reports nothing back: record the sheets it would print
  await frame.locator('.app').evaluate((app) => {
    window.print = () => {
      const preview = app.querySelector(':scope > .pagination-preview')!
      const selected = [...preview.querySelectorAll<HTMLElement>('.pv-page:not(.pv-print-skip)')]
      app.setAttribute(
        'data-selected-print-pages',
        selected.map((sheet) => sheet.dataset.pvPage).join(','),
      )
    }
  })
  await content.click()
  await page.keyboard.press('ControlOrMeta+p')
  const dialog = frame.getByRole('dialog', { name: 'Print', exact: true })
  await expect(dialog.locator('.print-preview-nav')).toContainText('1 / 2')
  await dialog.getByRole('radio', { name: 'Custom range', exact: true }).check()
  const range = dialog.getByPlaceholder('e.g. 1,3,5-8')
  await range.fill('3')
  await expect(dialog.getByRole('button', { name: 'Print', exact: true })).toBeDisabled()
  await range.fill('2')
  const notice = page
    .locator('#notices .notice')
    .filter({ hasText: 'A new version of GladOffice is available. Reload to use it.' })
  if (await notice.isVisible())
    await notice.getByRole('button', { name: 'Dismiss notification' }).click()
  await dialog.getByRole('button', { name: 'Print', exact: true }).click()
  await expect(frame.locator('.app')).toHaveAttribute('data-selected-print-pages', '1')
  // printing closes the dialog and the preview it opened
  await expect(dialog).toHaveCount(0)
  await expect(frame.locator('.pagination-preview')).toHaveCount(0)
  // a cancelled print changes nothing either
  await content.click()
  await page.keyboard.press('ControlOrMeta+p')
  await expect(dialog.locator('.print-preview-nav')).toContainText('1 / 2')
  await dialog.getByRole('radio', { name: 'Custom range', exact: true }).focus()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(frame.locator('.pagination-preview')).toHaveCount(0)
  await expect(content).toBeFocused()
  await expect(paragraphs).toHaveText(before)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('Docs preview browser keeps rich page content, exports a PDF and prints', async ({
  page,
}, testInfo) => {
  test.slow()
  const { frame } = await openDocument(page)
  await frame.locator('.app').evaluate((app) => {
    window.print = () => {
      app.setAttribute('data-browser-print', 'called')
    }
  })
  await frame.getByText('View', { exact: true }).first().click()
  await frame.getByRole('button', { name: 'Page Preview', exact: true }).click()
  const preview = frame.locator('.pagination-preview')
  await expect(preview.locator('.pv-page')).toHaveCount(2)
  await expect(preview.locator('.pv-page').nth(0).locator('.page-hf-header')).toContainText(
    'Print header 1',
  )
  await expect(preview.locator('.pv-page').nth(1).locator('.page-hf-header')).toContainText(
    'Print header 2',
  )
  await expect(preview.locator('.pv-page').first()).toHaveAttribute('inert', '')
  await expect(preview.locator('.pv-scroll')).toHaveAttribute('aria-hidden', 'true')
  await expect(preview.locator('.pv-content strong').first()).toContainText('First printed page')
  // the preview's Export PDF writes the PDF itself, the same as File › Export PDF
  const next = page.waitForEvent('download', { timeout: 150_000 })
  await preview.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toBe('Print.pdf')
  const path = testInfo.outputPath('Print.pdf')
  await download.saveAs(path)
  const bytes = await readFile(path)
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  const text = await independentlyReadPdfText(bytes)
  expect(text).toContain('First printed page')
  expect(text).toContain('Second printed page')
  await expect(frame.locator('.status-msg')).toContainText('Print.pdf')
  await expect(preview).toBeVisible()
  // Print stays reachable from the open preview
  await page.keyboard.press('ControlOrMeta+p')
  const dialog = frame.getByRole('dialog', { name: 'Print', exact: true })
  await dialog.getByRole('button', { name: 'Next page', exact: true }).click()
  await dialog.getByRole('radio', { name: 'Current page', exact: true }).check()
  await expect(dialog.locator('.print-preview-zoom .page-hf-header')).toContainText(
    'Print header 2',
  )
  await dialog.getByRole('button', { name: 'Print', exact: true }).click()
  await expect(frame.locator('.app')).toHaveAttribute('data-browser-print', 'called')
  await expect(dialog).toHaveCount(0)
  await expect(preview).toBeVisible()
  await preview.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(preview).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('Docs print browser remains available in read-only mode', async ({ page }) => {
  const { frame, content } = await openDocument(page, true)
  await expect(content).toHaveAttribute('contenteditable', 'false')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  const print = frame.getByRole('menuitem', { name: /^Print/ })
  await expect(print).toBeEnabled()
  await print.click()
  const dialog = frame.getByRole('dialog', { name: 'Print', exact: true })
  await expect(dialog.locator('.print-preview-nav')).toContainText('1 / 2')
  await expect(dialog.getByRole('button', { name: 'Print', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(content).toHaveAttribute('contenteditable', 'false')
  await expect(content).toContainText('Second printed page')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})
