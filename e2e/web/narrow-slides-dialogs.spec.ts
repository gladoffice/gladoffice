// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { editor, repoRoot } from './helpers'
import {
  clickReachable,
  expectChromeRegion,
  expectMobileShell,
  expectReachable,
  inspectControls,
  startMobile,
} from './mobile-reachability-helpers'
import { dismissPhoneDialog, inspectPhoneDialog } from './narrow-dialog-helpers'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, actionTimeout: 30_000 })
const canvas = '[data-artboard-page]:not([data-page-thumb] *)'
async function openSlides(page: Page) {
  await startMobile(page, 'en')
  await clickReachable(page.locator('.create-card.slides'))
  return editor(page, 'slides')
}
async function elements(frame: FrameLocator) {
  await clickReachable(frame.getByRole('button', { name: 'Elements', exact: true }).first())
}

test('Slides phone table and chart dialogs insert and edit content', async ({ page }) => {
  const frame = await openSlides(page)
  await elements(frame)
  await clickReachable(frame.locator('[data-open-table-dialog]'))
  const tableDialog = frame.getByRole('dialog', { name: 'Insert table' })
  await inspectPhoneDialog(tableDialog)
  await tableDialog.getByLabel('Number of rows', { exact: true }).fill('4')
  await tableDialog.getByLabel('Number of columns', { exact: true }).fill('5')
  await clickReachable(tableDialog.getByRole('button', { name: 'Insert', exact: true }))
  await expect(frame.locator(`${canvas} [data-cell]`)).toHaveCount(20)
  await elements(frame)
  await clickReachable(frame.locator('[data-insert-chart="column"]'))
  await clickReachable(frame.getByRole('button', { name: 'Edit data', exact: true }))
  const data = frame.getByRole('dialog', { name: 'Edit data' })
  await inspectPhoneDialog(data)
  await clickReachable(data.locator('[data-add-category]'))
  await clickReachable(data.locator('[data-command="dialog.chart-data.Add series"]'))
  // a fourth series column with an empty value for every category
  const names = data.locator('[data-command="dialog.chart-data.Series name"]')
  await expect(names).toHaveCount(4)
  await expect(names.last()).toHaveValue('Series 4')
  await expect(data.locator('[data-value="4:3"]')).toHaveValue('')
  await inspectPhoneDialog(data)
  await data.getByRole('textbox', { name: 'Categories', exact: true }).last().fill('Phone quarter')
  await data.locator('[data-value="4:0"]').fill('9')
  await data.locator('[data-value="0:3"]').fill('6')
  await clickReachable(data.locator('[data-apply-chart-data]'))
  await expect(frame.locator(`${canvas} [data-chart]`)).toContainText('Phone quarter')
  // the new series is drawn and named in the legend
  await expect(frame.locator(`${canvas} [data-chart]`)).toContainText('Series 4')
  await expectMobileShell(page, frame)
})

test('Slides phone custom shows keep ordered slides and actions reachable', async ({ page }) => {
  const frame = await openSlides(page)
  await clickReachable(frame.locator('[data-add-slide]'))
  await clickReachable(frame.locator('[data-add-slide]'))
  await clickReachable(frame.locator('[data-show-menu-button]'))
  await clickReachable(frame.locator('[data-custom-shows-open]'))
  const dialog = frame.getByRole('dialog', { name: 'Custom Shows' })
  await inspectPhoneDialog(dialog)
  await clickReachable(dialog.locator('[data-show-new]'))
  await inspectPhoneDialog(dialog)
  await dialog.locator('[data-show-name]').fill('Phone show')
  await dialog.locator('[data-show-source] input').nth(2).check()
  await clickReachable(dialog.locator('[data-show-add]'))
  await dialog.locator('[data-show-source] input').nth(0).check()
  await clickReachable(dialog.locator('[data-show-add]'))
  await inspectPhoneDialog(dialog)
  await clickReachable(dialog.locator('[data-show-ok]'))
  await expect(dialog.locator('[data-custom-show="Phone show"]')).toBeVisible()
  await clickReachable(dialog.locator('[data-show-play]'))
  await expect(frame.locator('[role="toolbar"]').getByText('3 / 3')).toBeAttached()
  await page.keyboard.press('ArrowRight')
  await expect(frame.locator('[role="toolbar"]').getByText('1 / 3')).toBeAttached()
  await page.keyboard.press('Escape')
  await expectMobileShell(page, frame)
})

test('Slides phone layouts apply and my templates save and delete', async ({ page }) => {
  const frame = await openSlides(page)
  await clickReachable(frame.locator('[data-add-slide-layout]'))
  const layouts = frame.locator('[data-layout-grid]')
  await expectChromeRegion(layouts)
  await inspectControls(layouts)
  await clickReachable(layouts.locator('[data-layout="comparison"]'))
  await expect(frame.locator(`${canvas} [data-prompt]`)).toHaveCount(5)
  await clickReachable(frame.locator('[data-change-layout]'))
  await inspectControls(layouts)
  await clickReachable(layouts.locator('[data-layout="title-only"]'))
  // File › Save as template; the template library lists it under My templates, first
  await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(frame.getByRole('menuitem', { name: 'Save as template' }))
  await expect(frame.getByText(/^Saved as a template/)).toBeVisible()
  await clickReachable(frame.locator('[data-command="panel.tab.templates"]:visible').first())
  const library = frame.locator('[data-template-library]')
  await expectChromeRegion(library)
  const mine = library
    .locator('[data-category-chips] .category-chip')
    .filter({ hasText: /^My templates/ })
  await expect(library.locator('[data-category-chips] .category-chip').nth(1)).toHaveText(
    /^My templates/,
  )
  await clickReachable(mine)
  await expect(library.getByTestId('template-card')).toHaveCount(1)
  await clickReachable(library.getByTestId('template-card').first())
  const preview = library.locator('.template-preview')
  await expect(preview).toBeVisible()
  await inspectPhoneDialog(preview)
  // Delete template removes it, and My templates goes with its last template
  await clickReachable(library.locator('[data-command="library.Delete template"]'))
  await expect(preview).toBeHidden()
  await expect(mine).toHaveCount(0)
  await clickReachable(library.locator('[data-command="library.Close"]'))
  await expect(library).toBeHidden()
  await expectMobileShell(page, frame)
})

test('Slides phone media picker inserts a real video', async ({ page }) => {
  const frame = await openSlides(page)
  await elements(frame)
  const chooser = page.waitForEvent('filechooser')
  await clickReachable(frame.getByRole('button', { name: 'Insert video', exact: true }))
  await (await chooser).setFiles(resolve(repoRoot, 'fixtures/generated/clip.webm'))
  const media = frame.locator(`${canvas} [data-el-type="media"]`)
  await expect(media).toHaveCount(1)
  await expect(media.locator('img')).toHaveAttribute('src', /^data:image\/jpeg/)
  await clickReachable(media.locator('[data-media-play]'))
  await expect
    .poll(() => media.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime))
    .toBeGreaterThan(0)
  await expectMobileShell(page, frame)
})

test('Slides phone print and export keep every option reachable', async ({ page }, info) => {
  const frame = await openSlides(page)
  await clickReachable(frame.locator('[data-add-slide]'))
  await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(frame.getByRole('menuitem', { name: /^Print/ }))
  const print = frame.getByRole('dialog', { name: 'Print', exact: true })
  for (const layout of ['Full page', 'Notes pages', 'Outline', 'Handouts']) {
    await clickReachable(print.getByRole('button', { name: layout, exact: true }))
    await inspectPhoneDialog(print)
  }
  await clickReachable(print.getByRole('button', { name: 'Custom', exact: true }))
  await print.getByLabel('Page range').fill('2')
  await expect(print.locator('[data-print-count]')).toContainText('1 of 1')
  await dismissPhoneDialog(print, 'Close')
  await clickReachable(frame.getByRole('button', { name: 'Export', exact: true }).first())
  const output = frame.getByRole('dialog', { name: 'Export', exact: true })
  for (const format of ['PNG', 'JPG', 'PDF', 'HTML', 'SVG', 'Project file', 'PowerPoint']) {
    await clickReachable(output.getByTitle(`Export as ${format}`, { exact: true }))
    await inspectPhoneDialog(output)
  }
  const next = page.waitForEvent('download')
  await clickReachable(output.getByRole('button', { name: 'Export', exact: true }))
  const download = await next
  const path = info.outputPath('phone.pptx')
  await download.saveAs(path)
  const zip = unzipSync(await readFile(path))
  expect(strFromU8(zip['ppt/presentation.xml']!)).toContain('p:sldId')
  expect(Object.keys(zip).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))).toHaveLength(
    2,
  )
  await expectMobileShell(page, frame)
})

test('Slides phone equation header footer and zoom dialogs apply or cancel', async ({ page }) => {
  const frame = await openSlides(page)
  await clickReachable(frame.locator('[data-add-slide]'))
  await clickReachable(frame.locator('[data-add-slide]'))
  await elements(frame)
  await clickReachable(frame.getByRole('button', { name: 'Equation', exact: true }))
  const equation = frame.getByRole('dialog', { name: 'Equation', exact: true })
  await inspectPhoneDialog(equation)
  await equation.locator('[data-equation-latex]').fill('x^2+1')
  await clickReachable(equation.locator('[data-equation-apply]'))
  await expect(frame.locator(`${canvas} [data-el-type="image"]`)).toHaveCount(1)
  await clickReachable(frame.getByRole('button', { name: 'Text', exact: true }).first())
  await clickReachable(frame.getByRole('button', { name: 'Header & Footer…', exact: true }))
  const footer = frame.getByRole('dialog', { name: 'Header & Footer' })
  await inspectPhoneDialog(footer)
  await dismissPhoneDialog(footer, 'Close')
  await elements(frame)
  await clickReachable(frame.getByRole('button', { name: 'Slide Zoom', exact: true }))
  const zoom = frame.getByRole('dialog')
  await inspectPhoneDialog(zoom)
  expect(
    await zoom.locator('[data-zoom-pick]').evaluateAll((cards) =>
      cards.every((card) => {
        const bounds = card.getBoundingClientRect()
        const thumbnail = card.firstElementChild!.getBoundingClientRect()
        return thumbnail.left >= bounds.left && thumbnail.right <= bounds.right
      }),
    ),
  ).toBe(true)
  await dismissPhoneDialog(zoom)
  await clickReachable(
    frame.locator('.artboard-sheet').getByRole('button', { name: 'Close panel' }),
  )
  const first = frame.locator('[data-page-thumb]').first()
  await expectReachable(first)
  await first.click({ button: 'right' })
  await clickReachable(frame.getByRole('menuitem', { name: 'Add section', exact: true }))
  await elements(frame)
  await clickReachable(frame.getByRole('button', { name: 'Section Zoom', exact: true }))
  await inspectPhoneDialog(zoom)
  await dismissPhoneDialog(zoom)
  await expectMobileShell(page, frame)
})
