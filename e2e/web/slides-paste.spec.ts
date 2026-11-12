// SPDX-License-Identifier: Apache-2.0
// Paste a table (docs/spec/conversions.md, Slides and Design): a table copied from a web
// page pastes onto a slide as one table element, in one undo step.
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { editor, fallbackFileApis, openFile, repoRoot } from './helpers'

const blank = resolve(repoRoot, 'fixtures/blank/blank.pptx')
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

test('a table copied from a web page pastes as a table', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  const table = frame.locator('[data-el-type="table"]:not([data-page-thumb] *)')
  await expect(table).toHaveCount(0)
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  await page.mouse.click(view.x + 20, view.y + 20)

  // what a browser puts on the clipboard for a copied web table: HTML and the same as TSV
  const cancelled = await frame.locator('body').evaluate(() => {
    const data = new DataTransfer()
    data.setData(
      'text/html',
      '<meta charset="utf-8"><p>Before</p><table><thead><tr><th>Region</th><th>Sales</th></tr></thead>' +
        '<tbody><tr><td>North</td><td><img src="https://example.com/x.png">12</td></tr>' +
        '<tr><td colspan="2">Total</td></tr></tbody></table>',
    )
    data.setData('text/plain', 'Region\tSales\nNorth\t12\nTotal\n')
    const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
    // set directly: Firefox ignores `clipboardData` in the event's init and gives a
    // synthetic paste an empty one (a real paste carries the system clipboard)
    Object.defineProperty(e, 'clipboardData', { value: data })
    ;(document.activeElement ?? document.body).dispatchEvent(e)
    return e.defaultPrevented
  })
  expect(cancelled).toBe(true)
  await expect(table).toHaveCount(1)
  await expect(table.locator('[data-cell="0:0"]')).toContainText('Region')
  await expect(table.locator('[data-cell="1:1"]')).toContainText('12')
  await expect(table.locator('[data-cell="2:0"]')).toContainText('Total')
  // one element, no picture or text box beside it, and no markup
  await expect(frame.locator('[data-el-type="image"]:not([data-page-thumb] *)')).toHaveCount(0)
  await expect(table.locator('img')).toHaveCount(0)

  // one undo step takes it away
  await page.keyboard.press(`${MOD}+z`)
  await expect(table).toHaveCount(0)
})
