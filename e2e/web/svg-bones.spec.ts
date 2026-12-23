// SPDX-License-Identifier: Apache-2.0
// Bones in the SVG editor (docs/spec/svg-bones.md): a two-bone leg is drawn with the Bone tool,
// its parts attached, IK added, the target keyed in Animate mode, played and exported.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { editor, fallbackFileApis, featureSvg, featureSvgOff, fileMenuItem } from './helpers'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

type Point = [number, number]

/** The artboard's box, to place pointer gestures in fractions of its size. */
async function artboardPoint(root: Locator, [fx, fy]: Point): Promise<Point> {
  const box = (await root.getByRole('img', { name: /artboard/ }).boundingBox())!
  return [box.x + box.width * fx, box.y + box.height * fy]
}

async function dragOnArtboard(page: Page, root: Locator, from: Point, to: Point): Promise<void> {
  const [x1, y1] = await artboardPoint(root, from)
  const [x2, y2] = await artboardPoint(root, to)
  await page.mouse.move(x1, y1)
  await page.mouse.down()
  await page.mouse.move(x2, y2, { steps: 8 })
  await page.mouse.up()
}

/** Drags the centre of `handle` to the artboard point `to`. */
async function dragHandle(page: Page, root: Locator, handle: Locator, to: Point): Promise<void> {
  // hover waits until the handle stands still: the stage refits a frame after the timeline
  // opens or grows
  await handle.hover()
  const box = (await handle.boundingBox())!
  const [x, y] = await artboardPoint(root, to)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, y, { steps: 8 })
  await page.mouse.up()
}

async function drawRectangle(page: Page, root: Locator, from: Point, to: Point): Promise<void> {
  await root.getByRole('button', { name: 'Rectangle', exact: true }).click()
  await dragOnArtboard(page, root, from, to)
}

async function renameSelectedBone(root: Locator, name: string): Promise<void> {
  const row = root.locator('.bone-row.is-selected')
  await row.dblclick()
  const input = root.getByRole('textbox', { name: 'Bone name' })
  await input.fill(name)
  await input.press('Enter')
  await expect(root.getByRole('treeitem', { name })).toBeVisible()
}

async function attachLayer(page: Page, root: Locator, row: Locator, bone: string): Promise<void> {
  await row.click({ button: 'right' })
  await root.getByRole('menuitem', { name: 'Attach to bone' }).click()
  await root
    .getByRole('menu', { name: 'Attach to bone' })
    .getByRole('menuitem', { name: bone })
    .click()
  await expect(row.getByRole('img', { name: `Attached to ${bone}` })).toBeVisible()
}

test('a two-bone leg with IK is built, keyed, played and exported', async ({ page }, testInfo) => {
  await page.goto('/#/new/svg')
  const svg = await editor(page, 'svg')
  // a new drawing opens in Design mode
  await expect(svg.locator('[data-command="svg.mode.design"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )

  // the thigh and the shin parts, one above the other
  await drawRectangle(page, svg, [0.45, 0.2], [0.55, 0.45])
  await drawRectangle(page, svg, [0.45, 0.45], [0.55, 0.7])

  // Bone tool: the thigh, then the shin from its tip (a chain)
  await svg.getByRole('button', { name: 'Bone', exact: true }).click()
  await dragOnArtboard(page, svg, [0.5, 0.2], [0.5, 0.45])
  await dragOnArtboard(page, svg, [0.5, 0.45], [0.5, 0.7])
  await expect(svg.locator('.bone-overlay [data-bone-part="joint"]')).toHaveCount(2)

  // name the bones in the Bones tab
  await svg.getByRole('tab', { name: 'Bones' }).click()
  await svg.getByRole('treeitem').first().click()
  await renameSelectedBone(svg, 'thigh')
  await svg.getByRole('treeitem').nth(1).click()
  await renameSelectedBone(svg, 'shin')
  await expect(svg.getByRole('treeitem', { name: 'shin' })).toHaveAttribute('aria-level', '2')

  // attach: the top layer (drawn last) is the shin part
  await svg.getByRole('tab', { name: 'Layers' }).click()
  const rows = svg.locator('.layers-tree .layer-row')
  await attachLayer(page, svg, rows.nth(0), 'shin')
  await attachLayer(page, svg, rows.nth(1), 'thigh')

  // Add IK on the shin: thigh and shin reach for a new target at the shin's tip
  await svg.getByRole('tab', { name: 'Bones' }).click()
  await svg.getByRole('treeitem', { name: 'shin' }).click()
  await svg.getByRole('tab', { name: 'Properties' }).click()
  await svg.getByRole('button', { name: 'Add IK' }).click()
  await svg.getByRole('tab', { name: 'Bones' }).click()
  await expect(svg.getByRole('treeitem', { name: 'shin target' })).toBeVisible()
  await expect(svg.getByRole('button', { name: 'Flip bend of shin IK' })).toBeVisible()
  await expect(svg.locator('.bone-target')).toHaveCount(1)

  // Animate: the Bone tool is design-only; Animate records by default, so dragging the
  // target at two times keys it
  await svg.locator('[data-command="svg.mode.animate"]').click()
  await expect(svg.getByRole('button', { name: 'Bone', exact: true })).toBeDisabled()
  await expect(svg.getByRole('button', { name: 'Auto-key' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await dragHandle(page, svg, svg.locator('.bone-target'), [0.42, 0.66])
  await svg.locator('.canvas-viewport').focus()
  await page.keyboard.press('End')
  await dragHandle(page, svg, svg.locator('.bone-target'), [0.6, 0.6])
  await svg.getByRole('treeitem', { name: 'shin target' }).click()
  await expect(svg.locator('.timeline-bone-label', { hasText: 'shin target' })).toBeVisible()
  await expect(svg.locator('.timeline-row-label', { hasText: 'Position X' }).first()).toBeVisible()

  // play from the start: the shin part moves with the solved leg
  const shinPart = svg.locator('.artboard [data-node-id]').last()
  await svg.getByRole('button', { name: 'Go to start' }).click()
  const before = await shinPart.getAttribute('transform')
  await svg.getByRole('button', { name: 'Play animation' }).click()
  await expect.poll(() => shinPart.getAttribute('transform')).not.toBe(before)

  // File › Export, Animated SVG
  await fileMenuItem(page, /^Export…/)
  const dialog = svg.getByRole('dialog', { name: 'Export' })
  await dialog.getByRole('tab', { name: 'Animated SVG' }).click()
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download' }).click()
  const file = await download
  const path = testInfo.outputPath('leg.svg')
  await file.saveAs(path)
  const text = await readFile(path, 'utf8')
  expect(text).toContain('data-gladoffice-bone')
  expect(text).toMatch(/class="b-[^"]+"/)
  expect(text).toContain('@keyframes')
})
