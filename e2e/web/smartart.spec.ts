// SPDX-License-Identifier: Apache-2.0
// SmartArt diagrams (docs/spec/smartart.md, Element and editor): the node panel on the
// context toolbar edits the outline, each action one undo step.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.slides').click()
})

const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

test('Insert › SmartArt adds a diagram whose node panel adds a node and changes the layout, undone in one step each', async ({
  page,
}) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-smartart="basic-process"]').click()
  const group = frame.locator(`${canvas} [data-el-type="group"]`)
  await expect(group).toHaveCount(1)
  const texts = group.locator('[data-el-type="text"]')
  await expect(texts).toHaveCount(3)

  const panel = frame.locator('[data-smartart-controls]')
  await expect(panel).toBeVisible()
  const shapes = group.locator('[data-el-type="shape"]')
  await panel.locator('[data-smartart-action="add"]').click()
  await expect(texts).toHaveCount(4)
  await expect(shapes).toHaveCount(7)

  const layout = panel.locator('[data-smartart-layout]')
  await layout.click()
  await frame.locator('[role="option"][data-value="basic-cycle"]').click()
  await expect(layout).toContainText('Basic Cycle')
  // four circles with an arrow after each, where the process had three arrows between four boxes
  await expect(shapes).toHaveCount(8)
  await expect(texts).toHaveCount(4)

  // the selection may go with an undo: the canvas, not the panel, tells the state
  await frame.locator('.artboard-root').press('Control+z')
  await expect(shapes).toHaveCount(7)
  await frame.locator('.artboard-root').press('Control+z')
  await expect(texts).toHaveCount(3)
  await expect(shapes).toHaveCount(5)
})
