// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

test('Docs canvas pagination follows page breaks, edits and undo', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t>First page content</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Second page content</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Pagination.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  const gaps = content.locator('.page-gap:not(.page-gap-carry)')
  await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 2/)
  await expect(gaps).toHaveCount(1)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)

  await content.locator('p').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('Single page replacement')
  await expect(content).toContainText('Single page replacement')
  await expect(content).not.toContainText('Second page content')
  await expect(frame.locator('.status-page')).toHaveText('Page 1 of 1')
  await expect(gaps).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)

  await page.keyboard.press('ControlOrMeta+z')
  await expect(content).toContainText('First page content')
  await expect(content).toContainText('Second page content')
  await expect(frame.locator('.status-page')).toHaveText(/Page \d+ of 2/)
  await expect(gaps).toHaveCount(1)
})
