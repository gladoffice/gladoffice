// SPDX-License-Identifier: Apache-2.0
// The Sheets Find and Replace panel against Univer's real find service: Find Next and
// Find Previous step the current match (highlighted and scrolled to; the selection stays,
// as in Univer), Replace changes only the current match. Controls are picked by their coverage id (`data-command`).
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { saveDownload } from './helpers'
import {
  api,
  fill,
  gridPoint,
  modKey,
  newSheet,
  ribbonControl,
  select,
  selection,
} from './sheets-nightly-helpers'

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

/** Drags over the cells of one column, from one row to another. */
async function drag(page: Page, frame: FrameLocator, column: number, from: number, to: number) {
  const start = await gridPoint(frame, { row: from, column })
  const end = await gridPoint(frame, { row: to, column })
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 4 })
  await page.mouse.up()
}

const ranges = (frame: FrameLocator) =>
  api<string[]>(
    frame,
    `return api.getActiveWorkbook().getActiveSheet().getSelection().getActiveRangeList()
      .map((range) => range.getA1Notation())`,
  )

// docs/spec/editors/spreadsheet.md, Several ranges with the mouse
test('Sheets Cmd adds a range with the mouse, on the grid and in a formula', async ({ page }) => {
  const frame = await newSheet(page)
  await drag(page, frame, 4, 7, 8)
  await expect.poll(() => ranges(frame)).toEqual(['E8:E9'])
  await page.keyboard.down('Meta')
  await drag(page, frame, 1, 4, 5)
  await expect.poll(() => ranges(frame)).toEqual(['E8:E9', 'B5:B6'])
  const header = await gridPoint(frame, { column: 3 })
  await page.mouse.click(header.x, header.y)
  await expect.poll(async () => (await ranges(frame)).length).toBe(3)
  await page.keyboard.up('Meta')

  // without a key the next press starts again
  const first = await gridPoint(frame, { row: 0, column: 0 })
  await page.mouse.click(first.x, first.y)
  await expect.poll(() => ranges(frame)).toEqual(['A1'])
  await page.keyboard.type('=SUM(')
  // the function's help shows once the editor has read the formula, over the cells below A1
  await expect(frame.getByText('SUM(', { exact: false }).first()).toBeVisible()
  await drag(page, frame, 6, 9, 10)
  await expect
    .poll(() =>
      api<string>(
        frame,
        "return api.getUniverDoc('__INTERNAL_EDITOR__DOCS_NORMAL').getSnapshot().body.dataStream",
      ),
    )
    .toContain('G10:G11')
  await page.keyboard.down('Meta')
  await drag(page, frame, 8, 9, 10)
  await page.keyboard.up('Meta')
  await page.keyboard.type(')')
  await page.keyboard.press('Enter')
  await expect
    .poll(() =>
      api(frame, "return api.getActiveWorkbook().getActiveSheet().getRange('A1').getFormula()"),
    )
    .toBe('=SUM(G10:G11,I10:I11)')
})

// docs/spec/editors/spreadsheet.md, Formats of several ranges
test('Sheets a format made in the dialog for two ranges is saved for the cell Excel counts from', async ({
  page,
  browserName,
}, info) => {
  const frame = await newSheet(page)
  await drag(page, frame, 4, 7, 8)
  await expect.poll(() => ranges(frame)).toEqual(['E8:E9'])
  await page.keyboard.down(modKey(browserName))
  await drag(page, frame, 1, 4, 5)
  await page.keyboard.up(modKey(browserName))
  await expect.poll(() => ranges(frame)).toEqual(['E8:E9', 'B5:B6'])

  await (await ribbonControl(frame, 'ribbon.cf-open')).click()
  // Univer's panel: the list of rules, then a new rule, "Text contains" at first
  const panel = frame.locator('[data-u-comp="sidebar"][aria-expanded="true"]')
  await panel.locator('a:has(.univerjs-icon-increase-icon)').click()
  await panel.locator('input').last().fill('late')
  await panel.getByRole('button', { name: 'Submit', exact: true }).click()
  await expect
    .poll(() =>
      api<number>(
        frame,
        'return api.getActiveWorkbook().getActiveSheet().getConditionalFormattingRules().length',
      ),
    )
    .toBe(1)

  const { bytes } = await saveDownload(page, info, 'ranges.xlsx')
  const saved = await JSZip.loadAsync(bytes)
  const sheet = await saved.file('xl/worksheets/sheet1.xml')!.async('string')
  // the topmost range first
  expect(sheet).toContain('<conditionalFormatting sqref="B5:B6 E8:E9">')
  expect(sheet).toMatch(/SEARCH\((?:"|&quot;)late(?:"|&quot;),B5\)/)
})
