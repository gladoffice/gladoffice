// SPDX-License-Identifier: Apache-2.0
// The image editor's tool rail and view tools (docs/spec/image-editor.md, Tool rail and
// Status bar; docs/spec/editors.md, View tools): a long press on a group opens its flyout at
// 350 ms and a drag onto a tool chooses it; a group is one button whose ArrowDown opens its
// flyout; Hand and Zoom sit in the status bar before Zoom
// out, and H and Z still choose them.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const pressed = '[data-pe-group][aria-pressed="true"]'

test('a long press on a rail group and a drag onto a flyout tool chooses it', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const marquee = root.locator('[data-pe-group="marquee"]')
  await expect(marquee).toBeVisible()
  // a short press chooses the group's shown tool, no flyout
  await marquee.click()
  await expect(root.locator(pressed)).toHaveAttribute('data-pe-tool', 'selectRect')
  await expect(root.locator('[data-pe-flyout]')).toHaveCount(0)
  // a long press on another group opens its flyout while the button is still held
  const lasso = root.locator('[data-pe-group="lasso"]')
  const box = (await lasso.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  const flyout = root.locator('[data-pe-flyout="lasso"]')
  await expect(flyout).toBeVisible()
  // its letters once, in the footer
  await expect(flyout.locator('[data-pe-flyout-keys] kbd').first()).toHaveText('L')
  await expect(flyout.locator('[data-pe-flyout-tool] kbd')).toHaveCount(0)
  // a drag onto Polygonal lasso and a release there chooses it and closes the flyout
  const target = (await flyout.locator('[data-pe-flyout-tool="lassoPolygon"]').boundingBox())!
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(root.locator(pressed)).toHaveAttribute('data-pe-tool', 'lassoPolygon')
  await expect(root.locator('[data-pe-flyout]')).toHaveCount(0)
  // a press on the current group opens the flyout at once; releasing on it keeps it open
  await root.locator('[data-pe-group="lasso"]').click()
  await expect(root.locator('[data-pe-flyout="lasso"]')).toBeVisible()
  await expect(root.locator(pressed)).toHaveAttribute('data-pe-tool', 'lassoPolygon')
  await page.keyboard.press('Escape')
  await expect(root.locator('[data-pe-flyout]')).toHaveCount(0)
})

test('a rail group is one button and the keyboard opens its flyout from it', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const marquee = root.locator('[data-pe-group="marquee"]')
  await expect(marquee).toBeVisible()
  // no wrapper and no second button: the group's button is the rail's own child
  await expect(root.locator('.pe-rail > [data-pe-group="marquee"]')).toHaveCount(1)
  await expect(root.locator('.pe-rail button button, .pe-rail [data-pe-more]')).toHaveCount(0)
  await expect(marquee).toHaveAttribute('aria-haspopup', 'menu')
  await expect(marquee).toHaveAttribute('aria-expanded', 'false')
  // the corner arrow is the button's own drawing, in its bottom-right corner
  const arrow = await marquee.evaluate((b) => {
    const after = getComputedStyle(b, '::after')
    return { content: after.content, right: after.right, bottom: after.bottom }
  })
  expect(arrow).toEqual({ content: '""', right: '2px', bottom: '2px' })
  // Enter chooses the shown tool; ArrowDown opens the flyout; Escape gives the focus back
  await marquee.focus()
  await page.keyboard.press('Enter')
  await expect(root.locator(pressed)).toHaveAttribute('data-pe-tool', 'selectRect')
  await expect(root.locator('[data-pe-flyout]')).toHaveCount(0)
  await page.keyboard.press('ArrowDown')
  await expect(root.locator('[data-pe-flyout="marquee"]')).toBeVisible()
  await expect(marquee).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(root.locator(pressed)).toHaveAttribute('data-pe-tool', 'selectEllipse')
  await expect(root.locator('[data-pe-flyout]')).toHaveCount(0)
  await marquee.focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(root.locator('[data-pe-flyout="marquee"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(root.locator('[data-pe-flyout]')).toHaveCount(0)
  await expect(marquee).toBeFocused()
})

test('Hand and Zoom sit in the status bar before Zoom out and H and Z still choose them', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const status = root.locator('.pe-status')
  const hand = status.locator('[data-view-tool="hand"]')
  const zoom = status.locator('[data-view-tool="zoom"]')
  await expect(zoom).toBeVisible()
  await expect(root.locator('.pe-rail [data-pe-group="hand"], .pe-rail [data-pe-group="zoom"]')).toHaveCount(0)
  // Zoom is a menu button (editors.md, View tools)
  await expect(zoom).toHaveAttribute('aria-haspopup', 'menu')
  // the order: keyboard shortcuts, Hand, Zoom, Zoom out
  const order = await status
    .locator('button')
    .evaluateAll((buttons) =>
      buttons.map((b) => b.getAttribute('data-view-tool') ?? b.getAttribute('data-command') ?? ''),
    )
  const at = order.indexOf('hand')
  expect(order.slice(at - 1, at + 3)).toEqual(['shortcuts.list', 'hand', 'zoom', 'zoom.out'])
  // the keys
  await root.locator('[data-pe-canvas]').click()
  await page.keyboard.press('h')
  await expect(hand).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('z')
  await expect(zoom).toHaveAttribute('aria-pressed', 'true')
  await expect(hand).toHaveAttribute('aria-pressed', 'false')
  // a click zooms in about the pointer
  const percent = status.locator('[data-zoom-percent]')
  const before = await percent.innerText()
  await root.locator('[data-pe-canvas]').click()
  await expect(percent).not.toHaveText(before)
  // the buttons choose the tools too
  await page.keyboard.press('b')
  await hand.click()
  await expect(hand).toHaveAttribute('aria-pressed', 'true')
  // a long press on Zoom opens its menu upward; Zoom out sets the mode
  const zb = (await zoom.boundingBox())!
  await page.mouse.move(zb.x + zb.width / 2, zb.y + zb.height / 2)
  await page.mouse.down()
  const menu = root.locator('[data-view-zoom-menu]')
  await expect(menu).toBeVisible()
  const mb = (await menu.boundingBox())!
  expect(mb.y + mb.height).toBeLessThanOrEqual(zb.y + 1)
  await page.mouse.up()
  await menu.locator('[data-view-zoom-mode="out"]').click()
  await expect(menu).toHaveCount(0)
  await expect(zoom).toHaveAttribute('aria-pressed', 'true')
  const zoomed = await percent.innerText()
  await root.locator('[data-pe-canvas]').click()
  await expect
    .poll(async () => Number.parseInt(await percent.innerText()))
    .toBeLessThan(Number.parseInt(zoomed))
})
