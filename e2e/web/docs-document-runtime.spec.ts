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
  const undo = frame
    .locator('.qa-btn')
    .filter({ has: frame.locator('svg') })
    .nth(1)
  const redo = frame
    .locator('.qa-btn')
    .filter({ has: frame.locator('svg') })
    .nth(2)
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
  await expect(frame.locator('.qa-btn').first()).toBeDisabled()
})
