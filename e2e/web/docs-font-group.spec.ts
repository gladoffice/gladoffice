// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { closeActive, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.slow()

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
async function openDocument(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Font group target</w:t></w:r></w:p>' })
  await dropFile(page, 'Font group.docx', Buffer.from(bytes), mime)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await content.click()
  await content.press('ControlOrMeta+a')
  return { frame, content, group: frame.locator('[data-font-group]') }
}

test('Docs Home Font formatting persists through save and reopen', async ({ page }, info) => {
  const { content, group } = await openDocument(page)
  const family = group.locator('input.rb-font-family')
  await family.fill('Georgia')
  await family.press('Enter')
  const size = group.locator('input.rb-font-size')
  await size.fill('13.5')
  await size.press('Enter')
  for (const name of [/^Bold /, /^Italic /, /^Underline /, 'Strikethrough'])
    await group.getByRole('button', { name }).click()
  await group.getByRole('button', { name: 'Text Highlight Color', exact: true }).click()
  await group.getByRole('button', { name: 'Font Color', exact: true }).first().click()
  await expect(content.locator('strong')).toContainText('Font group target')
  const saved = await saveDownload(page, info, 'font-group.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.blocks[0].runs?.[0]).toMatchObject({
    bold: true,
    italic: true,
    underline: true,
    strike: true,
    sizeHalfPoints: 27,
    color: 'FF0000',
    highlight: 'yellow',
  })
  const xml = await (await JSZip.loadAsync(saved.bytes)).file('word/document.xml')!.async('string')
  expect(xml).toContain('w:ascii="Georgia"')
  await closeActive(page)
  await dropFile(page, 'font-group.docx', saved.bytes, mime)
  const reopened = await editor(page, 'docs')
  const body = reopened.locator('.editor-scroll .tiptap').first()
  await body.click()
  await body.press('ControlOrMeta+a')
  await expect(reopened.locator('input.rb-font-family')).toHaveValue('Georgia')
  await expect(reopened.locator('input.rb-font-size')).toHaveValue('13.5')
  await expect(reopened.getByRole('button', { name: /^Bold / })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('Docs Font drafts cancel and keyboard size stepping remains available on another tab', async ({
  page,
}, info) => {
  const { frame, content, group } = await openDocument(page)
  const family = group.locator('input.rb-font-family')
  const original = await family.inputValue()
  await family.fill('Georgia')
  await family.press('Escape')
  await expect(family).toHaveValue(original)
  const size = group.locator('input.rb-font-size')
  await size.fill('20')
  await size.press('Enter')
  await group.getByRole('button', { name: 'Increase Font Size', exact: true }).click()
  await group.getByRole('button', { name: 'Increase Font Size', exact: true }).click()
  await size.fill('13.5')
  await size.press('Enter')
  await expect(size).toHaveValue('13.5')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Insert', exact: true }).click()
  await content.press('ControlOrMeta+Shift+Period')
  const saved = await saveDownload(page, info, 'font-shortcut.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.blocks[0].runs?.[0].sizeHalfPoints).toBe(28)
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Home', exact: true }).click()
  await expect(frame.locator('input.rb-font-size')).toHaveValue('14')
})

test('Docs protected documents disable every Font control', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: '<w:p><w:r><w:t>Protected font</w:t></w:r></w:p>' }),
  )
  const bytes = await saveDocx(
    parsed,
    parsed.blocks
      .filter((block) => block.docxIndex !== null)
      .map((block) => ({ kind: 'original' as const, docxIndex: block.docxIndex! })),
    { protection: { edit: 'comments', enforced: true } },
  )
  await dropFile(page, 'Protected font.docx', Buffer.from(bytes), mime)
  const frame = await editor(page, 'docs')
  const controls = frame.locator('[data-font-group]').locator('button, input')
  await expect.poll(() => controls.count()).toBeGreaterThan(10)
  for (const control of await controls.all()) await expect(control).toBeDisabled()
})
