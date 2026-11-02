// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported gladoffice-pdf browser suite (cb677b18).
import { expect, test } from '@playwright/test'
import { fallbackFileApis } from './helpers'
import { openPdf } from './pdf-helpers'

test('pdf opens, paints pages, navigates and zooms', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page)
  await expect(frame.getByTestId('page-count')).toHaveText(/2/)
  await expect(frame.getByTestId('thumb-1')).toBeVisible()
  await expect
    .poll(() =>
      frame.locator('canvas[data-page="0"]').evaluate((c: HTMLCanvasElement) => {
        if (!c.width) return false
        const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
        for (let i = 0; i < d.length; i += 4)
          if (d[i] !== 255 || d[i + 1] !== 255 || d[i + 2] !== 255) return true
        return false
      }),
    )
    .toBe(true)
  await frame.getByTestId('thumb-1').click()
  await expect(frame.getByTestId('page-input')).toHaveValue('2')
  const zoom = await frame.getByTestId('zoom-select').inputValue()
  // Home's Zoom menu holds zoom in and out, fit and the percentages
  await frame.getByTestId('home-zoom').click()
  await frame.getByTestId('zoom-in').click()
  await expect(frame.getByTestId('zoom-select')).not.toHaveValue(zoom)
  await frame.getByRole('tab', { name: 'Protect' }).click()
  await expect(frame.getByText('Digital signatures', { exact: true })).toBeVisible()
})
