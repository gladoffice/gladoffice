// SPDX-License-Identifier: Apache-2.0
// The Layers panel as a tree (docs/spec/editors.md, Layers panel), on a website template
// whose texts sit six groups deep.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.use({ viewport: { width: 1600, height: 1000 } })

const TEMPLATE = 'website-hien-hue-slow-walks-g12676'
// "Past the Verandas" sits six groups deep (features section › … › a route card's column)
// with its body text and a group as siblings; the editor gives elements new ids, so rows
// are found by their names
const DEEP = 'Past the Verandas'
const DEPTH = 6
const BODY = /^A sample morning route/

async function openTemplate(page: Page): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.goto(`/#/templates/${TEMPLATE}`)
  const use = page.locator('.template-preview').getByRole('button', { name: 'Use this template' })
  await expect(use).toBeEnabled({ timeout: 30_000 })
  await use.click()
  const design = await editor(page, 'design')
  await expect(design.locator('.artboard-page-shell [data-el-id]').first()).toBeVisible()
  await design.getByRole('button', { name: 'Layers', exact: true }).click()
  await expect(design.getByRole('tree', { name: 'Layers' })).toBeVisible()
  return design
}

const row = (design: FrameLocator, name: string | RegExp) =>
  design.getByRole('treeitem', { name, exact: typeof name === 'string' })

/** selects the deep text with Find, which selects a text at any depth */
async function findDeep(page: Page, design: FrameLocator) {
  await design.locator('.artboard-viewport').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+f')
  await design.getByRole('textbox', { name: 'Find' }).fill(DEEP)
  await page.keyboard.press('Enter')
  await expect(row(design, DEEP)).toHaveAttribute('aria-selected', 'true')
}

/** the rows at the deep text's level, top to bottom */
const deepSiblings = (design: FrameLocator) =>
  design
    .locator(`[role="treeitem"][aria-level="${DEPTH + 1}"]`)
    .evaluateAll((rows) =>
      rows
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .map((r) => r.getAttribute('aria-label')),
    )

test('the Layers panel reveals a deeply nested text selected on the page', async ({ page }) => {
  const design = await openTemplate(page)
  // collapsed groups hide it
  await expect(row(design, DEEP)).toHaveCount(0)
  await findDeep(page, design)
  await expect(row(design, DEEP)).toBeVisible()
  await expect(row(design, DEEP)).toHaveAttribute('aria-level', String(DEPTH + 1))
  // every group around it is open, one per level
  const open = design.locator('[role="treeitem"][aria-expanded="true"]')
  await expect(open).toHaveCount(DEPTH)
  const levels = await open.evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-level')))
  expect(levels).toEqual(['1', '2', '3', '4', '5', '6'])
})

test('a text picked in the Layers tree is selected on the canvas', async ({ page }) => {
  const design = await openTemplate(page)
  await findDeep(page, design)
  // scroll the canvas away, then pick the body text beside it in the tree
  await design.locator('.artboard-viewport').hover()
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 1500)
  await row(design, BODY).click()
  await expect(row(design, BODY)).toHaveAttribute('aria-selected', 'true')
  await expect(row(design, DEEP)).toHaveAttribute('aria-selected', 'false')
  // the selection frame is drawn around that text, and the canvas brought it into view
  const frame = design.locator('.artboard-selection-frame').first()
  await expect(frame).toBeVisible()
  // the body text's box on the canvas (an element holding no other element)
  const textBox = () =>
    design.locator('.artboard-viewport').evaluate((view, source) => {
      const re = new RegExp(source)
      const el = [...view.querySelectorAll<HTMLElement>('[data-el-id]')].find(
        (e) => !e.querySelector('[data-el-id]') && re.test(e.textContent?.trim() ?? ''),
      )
      const r = el!.getBoundingClientRect()
      return { x: r.x, y: r.y }
    }, BODY.source)
  // in the editor frame's own coordinates, as textBox()
  const box = await frame.evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect)
  const target = await textBox()
  expect(Math.abs(box.x - target.x)).toBeLessThan(4)
  expect(Math.abs(box.y - target.y)).toBeLessThan(4)
  const view = await design
    .locator('.artboard-viewport')
    .evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect)
  expect(box.y).toBeGreaterThanOrEqual(view.y)
  expect(box.y + box.height).toBeLessThanOrEqual(view.y + view.height)
  // Ctrl adds the heading; ↑ in the tree moves the focus and never nudges the text
  await row(design, DEEP).click({ modifiers: ['Control'] })
  await expect(row(design, DEEP)).toHaveAttribute('aria-selected', 'true')
  await expect(row(design, BODY)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowUp')
  expect((await textBox()).y).toBe(target.y)
})

test('dragging a row reorders it among its siblings', async ({ page }) => {
  const design = await openTemplate(page)
  await findDeep(page, design)
  const before = await deepSiblings(design)
  expect(before).toEqual(['Group', expect.stringMatching(BODY), DEEP])
  // drag the bottom row (the first child) above the top one
  const group = design.locator(`[role="treeitem"][aria-level="${DEPTH + 1}"][aria-label="Group"]`)
  await row(design, DEEP).dragTo(group, {
    targetPosition: { x: 60, y: 3 },
  })
  await expect.poll(() => deepSiblings(design)).toEqual([DEEP, 'Group', before[1]])
  // undo puts it back
  await design.locator('.artboard-viewport').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect.poll(() => deepSiblings(design)).toEqual(before)
})
