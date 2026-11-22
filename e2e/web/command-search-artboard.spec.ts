// SPDX-License-Identifier: Apache-2.0
// Command search in the artboard editors: Design, Slides, Website & App and Video
// (docs/spec/command-search.md). Search commands, last in quick access, and its key (Alt+Q,
// ⌃⌘U on macOS) open the search; Enter on a result shows the command where it lives (a closed
// menu or panel by its opener, which its aliases name by what it holds), and runs nothing.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, featureVideo, type EditorRoot } from './helpers'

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
    // a side panel's tab, found by what its panel holds (its aliases)
    key: ['insert table', 'panel.tab.elements'],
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

/**
 * The pulse lasts 1.5 s, less than a slow browser (WebKit) takes for the checks after it:
 * record the commands that get it from now on, in the document of `inside`.
 */
async function recordPulses(inside: Locator) {
  await inside.evaluate((element) => {
    const view = element.ownerDocument.defaultView as Window & { __pulsed?: string[] }
    const pulsed: string[] = (view.__pulsed = [])
    new MutationObserver((changes) => {
      for (const { target } of changes) {
        const shown = target as Element
        if (!shown.classList.contains('gladoffice-command-search-pulse')) continue
        // a field pulses on its label or button
        const command = shown.matches('[data-command]')
          ? shown
          : shown.querySelector('[data-command]')
        pulsed.push(command?.getAttribute('data-command') ?? '')
      }
    }).observe(element.ownerDocument, {
      attributes: true,
      attributeFilter: ['class'],
      subtree: true,
    })
  })
}

/** the commands that pulsed since recordPulses, in the document of `inside` */
const pulsed = (inside: Locator) =>
  inside.evaluate(
    (element) => (element.ownerDocument.defaultView as Window & { __pulsed?: string[] }).__pulsed,
  )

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
  await expect.poll(() => pulsed(target)).toContain(id)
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
    await expect.poll(() => pulsed(swatch)).toContain('picker.color.Page background color')
    await expect(pages).toHaveText(before)
  })
