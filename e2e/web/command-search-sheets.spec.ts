// SPDX-License-Identifier: Apache-2.0
// Command search in Sheets (docs/spec/command-search.md): the search opens from quick access and
// with its key, Enter shows a command where it lives (its tab, its menu) without running it,
// Run runs it and Undo takes it back, and a value picker has no Run.
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis, type EditorRoot } from './helpers'
import { expectPulse, recordPulses } from './helpers/command-search'

const SEARCH_KEY = process.platform === 'darwin' ? 'Control+Meta+KeyU' : 'Alt+KeyQ'

async function openSheets(page: Page): Promise<EditorRoot> {
  await page.goto('/')
  await page.locator('.create-card[data-kind="sheets"]').click()
  const root = await editor(page, 'sheets')
  await expect(root.locator('.gladoffice-quick-access')).toBeVisible({ timeout: 60_000 })
  const cell = root.locator('#univer-container [contenteditable="true"]').first()
  await expect(cell).toBeAttached({ timeout: 60_000 })
  return root
}

const field = (root: EditorRoot) =>
  root.locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
const row = (root: EditorRoot, text: string) =>
  root.locator('.gladoffice-command-search-list [role="option"]', { hasText: text }).first()

test('sheets: search, Enter and the target is highlighted', async ({ page }) => {
  const root = await openSheets(page)
  await root.locator('[data-command="quick.search"]').click()
  await expect(field(root)).toBeFocused()
  await recordPulses(field(root))
  await field(root).fill('freeze top')
  await page.keyboard.press('Enter')
  const target = root.locator('[data-command="ribbon.menu:appFreezePanes/freeze-top-row"]')
  await expect(target).toBeVisible()
  await expect(target).toBeFocused()
  await expectPulse(target)
  await expect(root.locator('[data-command="tab.View"]')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  // the key opens it too
  await page.keyboard.press(SEARCH_KEY)
  await expect(field(root)).toBeFocused()
  await recordPulses(field(root))
  await field(root).fill('wrap')
  await page.keyboard.press('Enter')
  const wrap = root.locator('[data-command="ribbon.wrap"]')
  await expect(wrap).toBeFocused()
  await expectPulse(wrap)
  // nothing ran
  await expect(wrap).toHaveAttribute('aria-pressed', 'false')
  await expect(root.locator('[data-command="quick.undo"]')).toBeDisabled()
})

// Save as <type> entries (docs/spec/command-search.md, Save as and export types): "tab separated"
// and "folder" find their types by the Save As dialog's names and aliases; Enter
// shows File › Save As… and opens nothing, Shift+Enter opens the same Save As dialog on that type
// and Cancel closes it with nothing saved.
for (const [query, name, type] of [
  ['tab separated', 'Save as Tab-Separated Values (.tsv)', 'tsv'],
  ['folder', 'Save as GladOffice Spreadsheet Folder (.gladsheet)', 'gladsheet_folder'],
] as const)
  test(`sheets: "${query}" finds ${name}; Enter shows Save As, Shift+Enter opens it on that type`, async ({
    page,
  }) => {
    await fallbackFileApis(page)
    const root = await openSheets(page)
    test.skip(
      type === 'gladsheet_folder' && !(await page.evaluate(() => 'showDirectoryPicker' in window)),
      'this browser writes no folders',
    )
    const tab = page.locator('.tab[aria-selected="true"]')
    const tabText = await tab.innerText()
    let downloads = 0
    page.on('download', () => (downloads += 1))
    const dialog = page.locator('#save-format-dialog')
    const menu = root.getByRole('menu', { name: 'File' })
    const first = root.locator('.gladoffice-command-search-name').first()

    // Enter: the File menu opens and the real Save As… row pulses; no dialog, nothing saved
    await root.locator('[data-command="quick.search"]').click()
    await recordPulses(field(root))
    await field(root).fill(query)
    await expect(row(root, name)).toBeVisible()
    await row(root, name).locator('.gladoffice-command-search-name').click()
    await expect(menu).toBeVisible()
    await expectPulse(root.locator('[data-command="file-menu.saveAs"]'))
    await expect(dialog).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()

    // Shift+Enter on that row: the Save As dialog, on that type; Cancel saves nothing
    await root.locator('[data-command="quick.search"]').click()
    await field(root).fill(query)
    await expect(first).toHaveText(name)
    await page.keyboard.press('Shift+Enter')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.save-format-field')).toHaveAttribute('data-value', type)
    await expect(menu).toBeHidden()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await expect(tab).toHaveText(tabText)
    expect(downloads).toBe(0)
  })

test('sheets: Run runs a command and Undo takes it back; a value picker has no Run', async ({
  page,
}) => {
  const root = await openSheets(page)
  await page.keyboard.press(SEARCH_KEY)
  await field(root).fill('bold')
  await row(root, 'Bold').locator('.gladoffice-command-search-run').click()
  const bold = root.locator('[data-command="ribbon.bold"]')
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  await root.locator('[data-command="quick.undo"]').click()
  await expect(bold).toHaveAttribute('aria-pressed', 'false')
  // the font size box is a value picker: no Run, a click on the row shows it
  await page.keyboard.press(SEARCH_KEY)
  await field(root).fill('font size')
  const size = row(root, 'Font size')
  await expect(size.locator('.gladoffice-command-search-run')).toHaveCount(0)
  await size.click()
  await expect(root.locator('[data-command="ribbon.widget:font-size"]')).toBeFocused()
})
