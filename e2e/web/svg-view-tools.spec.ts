// SPDX-License-Identifier: Apache-2.0
// SVG Vector's view tools (docs/spec/svg-editor.md, Zoom; docs/spec/editors.md, View tools):
// Hand and Zoom sit in the zoom bar before Zoom out, not in the tool rail, and H and Z still
// choose them; the Zoom tool zooms about the click.
import { expect, test } from '@playwright/test'
import { editor, featureSvg, featureSvgOff } from './helpers'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(120_000)

test("the SVG zoom bar's Hand and Zoom choose the tools, and H and Z still do", async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card[data-kind="svg"]').click()
  const root = await editor(page, 'svg')
  const bar = root.locator('.zoom-controls')
  const hand = bar.locator('[data-view-tool="hand"]')
  const zoom = bar.locator('[data-view-tool="zoom"]')
  await expect(zoom).toBeVisible({ timeout: 60_000 })
  await expect(root.locator('.toolbar [data-command="svg.tool.hand"]')).toHaveCount(0)
  const order = await bar
    .locator('button')
    .evaluateAll((buttons) =>
      buttons.map((b) => b.getAttribute('data-view-tool') ?? b.getAttribute('data-command') ?? ''),
    )
  expect(order.slice(0, 4)).toEqual(['shortcuts.list', 'hand', 'zoom', 'zoom.out'])
  // Zoom is a menu button: ArrowDown opens its menu, whose rows carry the commands; Escape
  // closes it and gives the focus back
  await expect(zoom).toHaveAttribute('aria-haspopup', 'menu')
  await zoom.focus()
  await page.keyboard.press('ArrowDown')
  const menu = root.locator('[data-view-zoom-menu]')
  await expect(menu).toBeVisible()
  await expect(zoom).toHaveAttribute('aria-expanded', 'true')
  await expect(menu.locator('[data-command="svg.zoomTool.out"]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(zoom).toBeFocused()
  await hand.click()
  await expect(hand).toHaveAttribute('aria-pressed', 'true')
  // the keys, from the canvas
  const canvas = root.locator('.canvas-viewport')
  await canvas.click({ position: { x: 20, y: 20 } })
  await page.keyboard.press('v')
  await page.keyboard.press('z')
  await expect(zoom).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('h')
  await expect(hand).toHaveAttribute('aria-pressed', 'true')
  // the Zoom tool zooms in on a click, out with Alt
  await zoom.click()
  const percent = bar.locator('[data-zoom-percent]')
  const before = Number.parseInt(await percent.innerText())
  await canvas.click({ position: { x: 200, y: 200 } })
  await expect.poll(async () => Number.parseInt(await percent.innerText())).toBeGreaterThan(before)
  await canvas.click({ position: { x: 200, y: 200 }, modifiers: ['Alt'] })
  await expect.poll(async () => Number.parseInt(await percent.innerText())).toBe(before)
})
