// SPDX-License-Identifier: Apache-2.0
// OCR in the desktop app (docs/spec/desktop-electron.md, Tests): the OCR guard accepts only a
// worker, core and language data on the page's own origin (packages/ocr), and the app page's
// origin is `app://`, which is an origin only while main.ts registers the scheme as standard.
// The image editor's flow itself is covered by e2e/web/image-ocr.spec.ts.
import { expect, test } from '@playwright/test'
import { editor } from '../web/helpers'
import { launchApp } from './electron'
import { homeReady } from './desktop-helpers'

test('Recognize text reads a generated image from the app origin', async () => {
  const launched = await launchApp()
  try {
    const { page } = launched
    const messages: string[] = []
    page.on('console', (message) => messages.push(message.text()))
    page.on('pageerror', (error) => messages.push(error.message))
    await homeReady(page)
    // a scheme that is not standard has the opaque origin "null"
    expect(await page.evaluate(() => location.origin)).toMatch(/^app:\/\/[^/]+$/)
    await page.locator('.create-card.image').click()
    const root = await editor(page, 'image')
    await root.locator('[data-pe-canvas]').evaluate(async (canvas) => {
      const c = new OffscreenCanvas(480, 120)
      const g = c.getContext('2d')!
      g.fillStyle = '#ffffff'
      g.fillRect(0, 0, 480, 120)
      g.fillStyle = '#000000'
      g.font = '40px sans-serif'
      g.textBaseline = 'middle'
      g.fillText('Hello Glad Office', 24, 60)
      const blob = await c.convertToBlob({ type: 'image/png' })
      const data = new DataTransfer()
      data.items.add(new File([blob], 'words.png', { type: 'image/png' }))
      const box = canvas.getBoundingClientRect()
      const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }
      canvas.dispatchEvent(
        new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data, ...at }),
      )
      canvas.dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, ...at }),
      )
    })
    await expect(root.locator('[data-pe-layer]')).toHaveCount(2)

    await root.locator('[data-pe-image-menu]').click()
    await root.locator('[data-command="image.image.recognise-text"]').click()
    const dialog = root.locator('[data-pe-dialog] [data-pe-ocr]')
    await dialog.locator('[data-pe-ocr-recognise]').click()
    const text = dialog.locator('[data-pe-ocr-text]')
    await expect(text).toBeVisible({ timeout: 90_000 })
    await expect(text).toHaveValue(/Hello\s+Glad\s+Office/i)
    expect(messages.filter((m) => /must come from the page origin/.test(m))).toEqual([])
  } finally {
    await launched.close()
  }
})
