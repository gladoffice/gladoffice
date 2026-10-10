// SPDX-License-Identifier: Apache-2.0
// Tables in the new Slides (docs/spec/editors.md, Tables): insert one, type into its
// cells, add a row, save as PowerPoint and open it again as a table.
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { closeActive, editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

const blank = resolve(repoRoot, 'fixtures/blank/blank.pptx')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a table is inserted, edited, saved as pptx and reopened', async ({ page }, testInfo) => {
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-table]').click()
  const table = frame.locator('[data-el-type="table"]:not([data-page-thumb] *)')
  await expect(table).toHaveCount(1)
  await expect(table.locator('[data-cell]')).toHaveCount(9)

  // double-click a cell to type into it; Tab moves to the next cell
  await table.locator('[data-cell="0:0"]').dblclick()
  await page.keyboard.type('Region')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Sales')
  await page.keyboard.press('Escape')
  await expect(table.locator('[data-cell="0:0"]')).toContainText('Region')
  await expect(table.locator('[data-cell="0:1"]')).toContainText('Sales')

  // the table's own toolbar adds a row
  await frame.getByRole('button', { name: 'Insert row below', exact: true }).click()
  await expect(table.locator('[data-cell]')).toHaveCount(12)

  // the right-click menu acts on the cell under the pointer
  await table.locator('[data-cell="2:1"]').click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Merge with the cell to the right' }).click()
  await expect(table.locator('[data-cell]')).toHaveCount(11)
  await expect(table.locator('[data-cell="2:2"]')).toHaveCount(0)

  // dragging the first inner column border widens the first column only
  const first = (await table.locator('[data-cell="0:0"]').boundingBox())!
  const border = (await frame.locator('[data-column-border="0"]').boundingBox())!
  // inside the first row, away from the row borders it crosses
  const y = first.y + first.height / 2
  await page.mouse.move(border.x + border.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(border.x + border.width / 2 + 60, y, { steps: 5 })
  await page.mouse.up()
  await expect
    .poll(async () => (await table.locator('[data-cell="0:0"]').boundingBox())!.width)
    .toBeGreaterThan(first.width + 40)

  // a table style colours the header row; it saves as the cells' fills
  await frame.getByRole('button', { name: 'Table style', exact: true }).click()
  await frame.locator('[data-table-style="banded-blue"]').click()
  await expect(table.locator('[data-cell="0:0"]')).toHaveCSS(
    'background-color',
    'rgb(68, 114, 196)',
  )
  await page.keyboard.press('Escape')

  const saved = await saveDownload(page, testInfo, 'table.pptx')
  const { unzipSync, strFromU8 } = await import('fflate')
  const slide = strFromU8(unzipSync(new Uint8Array(saved.bytes))['ppt/slides/slide1.xml']!)
  expect(slide).toContain('<a:tbl>')
  expect(slide).toContain('Region')
  expect(slide.match(/<a:tr /g)).toHaveLength(4)
  expect(slide).toContain('gridSpan="2"')
  expect(slide).toContain('4472C4')

  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'slides')
  const back = reopened.locator('[data-el-type="table"]:not([data-page-thumb] *)')
  await expect(back).toHaveCount(1)
  await expect(back.locator('[data-cell]')).toHaveCount(11)
  await expect(back.locator('[data-cell="0:1"]')).toContainText('Sales')
})

test('the grid picker inserts a table of the picked size', async ({ page }) => {
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-grid-cell="2x4"]').hover()
  await expect(frame.locator('[data-table-grid] + div')).toHaveText('2 × 4')
  await frame.locator('[data-grid-cell="2x4"]').click()
  const table = frame.locator('[data-el-type="table"]:not([data-page-thumb] *)')
  await expect(table.locator('[data-cell]')).toHaveCount(8)
  await expect(table.locator('[data-cell="1:3"]')).toHaveCount(1)
})

test('the Insert Table dialog takes any size', async ({ page }) => {
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-open-table-dialog]').click()
  const dialog = frame.locator('[data-insert-table-dialog]')
  await dialog.locator('[data-table-cols]').fill('2')
  await dialog.locator('[data-table-rows]').fill('10')
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  const table = frame.locator('[data-el-type="table"]:not([data-page-thumb] *)')
  await expect(table.locator('[data-cell]')).toHaveCount(20)
  await expect(table.locator('[data-cell="9:1"]')).toHaveCount(1)
})
