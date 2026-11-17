// SPDX-License-Identifier: Apache-2.0
// The Sheets Find and Replace panel against Univer's real find service: Find Next and
// Find Previous move the selection through the matches, Replace changes only the current
// match. Controls are picked by their coverage id (`data-command`).
import { expect, test } from '@playwright/test'
import { api, fill, newSheet, select, selection } from './sheets-nightly-helpers'

test.skip(({ browserName }) => browserName !== 'chromium', 'panel wiring is engine-neutral')

test('Sheets Find Next and Find Previous step the selection through the matches', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [['apple'], ['pear'], ['apple'], ['plum'], ['apple']])
  await select(frame, 'C1')
  await frame.locator('[data-command="ribbon.find"]').click()
  const query = frame.locator('[data-command="find.query"]')
  await query.fill('apple')
  const next = frame.locator('[data-command="find.step-next"]')
  const previous = frame.locator('[data-command="find.step-previous"]')
  await next.click()
  await expect.poll(() => selection(frame)).toBe('A1')
  await next.click()
  await expect.poll(() => selection(frame)).toBe('A3')
  await next.click()
  await expect.poll(() => selection(frame)).toBe('A5')
  await previous.click()
  await expect.poll(() => selection(frame)).toBe('A3')
  await frame.locator('[data-command="panel.closeFindReplace"]').first().click()
  await expect(query).toHaveCount(0)
})

test('Sheets Replace changes the current match only', async ({ page }) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [['apple'], ['pear'], ['apple']])
  await frame.locator('[data-command="ribbon.replace"]').click()
  await frame.locator('[data-command="find.query"]').fill('apple')
  await frame.locator('[data-command="find.replace-with"]').fill('plum')
  await frame.locator('[data-command="find.step-next"]').click()
  await expect.poll(() => selection(frame)).toBe('A1')
  await frame.locator('[data-command="find.onReplace"]').click()
  await expect
    .poll(() =>
      api<unknown[][]>(
        frame,
        "return api.getActiveWorkbook().getActiveSheet().getRange('A1:A3').getValues()",
      ),
    )
    .toEqual([['plum'], ['pear'], ['apple']])
})

test('Sheets ribbon Reset Zoom sets the sheet back to 100 %', async ({ page }) => {
  const frame = await newSheet(page)
  await api(frame, 'api.getActiveWorkbook().getActiveSheet().zoom(0.5)')
  const zoom = () => api<number>(frame, 'return api.getActiveWorkbook().getActiveSheet().getZoom()')
  await expect.poll(zoom).toBe(0.5)
  await frame.locator('[data-command="tab.View"]').click()
  await frame.locator('[data-command="ribbon.zoom-reset"]').click()
  await expect.poll(zoom).toBe(1)
})
