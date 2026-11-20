// SPDX-License-Identifier: Apache-2.0
// Grain and halftone (docs/spec/editors/design-styles.md, Grain and halftone).
import { expect, test } from '@playwright/test'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { dropFile, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('Format Background puts film grain over the page', async ({ page }) => {
  const doc = createDocument({ width: 1080, height: 1080 })
  doc.pages[0]!.elements = [createText({ id: 'title', text: 'Riso', fontSize: 120, x: 80, y: 200 })]
  await dropFile(
    page,
    'Riso.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  // the editing canvas's page: the Templates panel's previews are pages too
  const canvas = frame.locator('.artboard-viewport [data-artboard-page]').first()
  await expect(canvas.locator('[data-el-id="title"]')).toBeVisible({ timeout: 30_000 })
  await frame.locator('[data-command="toolbar.page.Format background"]').click()
  await frame.locator('[data-command="toolbar.background.Texture.Film"]').click()
  const grain = canvas.locator(':scope > [data-grain="film"]')
  await expect(grain).toHaveCount(1)
  await expect(grain).toHaveCSS('mix-blend-mode', 'overlay')
  await expect(grain.locator('feTurbulence')).toHaveAttribute('seed', '7')
  // Amount: the layer's opacity
  const amount = frame.getByRole('slider', { name: 'Amount', exact: true })
  await amount.focus()
  await page.keyboard.press('End')
  await expect(grain).toHaveCSS('opacity', '1')
  // None removes it
  await frame.locator('[data-command="toolbar.background.Texture.None"]').click()
  await expect(grain).toHaveCount(0)
})
