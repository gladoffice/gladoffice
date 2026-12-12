// SPDX-License-Identifier: Apache-2.0
// OCR in the desktop app (docs/spec/desktop-electron.md, Tests): the OCR guard accepts only a
// worker, core and language data on the page's own origin (packages/ocr), and the app page's
// origin is `app://`, which is an origin only while main.ts registers the scheme as standard.
// The image editor's flow itself is covered by e2e/web/image-ocr.spec.ts.
import { expect, test } from '@playwright/test'
import { dropTextPicture, editor } from '../web/helpers'
import { launchApp } from './electron'
import { homeReady } from './desktop-helpers'

test('Recognize text reads a generated image from the app origin', async () => {
  // the guard runs on the tesseract.js path only: a system Tesseract 5 would read natively
  // (native-compute.md, OCR), so the test names a library that does not exist
  const launched = await launchApp([], [], undefined, {
    GLADOFFICE_TESSERACT_LIB: 'gladoffice-no-tesseract',
  })
  try {
    const { page } = launched
    await homeReady(page)
    // a scheme that is not standard has the opaque origin "null"
    expect(await page.evaluate(() => location.origin)).toMatch(/^app:\/\/[^/]+$/)
    await page.locator('.create-card.image').click()
    const root = await editor(page, 'image')
    await dropTextPicture(root.locator('[data-pe-canvas]'), 'Hello Glad Office')
    await expect(root.locator('[data-pe-layer]')).toHaveCount(2)

    await root.locator('[data-pe-image-menu]').click()
    await root.locator('[data-command="image.image.recognise-text"]').click()
    const dialog = root.locator('[data-pe-dialog] [data-pe-ocr]')
    await dialog.locator('[data-pe-ocr-recognise]').click()
    const text = dialog.locator('[data-pe-ocr-text]')
    await expect(text).toBeVisible({ timeout: 90_000 })
    await expect(text).toHaveValue(/Hello\s+Glad\s+Office/i)
  } finally {
    await launched.close()
  }
})
