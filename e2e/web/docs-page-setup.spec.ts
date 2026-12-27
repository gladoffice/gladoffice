// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { parseDocx, readSectionSettings } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { openRibbonTab } from './docs-ribbon-helpers'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'
import { caretKey } from './helpers/keyboard'

async function openDocument(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="1440"/></w:tabs></w:pPr><w:r><w:t>Page setup target</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Page setup.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toHaveText('Page setup target')
  await content.click()
  return { frame, content }
}

test('Docs page setup applies margins and paper sizes from the Layout ribbon', async ({
  page,
}, testInfo) => {
  const { frame } = await openDocument(page)
  await openRibbonTab(frame, 'layout')
  await frame.getByRole('button', { name: 'Margins', exact: true }).click()
  await frame.getByRole('button', { name: 'Custom Margins…', exact: true }).click()
  const margins = frame.getByRole('dialog', { name: 'Custom Page Margins' })
  await expect(margins).toBeVisible()
  await margins.getByRole('textbox', { name: 'Top', exact: true }).press('Escape')
  await expect(margins).toHaveCount(0)
  await expect(frame.getByRole('button', { name: 'Margins', exact: true })).toBeFocused()
  await frame.getByRole('button', { name: 'Margins', exact: true }).click()
  await frame.getByRole('button', { name: 'Custom Margins…', exact: true }).click()
  await margins.getByRole('combobox', { name: 'Multiple pages' }).click()
  await margins.locator('[role="option"][data-value="mirror"]').click()
  await margins.getByRole('textbox', { name: 'Inside', exact: true }).fill('8 in')
  await expect(margins.getByRole('button', { name: 'OK', exact: true })).toBeDisabled()
  await margins.getByRole('textbox', { name: 'Inside', exact: true }).fill('1.25 in')
  await margins.getByRole('textbox', { name: 'Outside', exact: true }).fill('0.75 in')
  await margins.getByRole('textbox', { name: 'Top', exact: true }).fill('0.5 in')
  await margins.getByRole('textbox', { name: 'Top', exact: true }).press('Enter')
  await expect(margins).toHaveCount(0)

  await frame.getByRole('button', { name: 'Size', exact: true }).click()
  await frame.getByRole('button', { name: 'More Paper Sizes…', exact: true }).click()
  const paper = frame.getByRole('dialog', { name: 'Paper Size', exact: true })
  await paper.getByRole('textbox', { name: 'Width', exact: true }).fill('23 in')
  await expect(paper.getByRole('button', { name: 'OK', exact: true })).toBeDisabled()
  await paper.getByRole('textbox', { name: 'Width', exact: true }).fill('10 in')
  await paper.getByRole('textbox', { name: 'Height', exact: true }).fill('7 in')
  await paper.getByRole('combobox', { name: 'Apply to', exact: true }).click()
  await paper.locator('[role="option"][data-value="document"]').click()
  await paper.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(paper).toHaveCount(0)
  const saved = await saveDownload(page, testInfo, 'page-setup.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(readSectionSettings(parsed)).toMatchObject({
    pageWidth: 14400,
    pageHeight: 10080,
    orientation: 'landscape',
    marginLeft: 1800,
    marginRight: 1080,
    marginTop: 720,
  })
  expect(parsed.mirrorMargins).toBe(true)
})

test('Docs ruler preserves tab and indent edits through undo', async ({ page }, testInfo) => {
  const { frame } = await openDocument(page)
  await openRibbonTab(frame, 'view')
  await frame.getByRole('button', { name: 'Ruler', exact: true }).click()
  const ruler = frame.getByRole('group', { name: 'Ruler', exact: true })
  await expect(ruler).toBeVisible()
  const tab = ruler.locator('.ruler-tab')
  await expect(tab).toHaveAttribute('aria-valuenow', '1440')
  await tab.focus()
  await tab.press('Shift+ArrowRight')
  await expect(tab).toHaveAttribute('aria-valuenow', '2160')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(tab).toHaveAttribute('aria-valuenow', '1440')
  const indent = ruler.getByRole('slider', { name: 'Left Indent', exact: true })
  const original = Number(await indent.getAttribute('aria-valuenow'))
  await indent.focus()
  await indent.press('ArrowRight')
  await expect(indent).toHaveAttribute(
    'aria-valuenow',
    String(Math.round((original + 90) / 90) * 90),
  )
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(indent).toHaveAttribute('aria-valuenow', String(original))
  const saved = await saveDownload(page, testInfo, 'ruler-undo.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.blocks[0].format?.tabStops).toEqual([{ pos: 1440, val: 'left' }])
  expect(parsed.blocks[0].format?.indentLeft ?? 0).toBe(0)
})

test('the pages show a new section at once and drop it when its break is deleted', async ({
  page,
}) => {
  const { frame, content } = await openDocument(page)
  await page.keyboard.press(caretKey('End'))
  await page.keyboard.press('Enter')
  await page.keyboard.type('Wide part')
  await expect(content.getByText('Wide part', { exact: true })).toBeVisible()
  await page.keyboard.press(caretKey('Home'))
  await openRibbonTab(frame, 'layout')
  await frame.getByRole('button', { name: 'Breaks', exact: true }).click()
  await frame.locator('[data-command="layout.section-break"][data-value="nextPage"]').click()
  await expect(frame.locator('.status-msg')).toContainText('Section break inserted (Next Page)')
  await expect(content.locator('.page-gap:not(.page-gap-carry)')).toHaveCount(1)
  await frame.getByRole('button', { name: 'Orientation', exact: true }).click()
  await frame.getByRole('button', { name: 'Landscape', exact: true }).click()
  const width = (text: string) =>
    content
      .getByText(text, { exact: true })
      .evaluate((element) => Math.round(parseFloat(getComputedStyle(element).width)))
  await expect.poll(() => width('Wide part')).toBeGreaterThan(800)
  expect(await width('Page setup target')).toBeLessThan(700)

  // print and PDF are made of the preview's pages
  await openRibbonTab(frame, 'view')
  await frame.getByRole('button', { name: 'Page Preview', exact: true }).click()
  const sheets = frame.locator('.pagination-preview .pv-page')
  await expect(sheets).toHaveCount(2)
  const wide = await sheets.evaluateAll((pages) =>
    (pages as HTMLElement[]).map((sheet) => sheet.offsetWidth > sheet.offsetHeight),
  )
  expect(wide).toEqual([false, true])
  await page.keyboard.press('Escape')
  await expect(sheets).toHaveCount(0)

  // a break has no height to click: Backspace at the start of the text after it deletes it
  await content.getByText('Wide part', { exact: true }).click()
  await page.keyboard.press(caretKey('Home'))
  await page.keyboard.press('Backspace')
  await expect(content.locator(':scope > .doc-protected-sectbreak')).toHaveCount(0)
  await expect(content.getByText('Page setup target', { exact: true })).toBeVisible()
  await expect(content.getByText('Wide part', { exact: true })).toBeVisible()
  await expect(content.locator('.page-gap:not(.page-gap-carry)')).toHaveCount(0)
})
