// SPDX-License-Identifier: Apache-2.0
// Text glow (docs/spec/editors/design-styles.md, Text glow).
import { expect, test } from '@playwright/test'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { dropFile, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('the Effects popover puts a glow on text', async ({ page }) => {
  const doc = createDocument({ width: 1080, height: 1080 })
  doc.pages[0]!.elements = [
    createText({ id: 'neon', text: 'Neon', fontSize: 120, x: 80, y: 200, width: 900 }),
  ]
  await dropFile(
    page,
    'Neon.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  const text = frame.locator('[data-artboard-page]:not([data-page-thumb] *) [data-el-id="neon"]')
  await expect(text).toBeVisible({ timeout: 30_000 })
  await text.click()
  await frame.locator('[data-toolbar-effects]').click()
  await frame.getByRole('switch', { name: 'Glow', exact: true }).click()
  // the glyphs glow: two halo layers of text shadow on the text box
  const box = text.locator(':scope > div').first()
  await expect
    .poll(() => box.evaluate((d) => getComputedStyle(d).textShadow))
    .toMatch(/rgba\(68, 114, 196, 0\.6\).*0px 0px \d+px.*rgba\(68, 114, 196, 0\.6\)/)
  // Transparency 0 makes the colour opaque
  const slider = frame.getByRole('slider', { name: 'Transparency', exact: true })
  await slider.focus()
  await page.keyboard.press('Home')
  await expect
    .poll(() => box.evaluate((d) => getComputedStyle(d).textShadow))
    .toMatch(/rgb\(68, 114, 196\)/)
})
