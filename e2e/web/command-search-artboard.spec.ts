// SPDX-License-Identifier: Apache-2.0
// Command search in the artboard editors: Design, Slides, Website & App and Video
// (docs/spec/command-search.md). Search commands, last in quick access, and its key (Alt+Q,
// ⌃⌘U on macOS) open the search; Enter on a result shows the command where it lives (a closed
// menu or panel by its opener, which its aliases name by what it holds), and runs nothing.
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis, featureVideo, type EditorRoot } from './helpers'
import { expectPulse, recordPulses } from './helpers/command-search'

/** the search's key on this system (docs/spec/command-search.md, Keys) */
const KEY = process.platform === 'darwin' ? 'Control+Meta+KeyU' : 'Alt+KeyQ'

interface Case {
  name: string
  /** the Home card and the editor's frame kind */
  card: string
  frame: 'design' | 'slides'
  /** a query typed into the search, and the command id Enter must show */
  button: [query: string, id: string]
  key: [query: string, id: string]
}

const cases: Case[] = [
  {
    name: 'Design',
    card: 'design',
    frame: 'design',
    button: ['Export', 'toolbar.top.Export'],
    // a control in a closed side panel: its panel opens (command-search.md, Artboard side panels)
    key: ['insert table', 'panel.elements.Insert table'],
  },
  {
    name: 'Slides',
    card: 'slides',
    frame: 'slides',
    // the top bar's Slide show menu button, found by a row of its menu (its aliases)
    button: ['custom slide show', 'toolbar.top.Slide show options'],
    key: ['Slide Sorter', 'panel.status.Slide Sorter'],
  },
  {
    name: 'Website & App',
    card: 'web',
    frame: 'design',
    // a preview width in the top bar
    button: ['Tablet', 'responsive.width.Tablet'],
    key: ['Export', 'toolbar.top.Export'],
  },
  {
    name: 'Video',
    card: 'movie',
    frame: 'design',
    // on the timeline
    button: ['Snapping', 'timeline.snap'],
    key: ['Back to start', 'timeline.back-to-start'],
  },
]

async function open(page: Page, item: Case): Promise<EditorRoot> {
  await page.goto('/')
  await page.locator(`.create-card[data-kind="${item.card}"]`).click()
  const root = await editor(page, item.frame)
  await expect(root.locator('.gladoffice-quick-access')).toBeVisible({ timeout: 60_000 })
  // the template gallery a new document may open with
  await page.keyboard.press('Escape')
  return root
}

/** types `query` into the open search, presses Enter and checks the command is shown */
async function find(page: Page, root: EditorRoot, [query, id]: [string, string]) {
  const field = root.locator(
    '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
  )
  await expect(field).toBeFocused()
  await recordPulses(field)
  await field.fill(query)
  await expect(root.locator('.gladoffice-command-search [role="option"]').first()).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(root.locator('.gladoffice-command-search')).toHaveCount(0)
  const target = root.locator(`[data-command="${id}"]:visible`).first()
  await expect(target).toBeVisible()
  await expect(target).toBeFocused()
  await expectPulse(target)
}

for (const item of cases)
  test(`${item.name}: search, Enter and the target is highlighted`, async ({ page }) => {
    test.skip(item.card === 'movie' && !featureVideo, 'Video is off in this build')
    test.slow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await fallbackFileApis(page)
    const root = await open(page, item)
    const undo = root.locator('.gladoffice-quick-access [data-command="quick.undo"]')
    const pages = await root.locator('[data-command="panel.status.Pages"]').innerText()

    // with the button
    await root.locator('[data-command="quick.search"]').click()
    await find(page, root, item.button)
    await page.keyboard.press('Escape')

    // with the key, from wherever the focus is in the editor
    await root.locator('[data-command="quick.search"]').focus()
    await page.keyboard.press(KEY)
    await find(page, root, item.key)

    if (item.frame === 'slides') {
      await root.locator('[data-command="quick.search"]').click()
      await find(page, root, ['light field', 'panel.tab.elements'])
    }

    // nothing ran: nothing to undo, and the pages are as they were
    await expect(undo).toBeDisabled()
    expect(await root.locator('[data-command="panel.status.Pages"]').innerText()).toBe(pages)
  })

/** the result row of `query`'s first result */
async function search(root: EditorRoot, query: string) {
  await root.locator('[data-command="quick.search"]').click()
  await root
    .locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
    .fill(query)
  const row = root.locator('.gladoffice-command-search [role="option"]').first()
  await expect(row).toBeVisible()
  return row
}

for (const item of cases)
  test(`${item.name}: Run runs a command and Undo takes it back; a value picker has no Run`, async ({
    page,
  }) => {
    test.skip(item.card === 'movie' && !featureVideo, 'Video is off in this build')
    test.slow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await fallbackFileApis(page)
    const root = await open(page, item)
    const pages = root.locator('[data-command="panel.status.Pages"]')
    const before = await pages.innerText()

    // Run on Duplicate page (Duplicate scene in a video) adds a page; Undo removes it
    const row = await search(root, item.card === 'movie' ? 'Duplicate scene' : 'Duplicate page')
    await row.locator('.gladoffice-command-search-run').click()
    await expect(root.locator('.gladoffice-command-search')).toHaveCount(0)
    await expect(pages).not.toHaveText(before)
    await root.locator('.gladoffice-quick-access [data-command="quick.undo"]').click()
    await expect(pages).toHaveText(before)

    // the page background colour is chosen in place: no Run
    const picker = await search(root, 'Page background color')
    await expect(picker.locator('.gladoffice-command-search-run')).toHaveCount(0)
    await recordPulses(picker)
    // a click on the row outside Run shows the command and runs nothing
    await picker.locator('.gladoffice-command-search-name').click()
    const swatch = root.locator('[data-command="picker.color.Page background color"]')
    await expect(swatch).toBeFocused()
    await expectPulse(swatch)
    await expect(pages).toHaveText(before)
  })

// Save as and export types (docs/spec/command-search.md, Save as and export types): a type the
// Save As dialog lists is found by its name or alias, Enter shows File › Save As… and
// Shift+Enter opens the dialog on that type; an export format of the Export dialog is found as
// "Export as <format>" and showing it opens the dialog on that tile.
for (const item of cases.filter((c) => c.name === 'Design' || c.name === 'Slides'))
  test(`${item.name}: "folder" finds Save as ...Folder, Shift+Enter opens Save As on it; "Export as PDF" opens the Export dialog on PDF`, async ({
    page,
  }) => {
    test.slow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await fallbackFileApis(page)
    const root = await open(page, item)
    test.skip(
      !(await page.evaluate(() => 'showDirectoryPicker' in window)),
      'this browser writes no folders',
    )
    const tab = page.locator('.tab[aria-selected="true"]')
    const tabText = await tab.innerText()
    let downloads = 0
    page.on('download', () => (downloads += 1))
    const dialog = page.locator('#save-format-dialog')
    const menu = root.getByRole('menu', { name: 'File' })
    const first = root.locator('.gladoffice-command-search-name').first()
    const field = root.locator(
      '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
    )

    // the File menu reads the shell's offer as it opens and gains New from template… and Version
    // history…; open it once first, so the search finds its rows as they stay (the row the search
    // takes while the menu opens is kept by the keyed rows: packages/ui/tests/file-menu.test.ts)
    await root.locator('.gladoffice-file-menu-trigger').click()
    await expect(root.locator('[data-command="file-menu.versions"]')).toBeAttached()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()

    // Enter shows File › Save As… and opens no dialog
    await root.locator('[data-command="quick.search"]').click()
    await recordPulses(field)
    await field.fill('folder')
    await expect(first).toHaveText('Save as GladOffice Design Folder (.glad)')
    await page.keyboard.press('Enter')
    await expect(menu).toBeVisible()
    await expectPulse(root.locator('[data-command="file-menu.saveAs"]'))
    await expect(dialog).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()

    // Shift+Enter: the Save As dialog, on that type; Cancel saves nothing
    await root.locator('[data-command="quick.search"]').click()
    await field.fill('folder')
    await expect(first).toHaveText('Save as GladOffice Design Folder (.glad)')
    await page.keyboard.press('Shift+Enter')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.save-format-field')).toHaveAttribute('data-value', 'glad_folder')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await expect(tab).toHaveText(tabText)
    expect(downloads).toBe(0)

    // "Export as PDF": Enter opens the Export dialog on the PDF tile, which is spotlit
    await root.locator('[data-command="quick.search"]').click()
    await recordPulses(field)
    await field.fill('export as pdf')
    await expect(first).toHaveText('Export as PDF')
    await page.keyboard.press('Enter')
    const exporting = root.getByRole('dialog', { name: 'Export' })
    await expect(exporting).toBeVisible()
    const pdf = exporting.locator('[data-export-format="pdf"]')
    await expect(pdf).toHaveClass(/selected/)
    await expectPulse(pdf)
    expect(downloads).toBe(0)
  })
