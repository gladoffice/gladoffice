// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported gladoffice-pdf browser suite (cb677b18).
import { fallbackFileApis } from './helpers'
import { openPdf, scriptedPdf } from './pdf-helpers'

import { expect, test } from '@playwright/test'

// Field order in the fixture: a, b, total, double, age (annotation indices 0–4 on page 0).
const field = (i: number) => `fill-0-${i}`

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('pdf form scripts run only after explicit enablement', async ({ page }) => {
  const frame = await openPdf(page, scriptedPdf)
  await expect(frame.getByTestId(field(0))).toHaveValue('2')

  // Off by default: filling works, nothing is calculated, a hint explains why.
  await frame.getByTestId(field(0)).fill('10')
  await frame.getByTestId(field(0)).press('Enter')
  await expect(
    frame.getByText('This form has calculation or validation scripts.', { exact: false }),
  ).toBeVisible()
  await expect(frame.getByTestId(field(2))).toHaveValue('')

  await frame.getByRole('tab', { name: 'Forms' }).click()
  await frame.getByTestId('forms-scripts').click()
  await expect(frame.getByTestId('forms-scripts')).toHaveAttribute('aria-pressed', 'true')
  // The Forms tab shows fields in design mode; fill them from Home.
  await frame.getByRole('tab', { name: 'Home' }).click()

  await frame.getByTestId(field(1)).fill('5')
  await frame.getByTestId(field(1)).press('Enter')
  await expect(frame.getByTestId(field(2))).toHaveValue('15')
  await expect(frame.getByTestId(field(3))).toHaveValue('30')

  // Validation: rejected value is explained and the control goes back to the stored value.
  await frame.getByTestId(field(4)).fill('150')
  await frame.getByTestId(field(4)).press('Enter')
  await expect(frame.getByText('The value must be between 0 and 120.')).toBeVisible()
  await expect(frame.getByTestId(field(4))).toHaveValue('')
})
