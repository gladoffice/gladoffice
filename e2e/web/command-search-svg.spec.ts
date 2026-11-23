// SPDX-License-Identifier: Apache-2.0
// SVG Vector's command search (docs/spec/command-search.md): the quick-access button and the
// key open it, Enter shows the command where it lives and highlights it, and nothing runs.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, featureSvg, featureSvgOff } from './helpers'
import { expectPulse, recordPulses } from './helpers/command-search'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(120_000)

async function open(page: Page): Promise<Locator> {
  await page.goto('/')
  await page.locator('.create-card[data-kind="svg"]').click()
  const root = await editor(page, 'svg')
  await expect(root.locator('.gladoffice-quick-access')).toBeVisible({ timeout: 60_000 })
  return root
}

/** types `query` in the open search and presses Enter */
async function search(page: Page, root: Locator, query: string): Promise<void> {
  const field = root.locator(
    '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
  )
  await expect(field).toBeFocused()
  await recordPulses(field)
  await field.fill(query)
  await expect(
    root.locator('.gladoffice-command-search-list [role="option"]').first(),
  ).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(root.locator('.gladoffice-command-search')).toHaveCount(0)
}

test('svg: search, Enter and the target is highlighted', async ({ page }) => {
  const root = await open(page)
  const save = root.locator('[data-command="quick.save"]')
  await expect(save).toBeDisabled()

  // the button: View › Snap opens its menu, takes the focus and pulses, and is not toggled
  await root.locator('[data-command="quick.search"]').click()
  await search(page, root, 'snap')
  const snap = root.locator('[data-command="svg.view.snap"]')
  await expect(snap).toBeVisible()
  await expect(snap).toBeFocused()
  await expectPulse(snap)
  const checked = await snap.getAttribute('aria-checked')
  await page.keyboard.press('Escape')

  // the key: the Rectangle tool is shown in the rail, not chosen
  await page.keyboard.press(process.platform === 'darwin' ? 'Control+Meta+KeyU' : 'Alt+KeyQ')
  await search(page, root, 'square')
  const tool = root.locator('[data-command="svg.tool.rect"]')
  await expect(tool).toBeVisible()
  await expect(tool).toBeFocused()
  await expectPulse(tool)
  await expect(tool).not.toHaveClass(/is-active/)

  // nothing ran: the drawing is unchanged and Snap kept its state
  await expect(save).toBeDisabled()
  await root.getByRole('button', { name: 'View', exact: true }).click()
  await expect(snap).toHaveAttribute('aria-checked', checked!)
})

/** drags a rectangle across the middle of the artboard; it stays selected */
async function drawRectangle(page: Page, root: Locator): Promise<void> {
  await root.locator('[data-command="svg.tool.rect"]').click()
  const box = (await root.getByRole('img', { name: /artboard/ }).boundingBox())!
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 8 })
  await page.mouse.up()
}

test('svg: Run executes a command and Undo reverts it; a value picker has no Run', async ({
  page,
}) => {
  const root = await open(page)
  await drawRectangle(page, root)
  const shapes = root.locator('.artboard [data-node-id]')
  await expect(shapes).toHaveCount(1)
  const searchButton = root.locator('[data-command="quick.search"]')
  const option = root.locator('.gladoffice-command-search-list [role="option"]').first()

  // Run (the row's button) duplicates the selected rectangle, as Edit › Duplicate would
  await searchButton.click()
  await root
    .locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
    .fill('duplicate')
  await expect(option).toContainText('Duplicate')
  await option.locator('.gladoffice-command-search-run').click()
  await expect(shapes).toHaveCount(2)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+KeyZ' : 'Control+KeyZ')
  await expect(shapes).toHaveCount(1)

  // Shift+Enter runs too: Group puts the rectangle in a group, Undo takes it out again (the
  // rectangle is selected again first: Group acts on a selection)
  await shapes.first().click()
  await searchButton.click()
  await root
    .locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
    .fill('group')
  await expect(option).toContainText('Group')
  await page.keyboard.press('Shift+Enter')
  await expect(root.locator('.artboard [data-node-id] [data-node-id]')).toHaveCount(1)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+KeyZ' : 'Control+KeyZ')
  await expect(root.locator('.artboard [data-node-id] [data-node-id]')).toHaveCount(0)

  // the zoom percentage picks a value in place: no Run on its row
  await searchButton.click()
  await root
    .locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
    .fill('zoom level')
  await expect(option).toBeVisible()
  await expect(option.locator('.gladoffice-command-search-run')).toHaveCount(0)

  // a click on the row outside Run shows the command and runs nothing
  await root
    .locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
    .fill('duplicate')
  await expect(option).toContainText('Duplicate')
  await recordPulses(option)
  await option.locator('.gladoffice-command-search-name').click()
  const row = root.locator('[data-command="svg.edit.duplicate"]')
  await expect(row).toBeVisible()
  await expect(row).toBeFocused()
  await expectPulse(row)
  await expect(shapes).toHaveCount(1)
})

test("svg: Zoom's modes are the commands, and Run on Zoom out leaves its menu closed", async ({ page }) => {
  const root = await open(page)
  const zoom = root.locator('[data-view-tool="zoom"]')
  await expect(zoom).toHaveAttribute('aria-haspopup', 'menu')
  await root.locator('[data-command="quick.search"]').click()
  const field = root.locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
  await expect(field).toBeFocused()
  await field.fill('zoom out')
  const rows = root.locator('.gladoffice-command-search-list [role="option"]')
  const zoomOut = rows.filter({ has: root.locator('.gladoffice-command-search-path', { hasText: 'Zoom tool' }) })
  await expect(zoomOut).toHaveCount(1)
  await zoomOut.locator('.gladoffice-command-search-run').click()
  await expect(zoom).toHaveAttribute('aria-pressed', 'true')
  await expect(zoom).toHaveAttribute('aria-expanded', 'false')
  await expect(root.locator('[data-view-zoom-menu]')).toHaveCount(0)
})
