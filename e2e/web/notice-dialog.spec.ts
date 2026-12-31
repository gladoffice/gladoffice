// SPDX-License-Identifier: Apache-2.0
// A notice and an editor's dialog in a wide window (docs/spec/shell.md, Notices). Phones have
// their own case in narrow.spec.ts.
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis } from './helpers'

// low, so that the dialog reaches down to the corner where notices stand
test.use({ viewport: { width: 1000, height: 640 } })

test('a notice never covers the buttons of an open dialog in a wide window', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.slides').click()
  const slides = await editor(page, 'slides')
  const open = async () => {
    await slides.locator('.gladoffice-file-menu-trigger').click()
    await slides.getByRole('menuitem', { name: /^Export / }).click()
    const dialog = slides.getByRole('dialog', { name: 'Export', exact: true })
    await expect(dialog).toBeVisible()
    return dialog
  }
  // two notices that stay: an empty file of no known kind is refused
  const notices = page.locator('#notices .notice')
  for (const [i, name] of ['first.bin', 'second.bin'].entries()) {
    await dropFile(page, name, Buffer.alloc(0), 'application/octet-stream')
    await expect(notices).toHaveCount(i + 1)
  }
  await expect(page.locator('#notices')).toHaveCSS('position', 'fixed')

  const dialog = await open()
  await expect(page.locator('#notices')).toHaveCSS('position', 'static')
  // a trial click makes the hit test of a click, through the frame, and presses nothing
  for (const button of await dialog.locator('button:enabled:visible').all())
    await button.click({ trial: true })
  // the notices can still be read and closed
  await notices.first().getByRole('button', { name: 'Dismiss notification' }).click()
  await expect(notices).toHaveCount(1)
  await expect(dialog).toBeVisible()

  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('#notices')).toHaveCSS('position', 'fixed')
})
