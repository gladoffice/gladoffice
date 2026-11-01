// SPDX-License-Identifier: Apache-2.0
// The Layers panel as a tree (docs/spec/editors.md, Layers panel), on a website template
// whose texts sit six groups deep.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.use({ viewport: { width: 1600, height: 1000 } })

const TEMPLATE = 'website-hien-hue-slow-walks-g12676'
// home-section-features › home-al-12 › home-collection-features › home-al-11 ›
// home-item-route-roofs › home-al-8 › home-r1h (a text)
const PATH = [
  'home-section-features',
  'home-al-12',
  'home-collection-features',
  'home-al-11',
  'home-item-route-roofs',
  'home-al-8',
]
const DEEP = 'home-r1h'

async function openTemplate(page: Page): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.goto(`/#/templates/${TEMPLATE}`)
  const use = page.locator('.template-preview').getByRole('button', { name: 'Use this template' })
  await expect(use).toBeEnabled({ timeout: 30_000 })
  await use.click()
  const design = await editor(page, 'design')
  await expect(design.locator(`.artboard-viewport [data-el-id="${DEEP}"]`)).toBeAttached()
  await design.getByRole('button', { name: 'Layers', exact: true }).click()
  await expect(design.getByRole('tree', { name: 'Layers' })).toBeVisible()
  return design
}

const row = (design: FrameLocator, id: string) => design.locator(`[data-layer-id="${id}"]`)

test('the Layers panel reveals a deeply nested text selected on the page', async ({ page }) => {
  const design = await openTemplate(page)
  // the deep text is not shown while its groups are collapsed
  await expect(row(design, DEEP)).toHaveCount(0)
  // select it outside the panel: Find selects the text itself, at any depth
  const text = (await design.locator(`.artboard-viewport [data-el-id="${DEEP}"]`).innerText())
    .trim()
    .replace(/\s+/g, ' ')
  await design.locator('.artboard-viewport').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+f')
  await design.getByRole('textbox', { name: 'Find' }).fill(text)
  await page.keyboard.press('Enter')
  await expect(row(design, DEEP)).toBeVisible()
  await expect(row(design, DEEP)).toHaveAttribute('aria-selected', 'true')
  await expect(row(design, DEEP)).toHaveAttribute('aria-level', String(PATH.length + 1))
  for (const id of PATH) await expect(row(design, id)).toHaveAttribute('aria-expanded', 'true')
})

test('a text picked in the Layers tree is selected on the canvas', async ({ page }) => {
  const design = await openTemplate(page)
  // open the groups with the keyboard: → expands, ↓ moves on
  for (const id of PATH) {
    await row(design, id).click()
    await page.keyboard.press('ArrowRight')
    await expect(row(design, id)).toHaveAttribute('aria-expanded', 'true')
  }
  await row(design, DEEP).click()
  await expect(row(design, DEEP)).toHaveAttribute('aria-selected', 'true')
  // the selection frame is drawn around the text, in view
  const frame = design.locator('.artboard-selection-frame').first()
  await expect(frame).toBeVisible()
  const target = (await design
    .locator(`.artboard-viewport [data-el-id="${DEEP}"]`)
    .first()
    .boundingBox())!
  const box = (await frame.boundingBox())!
  expect(Math.abs(box.x - target.x)).toBeLessThan(4)
  expect(Math.abs(box.y - target.y)).toBeLessThan(4)
  const view = (await design.locator('.artboard-viewport').boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(view.y)
  expect(box.y + box.height).toBeLessThanOrEqual(view.y + view.height)
  // ↑ moves the focus without nudging the text
  await page.keyboard.press('ArrowUp')
  const after = (await design
    .locator(`.artboard-viewport [data-el-id="${DEEP}"]`)
    .first()
    .boundingBox())!
  expect(after.y).toBe(target.y)
})

test('dragging a row reorders it among its siblings', async ({ page }) => {
  const design = await openTemplate(page)
  for (const id of PATH) {
    await row(design, id).click()
    await page.keyboard.press('ArrowRight')
  }
  const parent = PATH[PATH.length - 1]!
  const siblings = async () =>
    design
      .locator(`[role="treeitem"][aria-level="${PATH.length + 1}"]`)
      .evaluateAll((rows) =>
        rows
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
          .map((r) => r.getAttribute('data-layer-id')),
      )
  const before = await siblings()
  expect(before).toEqual(['home-al-7', 'home-r1b', 'home-r1h'])
  // drag the bottom row (the first child) above the top one
  await row(design, 'home-r1h').dragTo(row(design, 'home-al-7'), {
    targetPosition: { x: 40, y: 3 },
  })
  await expect.poll(siblings).toEqual(['home-r1h', 'home-al-7', 'home-r1b'])
  // still inside the same group, and undo puts it back
  await expect(row(design, parent)).toHaveAttribute('aria-expanded', 'true')
  await design.locator('.artboard-viewport').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect.poll(siblings).toEqual(before)
})
