// SPDX-License-Identifier: Apache-2.0
// The Sheets Find and Replace panel against Univer's real find service: Find Next and
// Find Previous step the current match (highlighted and scrolled to; the selection stays,
// as in Univer), Replace changes only the current match. Controls are picked by their coverage id (`data-command`).
import { expect, test, type FrameLocator } from '@playwright/test'
import { api, fill, newSheet, ribbonControl, select, selection } from './sheets-nightly-helpers'

test.skip(({ browserName }) => browserName !== 'chromium', 'panel wiring is engine-neutral')

/** The find service's current match, as A1 notation (null without one). */
const currentMatch = (frame: FrameLocator) =>
  frame.locator('body').evaluate(() => {
    const service = (
      window as Window & {
        __gladofficeDebug?: {
          findReplaceService?: {
            getCurrentMatch(): {
              range: { range: { startRow: number; startColumn: number } }
            } | null
          }
        }
      }
    ).__gladofficeDebug?.findReplaceService
    const match = service?.getCurrentMatch()
    if (!match) return null
    const { startRow, startColumn } = match.range.range
    return `${String.fromCharCode(65 + startColumn)}${startRow + 1}`
  })

test('Sheets Find Next and Find Previous step the current match through the matches', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [['apple'], ['pear'], ['apple'], ['plum'], ['apple']])
  await select(frame, 'C1')
  await (await ribbonControl(frame, 'ribbon.find')).click()
  const query = frame.locator('[data-command="find.query"]')
  await query.fill('apple')
  // the search as you type lands on a match first
  await expect.poll(() => currentMatch(frame)).not.toBeNull()
  const next = frame.locator('[data-command="find.step-next"]')
  const previous = frame.locator('[data-command="find.step-previous"]')
  // from the last match, Find Next wraps round to the first
  await next.click()
  await expect.poll(() => currentMatch(frame)).toBe('A1')
  await next.click()
  await expect.poll(() => currentMatch(frame)).toBe('A3')
  await next.click()
  await expect.poll(() => currentMatch(frame)).toBe('A5')
  await previous.click()
  await expect.poll(() => currentMatch(frame)).toBe('A3')
  // stepping moves the match, not the selection
  expect(await selection(frame)).toBe('C1')
  await frame.locator('[data-command="panel.closeFindReplace"]').first().click()
  await expect(query).toHaveCount(0)
})

test('Sheets Replace changes the current match only', async ({ page }) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [['apple'], ['pear'], ['apple']])
  await (await ribbonControl(frame, 'ribbon.replace')).click()
  await frame.locator('[data-command="find.query"]').fill('apple')
  await frame.locator('[data-command="find.replace-with"]').fill('plum')
  // Replace mode searches as you type after a debounce (replace-autosearch.ts); wait
  // for it to land, or a Find Next click races it and lands on A1 or A3 by timing.
  await expect.poll(() => currentMatch(frame)).toBe('A1')
  await frame.locator('[data-command="find.step-next"]').click()
  await expect.poll(() => currentMatch(frame)).toBe('A3')
  await frame.locator('[data-command="find.onReplace"]').click()
  await expect
    .poll(() =>
      api<unknown[][]>(
        frame,
        "return api.getActiveWorkbook().getActiveSheet().getRange('A1:A3').getValues()",
      ),
    )
    .toEqual([['apple'], ['pear'], ['plum']])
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
