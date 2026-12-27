// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { caretKey } from './helpers/keyboard'

async function openPainter(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    // run defaults that name no font: without them the file takes Word's Aptos and DengXian,
    // which most systems lack, and the font notice that then appears makes the editor
    // shorter while the test clicks into it (docs/spec/fonts.md, Font substitution notice)
    extraStylesXml: '<w:docDefaults><w:rPrDefault><w:rPr/></w:rPrDefault></w:docDefaults>',
    bodyXml:
      '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>' +
      '<w:r><w:rPr><w:b/><w:color w:val="123456"/></w:rPr><w:t>Source</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Target</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Another</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Painter.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  await expect(content).toHaveText('SourceTargetAnother')
  const paragraphs = content.locator('p')
  const brush = frame.getByRole('button', { name: /Format Painter/ })
  const undo = frame.getByRole('button', { name: 'Undo', exact: true })
  await paragraphs.nth(0).getByText('Source', { exact: true }).click()
  return { frame, content, paragraphs, brush, undo }
}

test('Docs Format Painter paints a word and paragraph once and restores both with Undo', async ({
  page,
}) => {
  const { content, paragraphs, brush, undo } = await openPainter(page)
  await brush.click()
  await expect(brush).toHaveAttribute('aria-pressed', 'true')
  await paragraphs.nth(1).getByText('Target', { exact: true }).click()
  await expect(paragraphs.nth(1).locator('strong')).toHaveText('Target')
  await expect(paragraphs.nth(1)).toHaveCSS('text-align', 'center')
  await expect(paragraphs.nth(1).locator('[style*="color"]')).toHaveCSS('color', 'rgb(18, 52, 86)')
  await expect(brush).toHaveAttribute('aria-pressed', 'false')
  await expect(content).not.toHaveClass(/doc-painter-cursor/)
  await paragraphs.nth(2).click()
  await expect(paragraphs.nth(2).locator('strong')).toHaveCount(0)
  await undo.click()
  await expect(paragraphs.nth(1).locator('strong')).toHaveCount(0)
  await expect(paragraphs.nth(1)).not.toHaveCSS('text-align', 'center')
  await expect(undo).toBeDisabled()
})

test('Docs Format Painter locks on double-click and keeps Undo steps separate', async ({
  page,
}) => {
  const { content, paragraphs, brush, undo } = await openPainter(page)
  await brush.dblclick()
  await paragraphs.nth(1).getByText('Target', { exact: true }).click()
  await expect(paragraphs.nth(1).locator('strong')).toHaveText('Target')
  await paragraphs.nth(2).getByText('Another', { exact: true }).click()
  await expect(paragraphs.nth(2).locator('strong')).toHaveText('Another')
  await expect(brush).toHaveAttribute('aria-pressed', 'true')
  await undo.click()
  await expect(paragraphs.nth(2).locator('strong')).toHaveCount(0)
  await expect(paragraphs.nth(1).locator('strong')).toHaveText('Target')
  await undo.click()
  await expect(paragraphs.nth(1).locator('strong')).toHaveCount(0)
  await expect(undo).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(brush).toHaveAttribute('aria-pressed', 'false')
  await expect(content).not.toHaveClass(/doc-painter-cursor/)
  await paragraphs.nth(1).click()
  await expect(paragraphs.nth(1).locator('strong')).toHaveCount(0)
})

test('Docs Format Painter uses a keyboard selection and cancels an armed brush with Escape', async ({
  page,
}) => {
  const { content, paragraphs, brush, undo } = await openPainter(page)
  await brush.click()
  await page.keyboard.press(caretKey('ControlOrMeta+End'))
  await page.keyboard.press(caretKey('Shift+Home'))
  await expect(paragraphs.nth(2).locator('strong')).toHaveText('Another')
  await expect(brush).toHaveAttribute('aria-pressed', 'false')
  await undo.click()
  await expect(paragraphs.nth(2).locator('strong')).toHaveCount(0)
  await paragraphs.nth(0).getByText('Source', { exact: true }).click()
  await brush.click()
  await page.keyboard.press('Escape')
  await expect(brush).toHaveAttribute('aria-pressed', 'false')
  await paragraphs.nth(1).click()
  await expect(paragraphs.nth(1).locator('strong')).toHaveCount(0)
  await expect(content).toHaveText('SourceTargetAnother')
  await expect(undo).toBeDisabled()
})

test('Docs copy and paste formatting shortcuts work while another ribbon tab is open', async ({
  page,
}) => {
  const { frame, paragraphs, undo } = await openPainter(page)
  const mac = await frame
    .locator('body')
    .evaluate(() => navigator.platform.toLowerCase().includes('mac'))
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'View', exact: true }).click()
  // the View tab's buttons load on its first use, and the ribbon is shorter once they are in,
  // which moves the page up: a click on Target made then landed on Source (GitHub's runner),
  // so both shortcuts run with the View tab in place
  await expect(frame.locator('[data-command="view.ribbonPrintLayout"]')).toBeVisible()
  await paragraphs.nth(0).getByText('Source', { exact: true }).click()
  await page.keyboard.press('ControlOrMeta+Shift+c')
  // on the word itself, not the paragraph's centre past its end, and only once the caret is
  // there: on GitHub's runner Paste formatting still found the caret in Source
  const target = paragraphs.nth(1)
  const box = (await target.boundingBox())!
  await target.click({ position: { x: 4, y: box.height / 2 } })
  await expect
    .poll(() => frame.locator('body').evaluate(() => getSelection()?.anchorNode?.textContent))
    .toBe('Target')
  await page.keyboard.press(mac ? 'Meta+Shift+v' : 'Control+Alt+Shift+v')
  await expect(paragraphs.nth(1).locator('strong')).toHaveText('Target')
  await expect(paragraphs.nth(1)).toHaveCSS('text-align', 'center')
  await undo.click()
  await expect(paragraphs.nth(1).locator('strong')).toHaveCount(0)
  await expect(undo).toBeDisabled()
})
