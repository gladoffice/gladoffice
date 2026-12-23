// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { openRibbonTab } from './docs-ribbon-helpers'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { caretKey } from './helpers/keyboard'

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

test('Docs Compare picks another file without opening a new tab', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const original = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Original paragraph</w:t></w:r></w:p>',
  })
  const comparison = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Selected comparison</w:t></w:r></w:p>',
  })
  await dropFile(page, 'Original.docx', Buffer.from(original), mime)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.tiptap').first()
  await content.click()
  await page.keyboard.press(caretKey('Control+End'))
  await page.keyboard.press('Enter')
  await page.keyboard.type('Unsaved paragraph')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await openRibbonTab(frame, 'review')
  const chooser = page.waitForEvent('filechooser')
  await frame.getByRole('button', { name: 'Compare', exact: true }).click()
  await (
    await chooser
  ).setFiles({ name: 'Comparison.docx', mimeType: mime, buffer: Buffer.from(comparison) })
  await expect(frame.locator('.compare-pane')).toBeVisible()
  await expect(frame.locator('.compare-pane')).toContainText('Comparison.docx')
  await expect(frame.locator('.compare-pane')).toContainText('Selected comparison')
  await expect(frame.locator('.compare-pane')).toContainText('Unsaved paragraph')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await expect(content).toContainText('Original paragraph')
  await expect(content).toContainText('Unsaved paragraph')
  await expect(content).not.toContainText('Selected comparison')
})
