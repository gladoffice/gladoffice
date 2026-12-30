// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { parseDocx } from '@gladoffice/docx-engine'
import {
  buildDocx,
  type BuildDocxOptions,
} from '../../packages/docx-engine/tests/helpers/build-docx'
import { openRibbonTab } from './docs-ribbon-helpers'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'
import { caretKey } from './helpers/keyboard'
async function openInsert(page: Page, extra: Partial<BuildDocxOptions> = {}) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Insert target paragraph</w:t></w:r></w:p>',
    ...extra,
  })
  await dropFile(
    page,
    'Insert.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs'),
    content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Insert target paragraph')
  await content.click()
  await openRibbonTab(frame, 'insert')
  const button = (name: string) =>
    frame.locator('.ribbon-body').getByRole('button', { name, exact: true })
  return { frame, content, button }
}
test('Docs Insert saves Drop Cap symbols bookmarks references and equations', async ({
  page,
}, info) => {
  const { frame, content, button } = await openInsert(page)
  await button('Drop Cap').click()
  await button('Dropped').click()
  await button('Symbol').click()
  await button('✓').click()
  await expect(content).toContainText('✓')
  await button('Bookmark').click()
  const bookmarks = frame.getByRole('dialog', { name: 'Bookmark', exact: true })
  await bookmarks.getByRole('textbox').fill('InsertAnchor')
  await bookmarks.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(bookmarks.locator('.bookmark-name')).toHaveText('InsertAnchor')
  await bookmarks.getByRole('button', { name: 'Close', exact: true }).last().click()
  await button('Cross-reference').click()
  await frame.getByRole('dialog').getByRole('button', { name: 'InsertAnchor', exact: true }).click()
  await button('Equation').click()
  await button('π Insert New Equation (LaTeX)…').click()
  const equation = frame.getByRole('dialog', { name: 'Insert Equation', exact: true })
  await equation.getByRole('textbox', { name: 'LaTeX', exact: true }).fill('a^2+b^2=c^2')
  await expect(equation.locator('math')).toBeVisible()
  await equation.getByRole('button', { name: 'Insert', exact: true }).click()
  const saved = await saveDownload(page, info, 'insert-features.docx')
  const xml = strFromU8(unzipSync(saved.bytes)['word/document.xml']!)
  expect(xml).toContain('w:dropCap="drop"')
  expect(xml).toContain('✓')
  expect(xml).toContain('w:name="InsertAnchor"')
  expect(xml).toMatch(/REF\s+InsertAnchor/)
  expect(xml).toContain('<m:oMath')
})
test('Docs chart values are typed as the Region writes them, in the dialog and on the page', async ({
  page,
}, info) => {
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.region', 'DE'))
  const { frame, content, button } = await openInsert(page)
  await button('Chart').click()
  const dialog = frame.getByRole('dialog', { name: 'Insert Chart', exact: true })
  const first = dialog.getByRole('textbox', { name: 'Series 1: Category 1', exact: true })
  await first.fill('1.5')
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('1')
  await first.fill('1.234,5')
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  await content.locator('.doc-chart-canvas').click()
  const value = content.locator('.doc-chart-val').first()
  await expect(value).toHaveText('1234,5')
  await value.dblclick()
  await expect(value).toHaveAttribute('contenteditable', 'true')
  await value.fill('2,5')
  await content.getByText('Insert target paragraph').click()
  const saved = await saveDownload(page, info, 'chart-values.docx')
  const zip = unzipSync(saved.bytes)
  const chart = Object.keys(zip).find((name) => /^word\/charts\/chart\d+\.xml$/.test(name))!
  expect(strFromU8(zip[chart]!)).toContain('<c:v>2.5</c:v>')
})
test('Docs Insert removes page numbers without removing header and footer text', async ({
  page,
}, info) => {
  const parts = ['header', 'footer'] as const
  const { button } = await openInsert(page, {
    sectPrExtra: parts
      .map((kind) => `<w:${kind}Reference w:type="default" r:id="rId${kind}"/>`)
      .join(''),
    extraRels: parts
      .map(
        (kind) =>
          `<Relationship Id="rId${kind}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kind}" Target="${kind}1.xml"/>`,
      )
      .join(''),
    extraParts: parts.map((kind) => ({
      path: `word/${kind}1.xml`,
      contentType: `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml`,
      xml: `<w:${kind === 'header' ? 'hdr' : 'ftr'} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Retained ${kind} # </w:t></w:r><w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:${kind === 'header' ? 'hdr' : 'ftr'}>`,
    })),
  })
  await button('Page Number').click()
  await button('Remove Page Numbers').click()
  const saved = await saveDownload(page, info, 'removed-page-numbers.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.headerText).toBe('Retained header # ')
  expect(parsed.footerText).toBe('Retained footer # ')
  expect(parsed.headerHasPageNumber).toBe(false)
  expect(parsed.footerHasPageNumber).toBe(false)
  expect(parsed.headerParas?.[0]?.runs[0]?.bold).toBe(true)
  expect(parsed.footerParas?.[0]?.runs[0]?.bold).toBe(true)
})

test('Docs Bookmark on a selected word is saved round that word', async ({ page }, info) => {
  const { frame, content, button } = await openInsert(page)
  await page.keyboard.press(caretKey('ControlOrMeta+Home'))
  for (let i = 0; i < 'Insert '.length; i++) await page.keyboard.press('ArrowRight')
  for (let i = 0; i < 'target'.length; i++) await page.keyboard.press('Shift+ArrowRight')
  await expect
    .poll(() => content.evaluate((el) => el.ownerDocument.getSelection()!.toString()))
    .toBe('target')
  await button('Bookmark').click()
  const bookmarks = frame.getByRole('dialog', { name: 'Bookmark', exact: true })
  await bookmarks.getByRole('textbox').fill('Middle')
  await bookmarks.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(bookmarks.locator('.bookmark-name')).toHaveText('Middle')
  await bookmarks.getByRole('button', { name: 'Close', exact: true }).last().click()
  const saved = await saveDownload(page, info, 'bookmark-word.docx')
  const xml = strFromU8(unzipSync(saved.bytes)['word/document.xml']!)
  const text = xml.replace(/<w:bookmark(Start|End)[^>]*>/g, '[$1]').replace(/<[^>]+>/g, '')
  expect(text).toContain('Insert [Start]target[End] paragraph')
})
