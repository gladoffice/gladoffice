// SPDX-License-Identifier: Apache-2.0
// Shapes and WordArt in the new Slides (docs/spec/parity/slides-replacement.md, rows 83,
// 185 and 245): PowerPoint's shape gallery, pattern fills and the Transform gallery.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, insertSlideShape } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
})

const canvas = '[data-oab-page]:not([data-page-thumb] *)'

test("the shape gallery offers PowerPoint's groups and inserts a cube", async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  for (const group of ['Rectangles', 'Block arrows', 'Equation shapes', 'Flowchart', 'Callouts'])
    await expect(frame.getByText(group, { exact: true }).first()).toBeVisible()
  await expect(frame.locator('[data-shape^="prst:flowChart"]')).toHaveCount(28)
  await insertSlideShape(frame, 'prst:cube', { x: 0.4, y: 0.3 })
  const shape = frame.locator(`${canvas} [data-el-type="shape"]`)
  await expect(shape).toHaveCount(1)
  // its fill, its two shaded faces and its edges
  await expect(shape.locator('svg').first().locator(':scope > path')).toHaveCount(4)
  // its yellow handle sets its depth
  const handle = frame.locator('[data-adjust="adj"]')
  await expect(handle).toBeVisible()
  const before = await shape.locator('path').first().getAttribute('d')
  const h = (await handle.boundingBox())!
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + 30, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => shape.locator('path').first().getAttribute('d')).not.toBe(before)
})

test('the fill popover sets a pattern fill', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await insertSlideShape(frame, 'rect', { x: 0.4, y: 0.3 })
  await frame.getByRole('button', { name: 'Fill color', exact: true }).click()
  await frame.locator('[data-fill-tab="pattern"]').click()
  await expect(frame.locator('[data-patterns] [data-pattern]')).toHaveCount(48)
  await frame.locator('[data-pattern="dkUpDiag"]').click()
  await expect(frame.locator('[data-pattern="dkUpDiag"]')).toHaveAttribute('aria-pressed', 'true')
  const shape = frame.locator(`${canvas} [data-el-type="shape"]`)
  await expect(shape.locator('pattern')).toHaveCount(1)
  await expect(shape.locator('svg > path').first()).toHaveAttribute('fill', /url\(#.*-pattern\)/)
  // the background colour is the other side of the pattern
  await frame.locator('[data-pattern-side="bg"]').click()
  await expect(frame.locator('[data-pattern-side="bg"]')).toHaveAttribute('class', /shadow-sm/)
  // a solid colour takes the pattern away
  await frame.locator('[data-fill-tab="solid"]').click()
  await expect(shape.locator('pattern')).toHaveCount(0)
})

test('the Transform gallery warps WordArt', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Transform', exact: true }).click()
  await frame.locator('[data-warp-preset="textInflate"]').click()
  const warped = frame.locator(`${canvas} [data-el-type="text"] svg[data-warp="textInflate"]`)
  await expect(warped).toHaveCount(1)
  // each glyph is drawn on its own, stretched
  expect(await warped.locator('text').count()).toBeGreaterThan(3)
  await frame.getByRole('button', { name: 'Transform', exact: true }).click()
  await frame.locator('[data-warp-preset="none"]').click()
  await expect(frame.locator(`${canvas} [data-el-type="text"] svg[data-warp]`)).toHaveCount(0)
})
