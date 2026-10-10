// SPDX-License-Identifier: Apache-2.0
// Editing in the new Slides (docs/spec/parity/slides-replacement.md): superscript and
// subscript, slide number fields, Enter to edit a text box, Change Shape, transitions
// applied to all slides.
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, repoRoot } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
})

const canvas = '[data-oab-page]:not([data-page-thumb] *)'

test('a text box takes Enter to edit, and superscript from the toolbar', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  // selected, not editing: Enter edits, typing replaces the text
  await page.keyboard.press('Enter')
  await page.keyboard.type('x2')
  await page.keyboard.press('Shift+ArrowLeft')
  await frame.getByRole('button', { name: 'Superscript', exact: true }).click()
  await page.keyboard.press('Escape')
  const sup = frame.locator(`${canvas} [data-el-type="text"] span[data-run*='"baseline":"super"']`)
  await expect(sup).toHaveText('2')
})

test("a slide number shows each slide's number", async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.locator('[data-insert-slide-number]').click()
  await expect(frame.locator(`${canvas} [data-el-type="text"]`).last()).toHaveText('1')
})

test('Change Shape keeps the shape and swaps its outline', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-shape="rect"]').first().click()
  await frame.getByRole('button', { name: 'Change shape', exact: true }).click()
  await frame.locator('[data-change-shape] [data-shape="circle"]').click()
  await expect(frame.locator(`${canvas} [data-el-type="shape"]`)).toHaveCount(1)
  await frame.getByRole('button', { name: 'Change shape', exact: true }).click()
  await expect(frame.locator('[data-change-shape] [data-shape="circle"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('align and indent paragraphs from the toolbar and the keyboard', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.keyboard.type('One')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Two')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Three')
  await page.keyboard.press('ArrowUp')
  // the caret's paragraph only
  await page.keyboard.press('ControlOrMeta+e')
  await page.keyboard.press('Alt+Shift+ArrowRight')
  const box = frame.locator(`${canvas} [data-el-type="text"]`)
  const para = (text: string) => box.locator('[data-para]', { hasText: text })
  await expect(para('Two')).toHaveAttribute('data-para', /"align":"center"/)
  await expect(para('Two')).toHaveAttribute('data-para', /"level":1/)
  await expect(para('One')).toHaveCount(0)
  // the whole box from the toolbar
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Increase list level', exact: true }).click()
  await expect(para('One')).toHaveAttribute('data-para', /"level":1/)
  await expect(para('Two')).toHaveAttribute('data-para', /"level":2/)
})

test("context menus follow PowerPoint's order, and text has its own", async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-shape="rect"]').first().click()
  const shape = frame.locator(`${canvas} [data-el-type="shape"]`)
  await shape.click({ button: 'right' })
  const items = frame.getByRole('menuitem')
  const labels = (await items.allTextContents()).map((s) => s.replace(/\s+/g, ' ').trim())
  const at = (name: string) => labels.findIndex((l) => l.startsWith(name))
  expect(at('Cut')).toBe(0)
  expect(at('Copy')).toBeLessThan(at('Paste'))
  expect(at('Change shape')).toBeLessThan(at('Edit points'))
  expect(at('Edit points')).toBeLessThan(at('Bring to front'))
  expect(at('Save as picture…')).toBeLessThan(at('Size and position…'))
  expect(at('Format…')).toBeLessThan(at('New comment'))
  expect(at('Bring to front')).toBeLessThan(at('Save as picture…'))
  expect(at('Delete')).toBe(labels.length - 1)
  await frame.getByRole('menuitem', { name: 'Flip horizontally' }).click()
  await expect(frame.getByRole('menuitem')).toHaveCount(0)

  // the text menu, inside a text being edited
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Plain')
  await page.keyboard.press('Escape')
  const word = frame.locator(`${canvas} [data-el-type="text"]`).last().getByText('Plain')
  const weight = () => word.evaluate((el) => getComputedStyle(el).fontWeight)
  const before = await weight()
  // Enter edits with the whole text selected
  await page.keyboard.press('Enter')
  await frame.locator('[contenteditable="true"]').click({ button: 'right' })
  await frame.getByRole('menuitem', { name: /^Bold/ }).click()
  await page.keyboard.press('Escape')
  await expect.poll(weight).not.toBe(before)
})

test('Tab steps through the elements and the Format Painter paints', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-shape="rect"]').first().click()
  await frame.locator('[data-shape="circle"]').first().click()
  const shapes = frame.locator(`${canvas} [data-el-type="shape"]`)
  await expect(shapes).toHaveCount(2)
  // nothing selected, then Shift+Tab picks the topmost element (the shape toolbar shows)
  await page.keyboard.press('Escape')
  await expect(frame.getByRole('button', { name: 'Change shape', exact: true })).toHaveCount(0)
  await frame.locator('.oab-viewport').focus()
  await page.keyboard.press('Shift+Tab')
  await expect(frame.getByRole('button', { name: 'Change shape', exact: true })).toBeVisible()

  // copy a heading's style and paint it onto body text
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Add a little body text' }).first().click()
  await page.keyboard.press('Escape')
  const texts = frame.locator(`${canvas} [data-el-type="text"]`)
  // the two just added come last, after the title slide's placeholders
  const n = await texts.count()
  const size = (i: number) =>
    texts
      .nth(i)
      .locator('div')
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize)
  const heading = await size(n - 2)
  expect(await size(n - 1)).not.toBe(heading)
  // the body text lies over the heading: pick the heading with Shift+Tab
  await page.keyboard.press('Escape')
  await frame.locator('.oab-viewport').focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await frame.locator('[data-format-painter] button').click()
  await texts.nth(n - 1).click()
  await expect.poll(() => size(n - 1)).toBe(heading)
})

test('find and replace across the slides', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  await frame.locator('[data-add-slide]').click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')

  await page.keyboard.press('ControlOrMeta+h')
  const bar = frame.locator('[data-find-bar]')
  await bar.locator('[data-find-query]').fill('heading')
  await expect(bar.locator('[data-find-count]')).toHaveText('0 / 2')
  await bar.locator('[data-find-query]').press('Enter')
  await expect(bar.locator('[data-find-count]')).toHaveText('1 / 2')
  await bar.locator('[data-find-replacement]').fill('title')
  await bar.locator('[data-replace-all]').click()
  await expect(bar.locator('[data-find-count]')).toHaveText('0 / 0')
  await expect(
    frame.locator(`${canvas} [data-el-type="text"]`, { hasText: 'Add a title' }),
  ).toHaveCount(1)
  await bar.locator('[data-find-query]').press('Escape')
  await expect(bar).toHaveCount(0)
})

test('header and footer on every slide', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.locator('[data-add-slide]').click()
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.locator('[data-open-header-footer]').click()
  const dialog = frame.locator('[data-header-footer]')
  await dialog.getByRole('switch', { name: 'Slide number' }).click()
  await dialog.getByRole('switch', { name: 'Footer' }).click()
  await dialog.locator('[data-footer-text]').fill('Quarterly review')
  await dialog.locator('[data-footer-apply-all]').click()
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  for (const i of [0, 1]) {
    await thumbs.nth(i).click()
    await expect(
      frame.locator(`${canvas} [data-el-type="text"]`, { hasText: 'Quarterly review' }),
    ).toHaveCount(1)
    await expect(
      frame.locator(`${canvas} [data-el-type="text"]`, { hasText: String(i + 1) }),
    ).not.toHaveCount(0)
  }
})

test('edit points drags a vertex of a shape', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  // Insert › Shapes arms the shape; a click on the slide draws it (PowerPoint)
  await frame.locator('[data-shape="rect"]').first().click()
  const slide = frame.locator(canvas).first()
  const b = (await slide.boundingBox())!
  await slide.click({ position: { x: b.width * 0.3, y: b.height * 0.3 }, force: true })
  const shape = frame.locator(`${canvas} [data-el-type="shape"]`)
  await expect(shape).toHaveCount(1)
  await shape.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Edit points' }).click()
  const points = frame.locator('[data-edit-points] [data-point]')
  await expect(points).toHaveCount(4)
  const path = () => shape.locator('path').first().getAttribute('d')
  const before = await path()
  const box = (await points.first().boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 40, box.y + 30, { steps: 4 })
  await page.mouse.up()
  await expect.poll(path).not.toBe(before)
  await page.keyboard.press('Escape')
  await expect(points).toHaveCount(0)
})

test('the equation dialog inserts and updates a formula', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-equation]').click()
  await frame.locator('[data-equation-latex]').fill('a^2 + b^2 = c^2')
  await expect(frame.locator('[data-equation-preview] math')).toHaveCount(1)
  await frame.locator('[data-equation-apply]').click()
  const pictures = frame.locator(`${canvas} [data-el-type="image"]`)
  await expect(pictures).toHaveCount(1)
  const before = await pictures.locator('img').getAttribute('src')
  await frame.locator('[data-edit-equation]').click()
  await expect(frame.locator('[data-equation-latex]')).toHaveValue('a^2 + b^2 = c^2')
  await frame.locator('[data-equation-latex]').fill('E = mc^2')
  await frame.locator('[data-equation-apply]').click()
  await expect(pictures).toHaveCount(1)
  await expect.poll(() => pictures.locator('img').getAttribute('src')).not.toBe(before)
})

test('SmartArt inserts a group of shapes with text', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-smartart="basic-process"]').click()
  const group = frame.locator(`${canvas} [data-el-type="group"]`)
  await expect(group).toHaveCount(1)
  await expect(group.locator('[data-el-type="text"]')).toHaveCount(3)
  await expect(group.locator('[data-el-type="shape"]')).toHaveCount(5)
})

test('remove background makes a transparent picture', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
  const uploads = frame.locator('[aria-label="Uploads"]')
  await uploads
    .locator('input[type="file"]')
    .setInputFiles(resolve(repoRoot, 'apps/web/public/icon-192.png'))
  await uploads.locator('[role="button"][draggable="true"]').first().click()
  const picture = frame.locator(`${canvas} [data-el-type="image"] img`)
  await expect(picture).toHaveCount(1)
  const before = await picture.getAttribute('src')
  await frame.locator('[data-remove-background-open]').click()
  const apply = frame.locator('[data-cutout-apply]')
  await expect(apply).toBeEnabled()
  await apply.click()
  await expect.poll(() => picture.getAttribute('src')).not.toBe(before)
  expect(await picture.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
})
