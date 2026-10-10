// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { closeActive, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

test('Docs References fields sources and notes persist through save and reopen', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Reference Heading</w:t></w:r></w:p><w:p><w:r><w:t>Reference body</w:t></w:r></w:p>',
  })
  await dropFile(page, 'References.docx', Buffer.from(bytes), MIME)
  let frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  await content.click()
  await page.keyboard.press('ControlOrMeta+End')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'References', exact: true }).click()
  await expect(frame.getByRole('button', { name: 'Zotero Citation', exact: true })).toHaveCount(0)
  await frame.getByRole('button', { name: 'Insert Citation', exact: true }).click()
  await frame.getByRole('button', { name: 'Add New Source…', exact: true }).click()
  let dialog = frame.getByRole('dialog', { name: 'Create Source', exact: true })
  await dialog
    .getByRole('combobox', { name: 'Type of Source', exact: true })
    .selectOption('InternetSite')
  await dialog.getByRole('textbox', { name: 'Author', exact: true }).fill('Reference Author')
  await dialog.getByRole('textbox', { name: 'Title', exact: true }).fill('Reference source')
  await dialog.getByRole('textbox', { name: 'Year', exact: true }).fill('2026')
  await dialog.getByRole('textbox', { name: 'Site Name', exact: true }).fill('Reference publisher')
  await dialog
    .getByRole('textbox', { name: 'Address', exact: true })
    .fill('https://example.test/reference')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await frame.getByRole('button', { name: 'Insert Citation', exact: true }).click()
  await frame.locator('[data-source-tag]').click()
  await expect(content).toContainText('(Reference Author, 2026)')
  for (const [command, text] of [
    ['Insert Footnote', 'Reference footnote'],
    ['Insert Endnote', 'Reference endnote'],
  ] as const) {
    await content.press('ControlOrMeta+End')
    await frame.getByRole('button', { name: command, exact: true }).click()
    const prompt = frame
      .locator('.modal')
      .filter({ has: frame.getByRole('heading', { name: command, exact: true }) })
    await prompt.locator('textarea').fill(text)
    await prompt.getByRole('button', { name: 'OK', exact: true }).click()
  }
  await content.press('ControlOrMeta+End')
  await frame.getByRole('button', { name: 'Index', exact: true }).click()
  await frame.getByRole('button', { name: 'Mark Entry (XE)', exact: true }).click()
  dialog = frame.getByRole('dialog', { name: 'Mark Index Entry', exact: true })
  await dialog
    .getByRole('textbox', { name: 'Main entry text', exact: true })
    .fill('Reference entry')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await frame.getByRole('button', { name: 'Caption', exact: true }).click()
  dialog = frame.getByRole('dialog', { name: 'Insert Caption', exact: true })
  await dialog
    .getByRole('combobox', { name: 'Label', exact: true })
    .selectOption('ribbonCaptionTable')
  await dialog.getByRole('textbox', { name: 'Caption', exact: true }).fill('Reference results')
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  for (const command of ['Table of Contents', 'Bibliography'] as const) {
    await content.press('ControlOrMeta+End')
    await content.press('Enter')
    await frame.getByRole('button', { name: command, exact: true }).click()
  }
  await content.press('ControlOrMeta+End')
  await content.press('Enter')
  await frame.getByRole('button', { name: 'Index', exact: true }).click()
  await frame.getByRole('button', { name: 'Insert Index', exact: true }).click()
  const saved = await saveDownload(page, info, 'references.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.sources).toContainEqual(
    expect.objectContaining({
      type: 'InternetSite',
      title: 'Reference source',
      author: 'Reference Author',
      year: '2026',
      publisher: 'Reference publisher',
      url: 'https://example.test/reference',
    }),
  )
  expect(parsed.footnotes.map((note) => note.text)).toContain('Reference footnote')
  expect(parsed.endnotes.map((note) => note.text)).toContain('Reference endnote')
  const xml = await (await JSZip.loadAsync(saved.bytes)).file('word/document.xml')!.async('string')
  for (const expected of [
    ' TOC ',
    ' SEQ Table ',
    ' XE ',
    ' INDEX ',
    'Reference entry',
    'Reference results',
    '(Reference Author, 2026)',
    'Reference publisher',
  ])
    expect(xml).toContain(expected)
  await closeActive(page)
  await dropFile(page, 'references.docx', saved.bytes, MIME)
  frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Reference results')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Reference entry')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'References', exact: true }).click()
  await frame.getByRole('button', { name: 'Insert Citation', exact: true }).click()
  await expect(frame.locator('[data-source-tag]')).toContainText('Reference Author')
})

test('Docs References commands stay disabled in a protected document', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: '<w:p><w:r><w:t>Comment-only protection</w:t></w:r></w:p>' }),
  )
  const bytes = await saveDocx(
    parsed,
    parsed.blocks
      .filter((block) => !block.hidden && block.docxIndex !== null)
      .map((block) => ({ kind: 'original' as const, docxIndex: block.docxIndex! })),
    { protection: { edit: 'comments', enforced: true } },
  )
  await dropFile(page, 'Protected references.docx', Buffer.from(bytes), MIME)
  const frame = await editor(page, 'docs')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'References', exact: true }).click()
  for (const name of [
    'Table of Contents',
    'Update Table',
    'Insert Footnote',
    'Insert Endnote',
    'Insert Citation',
    'Bibliography',
    'Caption',
    'Index',
  ])
    await expect(frame.getByRole('button', { name, exact: true })).toBeDisabled()
})
