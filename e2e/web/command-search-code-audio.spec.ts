// SPDX-License-Identifier: Apache-2.0
// Search commands in Code & Text and Audio (docs/spec/command-search.md): the button and the
// key open it, Enter shows a command without running it, Run (its button or Shift+Enter) runs
// one, Undo takes Audio's back, and a value picker offers no Run.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { expectPulse, recordPulses } from './helpers/command-search'

test.setTimeout(120_000)

async function open(page: Page, kind: 'code' | 'audio'): Promise<Locator> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator(`.create-card[data-kind="${kind}"]`).click()
  return editor(page, kind)
}

const searchKey = process.platform === 'darwin' ? 'Control+Meta+U' : 'Alt+Q'
const field = (root: Locator) =>
  root.locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
const row = (root: Locator, name: string) =>
  root.locator('.gladoffice-command-search-list [role="option"]').filter({ hasText: name }).first()

test('code: search, Enter and the target is highlighted', async ({ page }) => {
  const root = await open(page, 'code')
  const wrap = root.locator('[data-command="toolbar.wrap"]')
  await expect(wrap).toHaveAttribute('aria-pressed', 'false')
  await root.locator('[data-command="quick.search"]').click()
  await expect(field(root)).toBeFocused()
  await page.keyboard.press('Escape')
  await root.locator('.cm-content').click()
  await page.keyboard.press(searchKey)
  await field(root).fill('soft wrap')
  await recordPulses(field(root))
  await page.keyboard.press('Enter')
  await expect(wrap).toBeFocused()
  await expectPulse(wrap)
  // nothing ran
  await expect(wrap).toHaveAttribute('aria-pressed', 'false')
  await expect(root.locator('.cm-content')).toHaveText('')
})

test('code: Run turns Wrap lines on; the encoding picker has no Run', async ({ page }) => {
  const root = await open(page, 'code')
  await page.keyboard.press(searchKey)
  await field(root).fill('wrap')
  await row(root, 'Wrap lines').locator('.gladoffice-command-search-run').click()
  await expect(root.locator('[data-command="toolbar.wrap"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.keyboard.press(searchKey)
  await field(root).fill('charset')
  const encoding = row(root, 'Encoding')
  await expect(encoding).toBeVisible()
  await expect(encoding.locator('.gladoffice-command-search-run')).toHaveCount(0)
  await encoding.locator('.gladoffice-command-search-name').click()
  await expect(root.locator('[data-command="status.encoding"]')).toBeFocused()
})

test('audio: search, Enter and the target is highlighted', async ({ page }) => {
  const root = await open(page, 'audio')
  await root.locator('[data-command="quick.search"]').click()
  await expect(field(root)).toBeFocused()
  await page.keyboard.press('Escape')
  await page.keyboard.press(searchKey)
  await field(root).fill('room')
  await recordPulses(field(root))
  await page.keyboard.press('Enter')
  const reverb = root.locator('[data-command="effect.reverb"]')
  await expect(reverb).toBeVisible()
  await expect(reverb).toBeFocused()
  await expectPulse(reverb)
  // nothing ran: no effect's dialog
  await expect(root.getByRole('dialog')).toHaveCount(0)
})

test('audio: Run adds a track and Undo takes it back; Volume has no Run', async ({ page }) => {
  const root = await open(page, 'audio')
  await expect(root.locator('.au-track')).toHaveCount(1)
  await page.keyboard.press(searchKey)
  await field(root).fill('add track')
  await expect(row(root, 'Add track')).toBeVisible()
  await page.keyboard.press('Shift+Enter')
  await expect(root.locator('.au-track')).toHaveCount(2)
  await root.locator('[data-command="quick.undo"]').click()
  await expect(root.locator('.au-track')).toHaveCount(1)
  await page.keyboard.press(searchKey)
  await field(root).fill('fader')
  const volume = row(root, 'Volume')
  await expect(volume).toBeVisible()
  await expect(volume.locator('.gladoffice-command-search-run')).toHaveCount(0)
  await volume.locator('.gladoffice-command-search-name').click()
  await expect(root.locator('[data-command="track.volume"]').first()).toBeFocused()
})
