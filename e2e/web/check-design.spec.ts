// SPDX-License-Identifier: Apache-2.0
// Check design (docs/spec/editors/design-editing.md, Check design), measured with the real fonts.
import { expect, test } from '@playwright/test'
import { createDocument, createPage, createText } from '../../packages/artboard/src/utils/factory'
import { GLAD_MIME, gladBytes } from './glad-file'
import { chooseFileCommand, dropFile, editor, fallbackFileApis } from './helpers'

test('Check design finds a text off the slide, shows it and fixes it in one undo step', async ({
  page,
}) => {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages[0]!.elements = [
    createText({ id: 'fine', text: 'A title', x: 120, y: 120, width: 700, color: '#111111' }),
  ]
  doc.pages.push(createPage('#ffffff'))
  const off = { id: 'off', text: 'Results', x: 1850, y: 400, width: 400, fontSize: 60 }
  const pale = { id: 'pale', text: 'Pale words', x: 120, y: 700, width: 900, fontSize: 60 }
  doc.pages[1]!.elements = [
    createText({ ...off, color: '#111111' }),
    createText({ ...pale, color: '#dddddd' }),
  ]
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Check me.glad', gladBytes(doc), GLAD_MIME)
  const root = await editor(page, 'slides')
  const panel = root.locator('[data-check-panel]')
  await chooseFileCommand(root, 'file.checkDesign', panel)
  await expect(panel).toHaveAttribute('aria-busy', 'false')
  await expect(panel.locator('[data-check]')).toHaveCount(2)

  const offPage = panel.locator('[data-check="off-page"]')
  await offPage.locator('.finding').click()
  await expect(root.locator('[data-selection-id="off"] [data-handle]').first()).toBeVisible()
  await offPage.locator('.fix').click()
  await expect(offPage).toHaveCount(0)
  await panel.locator('[data-check="contrast"] .fix').click()
  await expect(panel).toContainText('No problems found')

  await root.getByRole('button', { name: 'Undo' }).click()
  await expect(panel.locator('[data-check="contrast"]')).toHaveCount(1)
  await expect(offPage).toHaveCount(0)
})
