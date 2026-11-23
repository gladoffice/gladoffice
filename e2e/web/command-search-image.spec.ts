// SPDX-License-Identifier: Apache-2.0
// The image editor's command search (docs/spec/command-search.md): the quick-access button
// and the key open it, Enter shows the command where it lives and highlights it and nothing
// runs; Run (Shift+Enter) runs a direct command, which Undo reverts.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { expectPulse, recordPulses } from './helpers/command-search'

test.setTimeout(120_000)

const KEY = process.platform === 'darwin' ? 'Control+Meta+KeyU' : 'Alt+KeyQ'

async function open(page: Page): Promise<Locator> {
  await page.setViewportSize({ width: 1280, height: 800 })
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card[data-kind="image"]').click()
  const root = await editor(page, 'image')
  await expect(root.locator('.gladoffice-quick-access')).toBeVisible({ timeout: 60_000 })
  return root
}

/** types `query` in the open search and waits for its rows */
async function search(root: Locator, query: string): Promise<void> {
  const field = root.locator(
    '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
  )
  await expect(field).toBeFocused()
  await field.fill(query)
  await expect(
    root.locator('.gladoffice-command-search-list [role="option"]').first(),
  ).toBeVisible()
}

test('image: search, Enter and the target is highlighted', async ({ page }) => {
  const root = await open(page)
  const save = root.locator('[data-command="quick.save"]')
  const saved = await save.isDisabled()

  // the button: Image › Image rotation › Rotate 90° right opens both menus, takes the focus and pulses
  await root.locator('[data-command="quick.search"]').click()
  await search(root, 'rotate 90 right')
  await recordPulses(root)
  await page.keyboard.press('Enter')
  await expect(root.locator('.gladoffice-command-search')).toHaveCount(0)
  const rotate = root.locator('[data-command="image.image.rotate-right"]')
  await expect(rotate).toBeVisible()
  await expect(rotate).toBeFocused()
  await expectPulse(rotate)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  // the key, and an alias: "magic wand" finds Select by color, shown in its flyout, not chosen
  await page.keyboard.press(KEY)
  await search(root, 'magic wand')
  await recordPulses(root)
  await page.keyboard.press('Enter')
  const tool = root
    .locator('[data-pe-flyout-tool="selectColor"], .pe-rail [data-pe-tool="selectColor"]')
    .first()
  await expect(tool).toBeVisible()
  await expect(tool).toBeFocused()
  await expectPulse(tool)
  await expect(root.locator('.pe-rail [aria-pressed="true"]')).toHaveAttribute(
    'data-pe-group',
    'brush',
  )

  // nothing ran: the picture is as it was
  expect(await save.isDisabled()).toBe(saved)
  await expect(root.locator('[data-command="quick.undo"]')).toBeDisabled()
})

test('image: Run executes a direct command and Undo reverts it', async ({ page }) => {
  const root = await open(page)
  const undo = root.locator('[data-command="quick.undo"]')
  await expect(undo).toBeDisabled()
  const layers = root.locator('[data-pe-layer]')
  const before = await layers.count()

  // New layer has Run: Shift+Enter clicks it
  await root.locator('[data-command="quick.search"]').click()
  await search(root, 'new layer')
  await page.keyboard.press('Shift+Enter')
  await expect(layers).toHaveCount(before + 1)
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(layers).toHaveCount(before)

  // a colour is picked in place: its row has no Run, and Shift+Enter only shows it
  await page.keyboard.press(KEY)
  await search(root, 'foreground color')
  const first = root.locator('.gladoffice-command-search-list [role="option"]').first()
  await expect(first).toContainText('Foreground color')
  await expect(first.locator('.gladoffice-command-search-run')).toHaveCount(0)

  // a click on the row outside Run shows the command without running it
  await page.keyboard.press('Escape')
  await page.keyboard.press(KEY)
  await search(root, 'new layer')
  await recordPulses(root)
  await root
    .locator('.gladoffice-command-search-list [role="option"]')
    .first()
    .locator('.gladoffice-command-search-name')
    .click()
  const button = root.locator('[data-pe-new-layer]')
  await expect(button).toBeFocused()
  await expectPulse(button)
  await expect(layers).toHaveCount(before)
})

test("image: a rail group's tools and Zoom's modes are the commands, and Run leaves no menu open", async ({
  page,
}) => {
  const root = await open(page)
  const rows = root.locator('.gladoffice-command-search-list [role="option"]')
  const pressed = root.locator('.pe-rail [aria-pressed="true"]')
  // the group buttons with more tools and Zoom are menu buttons, no commands
  await expect(root.locator('[data-pe-group="marquee"]')).toHaveAttribute('aria-haspopup', 'menu')
  await expect(root.locator('[data-pe-group="marquee"]')).not.toHaveAttribute('data-command', /./)
  await expect(root.locator('[data-view-tool="zoom"]')).toHaveAttribute('aria-haspopup', 'menu')
  // Ellipse select: Run chooses it, the marquee group then shows it, no flyout stays open
  await root.locator('[data-command="quick.search"]').click()
  await search(root, 'ellipse select')
  await expect(rows.first()).toContainText('Ellipse select')
  await page.keyboard.press('Shift+Enter')
  await expect(pressed).toHaveAttribute('data-pe-tool', 'selectEllipse')
  await expect(root.locator('[data-pe-group="marquee"]')).toHaveAttribute('data-pe-tool', 'selectEllipse')
  await expect(root.locator('[role="menu"]')).toHaveCount(0)
  // Zoom tool › Zoom out: Run chooses the Zoom tool in its zoom-out mode, its menu closed
  await page.keyboard.press(KEY)
  await search(root, 'zoom out')
  const zoomOut = rows.filter({ has: root.locator('.gladoffice-command-search-path', { hasText: 'Zoom tool' }) })
  await expect(zoomOut).toHaveCount(1)
  await zoomOut.locator('.gladoffice-command-search-run').click()
  const zoom = root.locator('[data-view-tool="zoom"]')
  await expect(zoom).toHaveAttribute('aria-pressed', 'true')
  await expect(zoom).toHaveAttribute('aria-expanded', 'false')
  await expect(root.locator('[role="menu"]')).toHaveCount(0)
})
