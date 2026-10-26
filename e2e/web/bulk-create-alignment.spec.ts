// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { editor } from './helpers'

for (const mode of ['Website', 'Design', 'Slides'] as const) {
  for (const size of ['desktop', 'phone'] as const) {
    test(`${mode} Bulk create stays at the inline end on ${size}`, async ({ page }, info) => {
      await page.setViewportSize(
        size === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 },
      )
      await page.goto(`/new/${mode.toLowerCase()}`)
      const frame = await editor(page, mode === 'Slides' ? 'slides' : 'design')
      const bulk = frame.getByRole('button', { name: 'Bulk create', exact: true })
      await expect(bulk).toBeVisible()
      const bar = bulk.locator('xpath=ancestor::div[contains(@class, "artboard-scroll")][1]')
      if (mode === 'Website') await expect(bar.locator('[data-convert-page]')).toBeVisible()

      for (const direction of ['ltr', 'rtl'] as const) {
        await frame
          .locator('html')
          .evaluate((html, dir) => html.setAttribute('dir', dir), direction)
        await expect(bar).toHaveCSS('direction', direction)
        await bar.evaluate((element, dir) => {
          element.scrollLeft = dir === 'rtl' ? -element.scrollWidth : element.scrollWidth
        }, direction)
        await expect
          .poll(() =>
            bulk.evaluate((button) => {
              const bar = button.closest('.artboard-scroll')!
              const bounds = bar.getBoundingClientRect()
              const style = getComputedStyle(bar)
              const edge = button.getBoundingClientRect()
              return Math.abs(
                style.direction === 'rtl'
                  ? edge.left - bounds.left - parseFloat(style.paddingInlineEnd)
                  : bounds.right - parseFloat(style.paddingInlineEnd) - edge.right,
              )
            }),
          )
          .toBeLessThanOrEqual(3)
        await expect(bulk).toHaveCSS('cursor', 'pointer')
        await page.screenshot({ path: info.outputPath(`${mode}-${size}-${direction}.png`) })
        await bulk.click()
        const dialog = frame.getByRole('dialog', { name: 'Bulk create', exact: true })
        await expect(dialog).toBeVisible()
        await expect(
          dialog.getByText('Add fields to this page first', { exact: true }),
        ).toBeVisible()
        await dialog.getByRole('button', { name: 'Close', exact: true }).click()
        await expect(dialog).toBeHidden()
      }
    })
  }
}
