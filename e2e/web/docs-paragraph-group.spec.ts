// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

async function openParagraph(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Paragraph target</w:t></w:r></w:p>' })
  await dropFile(
    page,
    'Paragraph.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Paragraph target')
  await content.click()
  const group = frame.locator('[data-paragraph-group]')
  const button = (name: string) => group.getByRole('button', { name, exact: true })
  const menu = (name: string) => group.locator(`[data-paragraph-menu="${name}"]`)
  return { frame, content, group, button, menu }
}

test('Docs Paragraph saves list spacing shading and borders through the ribbon', async ({
  page,
}, info) => {
  const { frame, content, group, button, menu } = await openParagraph(page)
  await menu('bulletLib').click()
  await group.locator('.list-gallery-glyph').filter({ hasText: '◆' }).click()
  await expect(content.locator('.doc-li-bullet')).toHaveText('Paragraph target')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content.locator('.doc-li-bullet')).toHaveCount(0)
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(content.locator('.doc-li-bullet')).toHaveText('Paragraph target')
  await menu('spacing').click()
  await button('1.5').click()
  await menu('spacing').click()
  await button('Add Space Before Paragraph').click()
  await menu('shading').click()
  await group.locator('.gcp-more').click()
  await group.locator('.gcp-hex').fill('#123456')
  await group.locator('.gcp-apply').click()
  await menu('borders').click()
  await button('All Borders (Box)').click()
  const saved = await saveDownload(page, info, 'paragraph-group.docx')
  const parts = unzipSync(saved.bytes)
  const xml = strFromU8(parts['word/document.xml']!)
  expect(xml).toContain('<w:numPr>')
  expect(xml).toMatch(/w:line="360"/)
  expect(xml).toMatch(/w:before="240"/)
  expect(xml).toContain('w:fill="123456"')
  for (const side of ['top', 'bottom', 'left', 'right']) expect(xml).toContain(`<w:${side} `)
  expect(strFromU8(parts['word/numbering.xml']!)).toContain('◆')
})

test('Docs Paragraph list galleries and spacing options open the existing dialogs', async ({
  page,
}) => {
  const { frame, group, button, menu } = await openParagraph(page)
  for (const [name, label, title] of [
    ['bulletLib', 'Define New Bullet…', 'Define New Bullet'],
    ['numberLib', 'Define New Number Format…', 'Define New Number Format'],
    ['multiLib', 'Define New Multilevel List…', 'Define New Multilevel List'],
  ]) {
    await menu(name).click()
    await button(label).click()
    const dialog = frame.getByRole('dialog', { name: title, exact: true })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  }
  await menu('spacing').focus()
  await menu('spacing').press('ArrowDown')
  await expect(button('1.0')).toBeFocused()
  await button('1.0').press('Escape')
  await expect(menu('spacing')).toBeFocused()
  await expect(group.locator('.spacing-menu')).toHaveCount(0)
  await menu('spacing').click()
  await button('Line Spacing Options…').click()
  await expect(frame.getByRole('dialog', { name: 'Paragraph', exact: true })).toBeVisible()
  await frame
    .getByRole('dialog', { name: 'Paragraph', exact: true })
    .getByRole('button', { name: 'Cancel', exact: true })
    .click()
})
