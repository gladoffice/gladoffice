// SPDX-License-Identifier: Apache-2.0
// Print in the new Slides (docs/spec/editors.md, Print).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

type Printed = Window & { printed?: number }

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => {
    // headless browsers print silently; count the calls instead
    ;(window as Printed).printed = 0
    window.print = () => void ((window as Printed).printed! += 1)
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
})

test('print shows handouts, notes and ranges', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  for (let i = 1; i < 7; i++) await frame.locator('[data-add-slide]').click()
  await expect(thumbs).toHaveCount(7)
  // notes on the first slide; the third one hidden
  await thumbs.first().click()
  await frame.getByRole('textbox', { name: 'Speaker notes' }).fill('Remember the demo')
  await thumbs.nth(2).click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Hide slide', exact: true }).click()

  // Ctrl/⌘+P in the shell reaches the editor's Print dialog
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ControlOrMeta+p')
  const dialog = frame.locator('[data-print-dialog]')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-print-count]')).toHaveText('Page 1 of 6')

  // six handouts a page: the hidden slide stays out, then comes in
  await dialog.getByRole('button', { name: 'Handouts', exact: true }).click()
  await dialog.locator('[data-print-per-sheet]').getByRole('button', { name: '6' }).click()
  await expect(dialog.locator('[data-print-count]')).toHaveText('Page 1 of 1')
  await dialog.getByRole('switch', { name: 'Print hidden slides' }).click()
  await expect(dialog.locator('[data-print-count]')).toHaveText('Page 1 of 2')
  await expect(dialog.locator('[data-print-preview] [data-print-slide]')).toHaveCount(6)

  await dialog.locator('[data-print-go]').click()
  const root = frame.locator('[data-print-root]')
  await expect(root.locator('[data-print-sheet]')).toHaveCount(2)
  await expect(root.locator('[data-print-slide]')).toHaveCount(7)
  await expect.poll(() => frame.locator('body').evaluate(() => (window as Printed).printed)).toBe(1)
  // on paper only the sheets show
  await page.emulateMedia({ media: 'print' })
  await expect(frame.locator('.oab-root')).toBeHidden()
  await expect(root.locator('[data-print-sheet]').first()).toBeVisible()
  await page.emulateMedia({ media: 'screen' })

  // notes pages for a custom range; the dialog remembers the layout choices
  await frame.locator('.oab-root').click({ position: { x: 5, y: 200 } })
  await page.keyboard.press('ControlOrMeta+p')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Notes pages', exact: true }).click()
  await dialog.getByRole('button', { name: 'Custom', exact: true }).click()
  await dialog.locator('[data-print-range]').fill('1')
  await expect(dialog.locator('[data-print-count]')).toHaveText('Page 1 of 1')
  await dialog.locator('[data-print-go]').click()
  await expect(root.locator('[data-print-sheet]')).toHaveCount(1)
  await expect(root.locator('[data-print-notes]')).toHaveText('Remember the demo')
  await expect.poll(() => frame.locator('body').evaluate(() => (window as Printed).printed)).toBe(2)
})
