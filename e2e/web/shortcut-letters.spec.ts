// SPDX-License-Identifier: Apache-2.0
// Shortcut letters follow the keyboard layout (docs/spec/quality.md, Shortcut letters):
// Playwright types on a US layout, so the keys of the others are sent as a browser sends them.
import { expect, test } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

test('Docs keeps the paragraph formatting on AZERTY Ctrl+A, and Ctrl+S saves on a Russian layout', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>Titre</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'lettre.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  const paragraph = content.locator('p').first()
  await expect(paragraph).toHaveCSS('text-align', 'center')
  const press = (key: string, code: string) =>
    content.evaluate(
      (element, init) =>
        element.dispatchEvent(
          new KeyboardEvent('keydown', { ...init, ctrlKey: true, bubbles: true, cancelable: true }),
        ),
      { key, code },
    )
  await paragraph.click()
  await press('a', 'KeyQ')
  await expect(paragraph).toHaveCSS('text-align', 'center')
  await expect(frame.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  // the same command, on the key AZERTY has for Q
  await press('q', 'KeyA')
  await expect(paragraph).not.toHaveCSS('text-align', 'center')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  const download = page.waitForEvent('download')
  await press('ы', 'KeyS')
  expect((await download).suggestedFilename()).toBe('lettre.docx')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})
