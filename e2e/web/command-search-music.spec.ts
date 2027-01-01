// SPDX-License-Identifier: Apache-2.0
// Music's command search (docs/spec/command-search.md): the quick-access button and the key
// open it, Enter shows the command where it lives and highlights it, and nothing runs.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { expectPulse, recordPulses } from './helpers/command-search'

async function open(page: Page): Promise<Locator> {
  await page.goto('/')
  await page.locator('.create-card[data-kind="music"]').click()
  const root = await editor(page, 'music')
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

test('music: search, Enter and the target is highlighted', async ({ page }) => {
  const root = await open(page)
  const undo = root.locator('[data-command="quick.undo"]')
  await expect(undo).toBeDisabled()

  // the button: Metronome is shown in the toolbar, takes the focus and pulses, not toggled
  const metronome = root.locator('[data-command="music.metronome"]')
  const pressed = await metronome.getAttribute('aria-pressed')
  await root.locator('[data-command="quick.search"]').click()
  await search(page, root, 'click track')
  await expect(metronome).toBeVisible()
  await expect(metronome).toBeFocused()
  await expectPulse(metronome)

  // the key: "lyrics" finds the Marks tab that holds them (an alias of the tab); it is shown, not opened
  await page.keyboard.press(process.platform === 'darwin' ? 'Control+Meta+KeyU' : 'Alt+KeyQ')
  // a shortcut-only row is named lyrics too: the Marks tab's row is the one shown here
  const field = root.locator(
    '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
  )
  await field.fill('lyrics')
  await recordPulses(field)
  await root
    .locator('.gladoffice-command-search-list [role="option"]', { hasText: 'Marks' })
    .locator('.gladoffice-command-search-name')
    .click()
  const marks = root.locator('[role="tab"][data-command="music.tab.marks"]')
  await expect(marks).toBeVisible()
  await expect(marks).toBeFocused()
  await expectPulse(marks)
  await expect(marks).not.toHaveAttribute('aria-selected', 'true')

  // nothing ran: no step to undo, the metronome kept its state
  await expect(undo).toBeDisabled()
  await expect(metronome).toHaveAttribute('aria-pressed', pressed!)
})

// Save as and export types (docs/spec/command-search.md, Save as and export types): Music saves
// one type, so there is no "Save as <type>" entry ("folder" and "markdown" find nothing), and its
// export formats are found as the File › Export rows they are: "midi" shows MIDI… in its open
// submenu and runs nothing.
test('music: "midi" shows File › Export › MIDI…; one type has no Save as entry', async ({
  page,
}) => {
  await fallbackFileApis(page)
  const root = await open(page)
  let downloads = 0
  page.on('download', () => (downloads += 1))
  const field = root.locator(
    '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
  )
  const rows = root.locator('.gladoffice-command-search-list [role="option"]')

  await root.locator('[data-command="quick.search"]').click()
  await recordPulses(field)
  await field.fill('midi')
  await expect(rows.first()).toContainText('MIDI…')
  await expect(rows.first()).toContainText('Export')
  await page.keyboard.press('Enter')
  const midi = root.getByRole('menuitem', { name: /^MIDI…/ })
  await expect(midi).toBeVisible()
  await expectPulse(midi)
  await page.keyboard.press('Escape')
  expect(downloads).toBe(0)

  // no type to choose, so no "Save as ..." entry for any name a type has
  for (const query of ['folder', 'markdown', 'save as']) {
    await root.locator('[data-command="quick.search"]').click()
    await field.fill(query)
    await expect(
      root.locator('.gladoffice-command-search-list [role="option"]', { hasText: /^Save as .+/ }),
    ).toHaveCount(0)
    await page.keyboard.press('Escape')
  }
})

test('music: Run executes a command, Undo reverts it, value pickers have no Run', async ({
  page,
}) => {
  const root = await open(page)
  const bars = root.locator('.music-bar-number')
  // a new song's eight bars: the staff draws a system at a time, so a first look counts fewer
  const count = 8
  await expect(bars).toHaveCount(count, { timeout: 60_000 })
  // a bar is selected, so Add bar can run
  await bars.first().click()
  const field = root.locator(
    '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
  )

  // Run on Add bar: the bar is added, and Undo takes it away again
  await root.locator('[data-command="quick.search"]').click()
  await field.fill('add bar')
  const row = root.locator('.gladoffice-command-search-list [role="option"]').first()
  await expect(row).toContainText('Add bar')
  await row.locator('.gladoffice-command-search-run').click()
  await expect(bars).toHaveCount(count + 1)
  await root.locator('[data-command="quick.undo"]').click()
  await expect(bars).toHaveCount(count)

  // Tempo is a value chosen in place: its row offers no Run
  await root.locator('[data-command="quick.search"]').click()
  await field.fill('tempo')
  const tempo = root.locator('.gladoffice-command-search-list [role="option"]').first()
  await expect(tempo).toContainText('Tempo')
  await expect(tempo.locator('.gladoffice-command-search-run')).toHaveCount(0)

  // a click on a row outside Run shows the control and runs nothing
  await page.keyboard.press('Escape')
  const loop = root.locator('[data-command="music.loop"]')
  const pressed = await loop.getAttribute('aria-pressed')
  await root.locator('[data-command="quick.search"]').click()
  await field.fill('loop')
  const loopRow = root.locator('.gladoffice-command-search-list [role="option"]').first()
  await recordPulses(loopRow)
  await loopRow.locator('.gladoffice-command-search-name').click()
  await expect(loop).toBeFocused()
  await expectPulse(loop)
  await expect(loop).toHaveAttribute('aria-pressed', pressed!)
})
