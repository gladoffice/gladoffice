// SPDX-License-Identifier: Apache-2.0
// Background layers and board shapes of the 2D canvas fly-through (docs/spec/fly-through.md,
// 12 and 10.1): a preset adds its layers, which the show draws behind the boards; a board's
// shape is an undoable choice of the canvas panel.
import { expect, test } from '@playwright/test'
import { openTemplate } from './fly-through-helpers'

const DECK = 'presentation-spare-cuff-repair-tag'

test.describe.configure({ timeout: 180_000 })

test('a landscape preset adds background layers that Present draws', async ({ page }) => {
  const { frame } = await openTemplate(page, DECK)
  await frame.locator('[data-command="panel.status.fly-through"]').click()
  const layers = frame.locator('section.background-layers')
  await expect(layers).toBeVisible({ timeout: 30_000 })
  const rows = layers.locator('[data-fly-through-layer]')
  const before = await rows.count()
  await layers.locator('[data-layer-preset]').click()
  await frame.locator('.menu-select-drop [role="option"][data-value="lunar"]').click()
  await expect.poll(() => rows.count(), { timeout: 30_000 }).toBeGreaterThan(before)
  await frame.locator('[data-command="fly-through.done"]').click()
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await expect(frame.locator('.fly-through-show [data-back-layer]').first()).toBeAttached({
    timeout: 30_000,
  })
  await page.keyboard.press('Escape')
})

test("a board's shape is chosen in the canvas panel and undone as one step", async ({ page }) => {
  const { frame } = await openTemplate(page, DECK)
  await frame.locator('[data-command="panel.status.fly-through"]').click()
  const shape = frame.locator('[data-fly-through-panel="canvas"] [data-board-shape]')
  await expect(shape).toBeVisible({ timeout: 30_000 })
  await expect(shape).toContainText('Rounded')
  await shape.click()
  await frame.locator('.menu-select-drop [role="option"][data-value="circle"]').click()
  await expect(shape).toContainText('Circle')
  await frame.getByRole('button', { name: 'Undo', exact: true }).first().click()
  await expect(shape).toContainText('Rounded')
})
