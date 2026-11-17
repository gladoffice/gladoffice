// SPDX-License-Identifier: Apache-2.0
// Review › New Note and Show Notes in a real browser: the note popup is Univer's note UI.
// Ribbon buttons are found by their data-command (RibbonItem.svelte).
import { expect, test, type FrameLocator } from '@playwright/test'
import { api, newSheet, select } from './sheets-nightly-helpers'

const note = (frame: FrameLocator, a1: string) =>
  api<{ note: string; show?: boolean } | null>(
    frame,
    `return api.getActiveWorkbook().getActiveSheet().getRange('${a1}').getNote?.() ?? null`,
  )
const reviewTab = (frame: FrameLocator) => frame.locator('[data-command="tab.Review"]').click()

test('Sheets ribbon New Note writes a note on the active cell', async ({ page }) => {
  const frame = await newSheet(page)
  await select(frame, 'C3')
  await reviewTab(frame)
  await frame.locator('[data-command="ribbon.note-open"]').first().click()
  // Univer's note popup opens with its text area focused
  await expect(frame.locator('textarea:focus')).toBeVisible()
  await page.keyboard.type('from the ribbon')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await note(frame, 'C3'))?.note ?? null).toBe('from the ribbon')
})

test('Sheets ribbon Show Notes pins the note at the active cell and unpins it again', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await api(
    frame,
    "api.getActiveWorkbook().getActiveSheet().getRange('B2').createOrUpdateNote({ id: 'n1', row: 1, col: 1, width: 160, height: 60, note: 'pinned?' })",
  )
  await select(frame, 'B2')
  await reviewTab(frame)
  const toggle = frame.locator('[data-command="ribbon.note-show-toggle"]').first()
  await toggle.click()
  await expect.poll(async () => (await note(frame, 'B2'))?.show ?? false).toBe(true)
  await toggle.click()
  await expect.poll(async () => (await note(frame, 'B2'))?.show ?? false).toBe(false)
  expect((await note(frame, 'B2'))?.note).toBe('pinned?')
})
