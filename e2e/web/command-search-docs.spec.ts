// SPDX-License-Identifier: Apache-2.0
// Command search in Docs (docs/spec/command-search.md): the search opens from quick access and
// with its key, Enter shows a command where it lives without running it, Run runs it and Undo
// takes it back, and a value picker has no Run.
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis, type EditorRoot } from './helpers'
import { expectPulse, recordPulses } from './helpers/command-search'

const SEARCH_KEY = process.platform === 'darwin' ? 'Control+Meta+KeyU' : 'Alt+KeyQ'

async function openDocs(page: Page): Promise<EditorRoot> {
  await page.goto('/')
  await page.locator('.create-card[data-kind="docs"]').click()
  const root = await editor(page, 'docs')
  await expect(root.locator('.gladoffice-quick-access')).toBeVisible({ timeout: 60_000 })
  await root.locator('.editor-scroll .tiptap').first().click()
  await page.keyboard.type('Search target')
  await page.keyboard.press('Shift+Home')
  return root
}

const field = (root: EditorRoot) =>
  root.locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
const row = (root: EditorRoot, text: string) =>
  root.locator('.gladoffice-command-search-list [role="option"]', { hasText: text }).first()

test('docs: search, Enter and the target is highlighted', async ({ page }) => {
  const root = await openDocs(page)
  const before = await root.locator('.editor-scroll .tiptap').first().innerHTML()
  // the button opens it
  await root.locator('[data-command="quick.search"]').click()
  await expect(field(root)).toBeFocused()
  await recordPulses(field(root))
  await field(root).fill('landscape')
  await page.keyboard.press('Enter')
  const target = root.locator('[data-command="layout.orient"][data-value="landscape"]')
  await expect(target).toBeVisible()
  await expect(target).toBeFocused()
  await expectPulse(target)
  await page.keyboard.press('Escape')
  // the key opens it too, from the document
  await root.locator('.editor-scroll .tiptap').first().click()
  await page.keyboard.press(SEARCH_KEY)
  await expect(field(root)).toBeFocused()
  await recordPulses(field(root))
  await field(root).fill('bold')
  await page.keyboard.press('Enter')
  const bold = root.locator('[data-command="home.bold"]')
  await expect(bold).toBeFocused()
  await expectPulse(bold)
  // nothing ran: the document is as it was
  expect(await root.locator('.editor-scroll .tiptap').first().innerHTML()).toBe(before)
})

// Save as <type> entries (docs/spec/command-search.md, Save as and export types): "markdown",
// "word template" and "folder" find their types by the Save As dialog's names and aliases; Enter
// shows File › Save As… and opens nothing, Shift+Enter opens the same Save As dialog on that type
// and Cancel closes it with nothing saved.
for (const [query, name, type] of [
  ['markdown', 'Save as Markdown (.md)', 'md'],
  ['word template', 'Save as Word Template (.dotx)', 'dotx'],
  ['folder', 'Save as GladOffice Document Folder (.gladdoc)', 'gladdoc_folder'],
] as const)
  test(`docs: "${query}" finds ${name}; Enter shows Save As, Shift+Enter opens it on that type`, async ({
    page,
  }) => {
    await fallbackFileApis(page)
    const root = await openDocs(page)
    test.skip(
      type === 'gladdoc_folder' && !(await page.evaluate(() => 'showDirectoryPicker' in window)),
      'this browser writes no folders',
    )
    const tab = page.locator('.tab[aria-selected="true"]')
    const tabText = await tab.innerText()
    let downloads = 0
    page.on('download', () => (downloads += 1))
    const dialog = page.locator('#save-format-dialog')
    const menu = root.getByRole('menu', { name: 'File' })
    const fileMenuSaveAs = root.locator('[data-command="file-menu.saveAs"]')
    const first = root.locator('.gladoffice-command-search-name').first()

    // Enter: the File menu opens and the real Save As… row pulses; no dialog, nothing saved
    await root.locator('[data-command="quick.search"]').click()
    await recordPulses(field(root))
    await field(root).fill(query)
    await expect(first).toHaveText(name)
    await page.keyboard.press('Enter')
    await expect(menu).toBeVisible()
    await expectPulse(fileMenuSaveAs)
    await expect(dialog).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()

    // Shift+Enter: the Save As dialog, on that type; Cancel saves nothing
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

test('docs: Run runs a command and Undo takes it back; a value picker has no Run', async ({
  page,
}) => {
  const root = await openDocs(page)
  const text = root.locator('.editor-scroll .tiptap').first()
  await page.keyboard.press(SEARCH_KEY)
  await field(root).fill('bold')
  await expect(row(root, 'Bold').locator('.gladoffice-command-search-run')).toBeVisible()
  await row(root, 'Bold').locator('.gladoffice-command-search-run').click()
  await expect(text.locator('strong, b').first()).toBeVisible()
  await root.locator('[data-command="quick.undo"]').click()
  await expect(text.locator('strong, b')).toHaveCount(0)
  // the font box is a value picker: no Run, a click on the row shows it
  await page.keyboard.press(SEARCH_KEY)
  await field(root).fill('font size')
  const size = row(root, 'Font Size')
  await expect(size.locator('.gladoffice-command-search-run')).toHaveCount(0)
  await size.click()
  await expect(root.locator('[data-command="home.fontSize"]')).toBeFocused()
})
