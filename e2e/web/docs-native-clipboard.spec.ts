// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Locator, type Page } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

async function selectLine(page: Page, paragraph: Locator) {
  await paragraph.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await expect
    .poll(() => paragraph.evaluate((element) => element.ownerDocument.getSelection()?.toString()))
    .toBe(await paragraph.innerText())
}

test('Docs native clipboard shortcuts paste formatted and plain text with undo', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Native clipboard α字</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Paste target</w:t></w:r></w:p>',
  })
  await dropFile(page, 'Native clipboard.docx', Buffer.from(bytes), mime)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Paste target')
  await expect(frame.locator('[data-docs-root="svelte"]')).toBeVisible()
  await content.evaluate((element) => {
    element.ownerDocument.addEventListener('copy', (event) => {
      element.setAttribute('data-copied-text', event.clipboardData?.getData('text/plain') ?? '')
    })
    element.ownerDocument.addEventListener('paste', (event) => {
      const records: boolean[] = JSON.parse(element.getAttribute('data-trusted-pastes') ?? '[]')
      records.push(event.isTrusted)
      element.setAttribute('data-trusted-pastes', JSON.stringify(records))
    })
  })
  const source = content.locator('p').nth(0)
  const target = content.locator('p').nth(1)
  await selectLine(page, source)
  await page.keyboard.press('ControlOrMeta+c')
  await expect(content).toHaveAttribute('data-copied-text', 'Native clipboard α字')
  await selectLine(page, target)
  await page.keyboard.press('ControlOrMeta+v')
  await expect(target).toHaveText('Native clipboard α字')
  await expect(target.locator('strong')).toHaveText('Native clipboard α字')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(target).toHaveText('Paste target')
  await expect(source.locator('strong')).toHaveText('Native clipboard α字')
  await selectLine(page, target)
  await page.keyboard.press('ControlOrMeta+Shift+v')
  await expect(target).toHaveText('Native clipboard α字')
  await expect(target.locator('strong')).toHaveCount(0)
  await expect(content).toHaveAttribute('data-trusted-pastes', '[true,true]')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(target).toHaveText('Paste target')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(target).toHaveText('Native clipboard α字')
  const saved = await saveDownload(page, info, 'native-clipboard.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.blocks.map((block) => block.runs?.map((run) => run.text ?? '').join(''))).toEqual([
    'Native clipboard α字',
    'Native clipboard α字',
  ])
  await dropFile(page, 'Reopened clipboard.docx', saved.bytes, mime)
  const reopened = await editor(page, 'docs')
  await expect(reopened.locator('.editor-scroll .tiptap p').nth(1)).toHaveText(
    'Native clipboard α字',
  )
  await expect(reopened.locator('.editor-scroll .tiptap p').nth(1).locator('strong')).toHaveCount(0)
})
