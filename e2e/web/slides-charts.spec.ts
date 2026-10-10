// SPDX-License-Identifier: Apache-2.0
// Charts in the new Slides (docs/spec/editors.md, Charts): insert one, change its type,
// edit its data and elements, save as PowerPoint and open it again as a chart.
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { closeActive, editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

const blank = resolve(repoRoot, 'fixtures/blank/blank.pptx')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a chart is inserted, edited and saved as pptx', async ({ page }, testInfo) => {
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-chart="column"]').click()
  const chart = frame.locator('[data-el-type="chart"]:not([data-page-thumb] *)')
  await expect(chart).toHaveCount(1)
  // drawn by the PowerPoint chart layout, with the sample data
  await expect(chart.locator('[data-chart] svg')).toBeVisible()
  await expect(chart.locator('[data-chart] svg')).toContainText('Category 1')
  // labels at the chart's text size, visible
  expect(
    Number(await chart.locator('[data-chart] svg text').first().getAttribute('font-size')),
  ).toBeGreaterThan(10)

  // a chart style from the gallery: a dark one
  await frame.getByRole('button', { name: 'Chart styles', exact: true }).click()
  await frame.locator('[data-chart-styles] [data-chart-style="5"]').click()
  await expect(chart.locator('[data-chart] svg rect').first()).toHaveAttribute('fill', /#404040/i)

  // change the type
  await frame.getByRole('button', { name: 'Chart type', exact: true }).click()
  await frame.locator('[data-chart-type="line"]').click()
  await expect(
    chart.locator('[data-chart] svg polyline, [data-chart] svg path').first(),
  ).toBeVisible()

  // edit the data: a new category with a value; Apply is one step
  await frame.getByRole('button', { name: 'Edit data', exact: true }).click()
  const grid = frame.locator('[data-chart-data]')
  await grid.locator('[data-add-category]').click()
  await grid.getByRole('textbox', { name: 'Categories' }).last().fill('Q5')
  await grid.locator('[data-value="4:0"]').fill('9')
  await frame.locator('[data-apply-chart-data]').click()
  await expect(chart.locator('[data-chart] svg')).toContainText('Q5')

  // a title through the chart elements
  await frame.getByRole('button', { name: 'Chart elements', exact: true }).click()
  await frame.locator('[data-chart-title]').fill('Revenue')
  await frame.locator('[data-chart-title]').press('Enter')
  await expect(chart.locator('[data-chart] svg')).toContainText('Revenue')
  await page.keyboard.press('Escape')

  const saved = await saveDownload(page, testInfo, 'chart.pptx')
  const { unzipSync, strFromU8 } = await import('fflate')
  const zip = unzipSync(new Uint8Array(saved.bytes))
  const part = Object.keys(zip).find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))!
  const xml = strFromU8(zip[part]!)
  expect(xml).toContain('<c:lineChart>')
  expect(xml).toContain('Revenue')
  expect(xml).toContain('Q5')

  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'slides')
  const back = reopened.locator('[data-el-type="chart"]:not([data-page-thumb] *)')
  await expect(back).toHaveCount(1)
  await expect(back.locator('[data-chart] svg')).toContainText('Revenue')
  await expect(page.locator('[data-import-strip="compat"]')).toHaveCount(0)
})
