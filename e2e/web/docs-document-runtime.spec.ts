// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test('Docs native root preserves quick access history and saved document content', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Native document lifecycle</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Native runtime.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('[data-docs-root="svelte"]')).toBeVisible()
  const content = frame.locator('.editor-scroll .tiptap').first()
  const undo = frame.locator('.gladoffice-quick-access-button').nth(1)
  const redo = frame.locator('.gladoffice-quick-access-button').nth(2)
  await expect(undo).toBeDisabled()
  await expect(redo).toBeDisabled()
  await content.click()
  await content.press('ControlOrMeta+End')
  await content.pressSequentially(' saved addition')
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(content).not.toContainText('saved addition')
  await expect(redo).toBeEnabled()
  await redo.click()
  await expect(content).toContainText('saved addition')
  const saved = await saveDownload(page, info, 'native-runtime.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(
    parsed.blocks
      .map((block) => block.runs?.map((run) => run.text ?? '').join('') ?? '')
      .join('\n'),
  ).toContain('saved addition')
  await expect(frame.locator('.gladoffice-quick-access-button').first()).toBeDisabled()
})

test('Docs first press into an unfocused editor keeps the caret at the press', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t>First</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Second</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Third</w:t></w:r></w:p>',
    // no default font, so no missing-font strip arrives late and resizes the editor at a press
    extraStylesXml: '<w:docDefaults><w:rPrDefault><w:rPr/></w:rPrDefault></w:docDefaults>',
  })
  await dropFile(
    page,
    'Press caret.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  await expect(content).toHaveText('FirstSecondThird')
  const caretParagraph = () =>
    content.evaluate((element) => {
      const node = element.ownerDocument.getSelection()?.anchorNode
      return (node instanceof Element ? node : node?.parentElement)?.closest('p')?.textContent
    })
  const words = ['First', 'Second', 'Third']
  // The first press lands while the opened editor is unfocused with its caret elsewhere;
  // later presses follow the shell taking focus back.
  for (const [index, paragraph] of [0, 2, 1, 0].entries()) {
    const word = words[paragraph]!
    if (index > 0) await page.getByRole('button', { name: 'Language' }).focus()
    const box = (await content.getByText(word, { exact: true }).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    // A person holds the button far longer than the editor's focus restore delay.
    if (index % 2 === 1) await page.waitForTimeout(150)
    await page.mouse.up()
    await expect.poll(caretParagraph).toBe(word)
    await page.keyboard.type('!')
    await expect(content.locator('p').nth(paragraph)).toContainText('!')
    await page.keyboard.press('Backspace')
  }
  await expect(content).toHaveText('FirstSecondThird')
})
