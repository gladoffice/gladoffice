// SPDX-License-Identifier: Apache-2.0
// The Sheets status bar zoom buttons and Quick Access Redo in a real browser: Univer's
// zoom needs the rendered grid, and Redo replays Univer's history. Controls are found by
// their data-command (docs/testing/coverage.md; ZoomGroup and QuickAccess in packages/ui).
import { expect, test } from '@playwright/test'
import { api, fill, newSheet } from './sheets-nightly-helpers'

const zoom = (frame: Parameters<typeof api>[0]) =>
  api<number>(frame, 'return Math.round(api.getActiveWorkbook().getActiveSheet().getZoom() * 100)')

test('Sheets status bar zoom in and out step the grid zoom', async ({ page }) => {
  const frame = await newSheet(page)
  await frame.locator('[data-command="zoom.in"]').click()
  await expect.poll(() => zoom(frame)).toBe(110)
  await frame.locator('[data-command="zoom.out"]').click()
  await frame.locator('[data-command="zoom.out"]').click()
  await expect.poll(() => zoom(frame)).toBe(90)
})

test('Sheets Quick Access Redo puts back an edit Undo took away', async ({ page }) => {
  const frame = await newSheet(page)
  await fill(frame, 'B2', [['kept']])
  const value = () =>
    api<unknown>(frame, "return api.getActiveWorkbook().getActiveSheet().getRange('B2').getValue()")
  await expect.poll(value).toBe('kept')
  await frame.locator('[data-command="quick.undo"]').click()
  await expect.poll(value).toBeNull()
  await frame.locator('[data-command="quick.redo"]').click()
  await expect.poll(value).toBe('kept')
})
