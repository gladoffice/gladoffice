// SPDX-License-Identifier: Apache-2.0
// Escape in the Edit image modal (docs/spec/image-editor.md, Edit image): with unapplied
// edits it asks before discarding them; Keep editing keeps the modal and the edit.
import { expect, test } from '@playwright/test'
import { createDocument, createImage } from '../../packages/artboard/src/utils/factory'
import { dropFile, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Escape with edits in the Edit image modal asks before discarding', async ({ page }) => {
  await page.goto('/')
  // a white picture, 200 × 150
  const src = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 200
    c.height = 150
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 200, 150)
    return c.toDataURL('image/png')
  })
  const doc = createDocument({ width: 800, height: 600 })
  const picture = createImage({ src, x: 100, y: 100, width: 400, height: 300 })
  doc.pages[0]!.elements.push(picture)
  await dropFile(page, 'Picture.glad', gladBytes(doc), GLAD_MIME)
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  const element = frame.locator(`.artboard-page-shell [data-el-id="${picture.id}"]`)
  const shown = () => element.locator('img').first().getAttribute('src')
  const before = await shown()
  await element.click()
  await element.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Edit image', exact: true }).click()
  const modal = frame.locator('[data-image-editor-modal]')
  await expect(modal.locator('[data-pe-canvas]')).toBeVisible()
  const undo = modal.locator('[data-pe-undo]')
  const question = modal.locator('[data-pe-discard-question]')

  // an edit: Delete clears the layer
  await expect(undo).toBeDisabled()
  await page.keyboard.press('Delete')
  await expect(undo).toBeEnabled()

  // Escape asks; Keep editing keeps the modal and the edit
  await page.keyboard.press('Escape')
  await expect(question).toBeVisible()
  await expect(question).toContainText('Discard your changes?')
  await question.getByRole('button', { name: 'Keep editing' }).click()
  await expect(question).toHaveCount(0)
  await expect(modal).toBeVisible()
  await expect(undo).toBeEnabled()

  // Escape inside the question closes only the question
  await page.keyboard.press('Escape')
  await expect(question).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(question).toHaveCount(0)
  await expect(modal).toBeVisible()
  await expect(undo).toBeEnabled()

  // Escape again and Discard changes: closed, the design's picture as it was
  await page.keyboard.press('Escape')
  await question.getByRole('button', { name: 'Discard changes' }).click()
  await expect(modal).toHaveCount(0)
  expect(await shown()).toBe(before)
})
