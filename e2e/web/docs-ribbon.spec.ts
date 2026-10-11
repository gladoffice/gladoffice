// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test('Docs Svelte ribbon keeps font shortcuts active while Home is unmounted', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => localStorage.setItem('gladoffice-docs.ribbonCollapsed', 'full'))
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>Persistent ribbon actions</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Ribbon actions.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  const ribbon = frame.locator('.docs-ribbon')
  await expect(ribbon).toBeVisible()
  await content.click()
  await content.press('ControlOrMeta+a')
  await ribbon.locator('[data-ribbon-tab="review"]').click()
  await expect(ribbon.locator('[data-font-group]')).toHaveCount(0)
  await content.press('ControlOrMeta+Shift+.')
  await expect
    .poll(() => content.locator('[style*="font-size"]').first().getAttribute('style'))
    .toContain('14pt')
  const saved = await saveDownload(page, info, 'ribbon-actions.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.blocks[0].runs?.[0].sizeHalfPoints).toBe(28)
})

test('Docs Svelte ribbon persists density and restores the File trigger after Escape', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Ribbon density</w:t></w:r></w:p>' })
  await dropFile(
    page,
    'Ribbon density.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const ribbon = frame.locator('.docs-ribbon')
  await expect(ribbon).toBeVisible()
  await ribbon.locator('[data-ribbon-tab="home"]').press('Control+F1')
  await expect(ribbon).toHaveAttribute('data-density', 'collapsed')
  await ribbon.locator('[data-ribbon-tab="insert"]').click()
  await expect(ribbon).toHaveAttribute('data-density', 'full')
  await ribbon.locator('[data-ribbon-tab="insert"]').press('ControlOrMeta+Alt+k')
  await expect(ribbon).toHaveAttribute('data-density', 'compact')
  await expect
    .poll(() =>
      ribbon.evaluate((element) =>
        element.ownerDocument.defaultView!.localStorage.getItem('gladoffice-docs.ribbonCollapsed'),
      ),
    )
    .toBe('compact')
  const file = ribbon.locator('.gladoffice-file-menu-trigger')
  await file.click()
  await expect(ribbon.getByRole('menuitem').first()).toBeFocused()
  await ribbon.getByRole('menuitem').first().press('Escape')
  await expect(file).toBeFocused()
  await expect(file).toHaveAttribute('aria-expanded', 'false')
})
