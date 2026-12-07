// SPDX-License-Identifier: Apache-2.0
// Search commands in the PDF editor (docs/spec/command-search.md): the button and the key
// open it, Enter shows a ribbon menu row on its tab without running it, Run (Shift+Enter)
// runs a command and Undo takes it back, and a colour picker offers no Run.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { expectPulse, recordPulses } from './helpers/command-search'

test.setTimeout(120_000)

async function open(page: Page): Promise<FrameLocator> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card[data-kind="pdf"]').click()
  const root = await editor(page, 'pdf')
  await expect(root.locator('[data-testid="page-0"]')).toBeVisible({ timeout: 60_000 })
  return root
}

const searchKey = process.platform === 'darwin' ? 'Control+Meta+U' : 'Alt+Q'
const field = (root: FrameLocator) =>
  root.locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
const row = (root: FrameLocator, name: string) =>
  root.locator('.gladoffice-command-search-list [role="option"]').filter({ hasText: name }).first()
const pageBox = async (root: FrameLocator) => {
  const box = (await root.locator('[data-testid="page-0"]').boundingBox())!
  return box.width > box.height ? 'landscape' : 'portrait'
}

test('pdf: search, Enter and the target is highlighted', async ({ page }) => {
  const root = await open(page)
  const before = await pageBox(root)
  // with the button
  await root.locator('[data-command="quick.search"]').click()
  await expect(field(root)).toBeFocused()
  await field(root).fill('turn clockwise')
  await page.keyboard.press('Escape')
  await expect(field(root)).toHaveCount(0)
  // with the key
  await root.locator('[data-testid="page-0"]').click()
  await page.keyboard.press(searchKey)
  await expect(field(root)).toBeFocused()
  await recordPulses(field(root))
  await field(root).fill('rotate right 90')
  await expect(row(root, 'Rotate right 90°')).toBeVisible()
  await page.keyboard.press('Enter')
  const target = root.locator('[role="menu"] [data-command="ribbon-menu.rotateRight"]')
  await expect(target).toBeVisible()
  await expect(target).toBeFocused()
  await expectPulse(target)
  // nothing ran: the page is as it was
  expect(await pageBox(root)).toBe(before)
})

test('pdf: Run rotates the pages and Undo takes it back', async ({ page }) => {
  const root = await open(page)
  const before = await pageBox(root)
  await page.keyboard.press(searchKey)
  await field(root).fill('rotate right 90')
  await expect(
    row(root, 'Rotate right 90°').locator('.gladoffice-command-search-run'),
  ).toBeVisible()
  await page.keyboard.press('Shift+Enter')
  await expect.poll(() => pageBox(root)).not.toBe(before)
  await root.locator('[data-command="quick.undo"]').click()
  await expect.poll(() => pageBox(root)).toBe(before)
})

test('pdf: a colour picker has no Run and a click on its row shows it', async ({ page }) => {
  const root = await open(page)
  await root.locator('[data-command="quick.search"]').click()
  await field(root).fill('stroke')
  const stroke = row(root, 'Stroke')
  await expect(stroke).toBeVisible()
  await expect(stroke.locator('.gladoffice-command-search-run')).toHaveCount(0)
  await recordPulses(stroke)
  // a click anywhere on the row outside Run shows the control
  await stroke.locator('.gladoffice-command-search-name').click()
  const picker = root.locator('[data-command="ribbon.review.stroke"]')
  await expect(picker).toBeFocused()
  // the colour well is drawn by its button: the pulse shows there
  await expectPulse(picker.locator('xpath=ancestor::*[self::button or self::label][1]'))
})
