// SPDX-License-Identifier: Apache-2.0
// Command search's spotlight and its narrow screens (docs/spec/command-search.md, The
// spotlight; Narrow screens; Artboard side panels): the popover looks the same in every
// editor, a shown command is spotlit (a File menu row inside its open menu too), a closed side
// panel's control is found and its panel opens, and on a phone or a tablet whatever folds or
// scrolls a command is opened and scrolled before it is spotlit.
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis, type EditorRoot } from './helpers'
import { expectSpotlight, recordSpotlight } from './helpers/command-search'

async function open(page: Page, card: string, frame: 'docs' | 'design' | 'slides') {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator(`.create-card[data-kind="${card}"]`).click()
  const root = await editor(page, frame)
  await expect(root.locator('.gladoffice-quick-access')).toBeVisible({ timeout: 60_000 })
  // the template gallery a new design may open with
  await page.keyboard.press('Escape')
  return root
}

/** opens the search, types `query`, checks the first result is `name` and presses Enter */
async function show(page: Page, root: EditorRoot, query: string, name: string) {
  await root.locator('[data-command="quick.search"]').click()
  const field = root.locator(
    '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
  )
  await field.fill(query)
  await expect(root.locator('.gladoffice-command-search-name').first()).toHaveText(name)
  // it shows for about 2 s, which the checks after it can outlast on a loaded machine
  await recordSpotlight(page)
  await page.keyboard.press('Enter')
  await expect(root.locator('.gladoffice-command-search')).toHaveCount(0)
}

/** the target is in the window, has the keyboard and is spotlit */
async function expectShown(page: Page, root: EditorRoot, id: string) {
  const target = root.locator(`[data-command="${id}"]:visible`).first()
  // (a part of a pixel may round off at the panel's edge)
  await expect(target).toBeInViewport({ ratio: 0.95 })
  await expect(target).toBeFocused()
  await expectSpotlight(target)
  // it goes after about 2 s and a fade
  await expect(page.locator('.gladoffice-spotlight')).toHaveCount(0, { timeout: 4_000 })
}

/** the look of the popover's parts: what differs when an editor's CSS wins over it */
async function popoverLook(page: Page, root: EditorRoot) {
  await root.locator('[data-command="quick.search"]').click()
  await root
    .locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
    .fill('save')
  await expect(root.locator('.gladoffice-command-search [role="option"]').first()).toBeVisible()
  const look = await root.locator('.gladoffice-command-search').evaluate((panel) => {
    const props = ['padding', 'gap', 'border-top-width', 'border-radius', 'background-color']
    const field = ['padding', 'height', 'border-top-width', 'border-radius', 'font-size']
    const row = ['padding', 'border-radius', 'display', 'column-gap', 'font-size']
    const read = (el: Element | null, names: string[]) =>
      el && names.map((name) => `${name}: ${getComputedStyle(el).getPropertyValue(name)}`)
    return {
      panel: read(panel, props),
      field: read(panel.querySelector('input'), field),
      row: read(panel.querySelector('[role="option"]'), row),
      path: read(panel.querySelector('.gladoffice-command-search-path'), ['font-size']),
    }
  })
  await page.keyboard.press('Escape')
  return look
}

test('the popover looks the same in Docs and Design', async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 1280, height: 800 })
  const docs = await popoverLook(page, await open(page, 'docs', 'docs'))
  const design = await popoverLook(page, await open(page, 'design', 'design'))
  expect(docs.panel).toContain('padding: 4px')
  expect(design).toEqual(docs)
})

test('Docs search spotlights Save As and opens the selected format', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const root = await open(page, 'docs', 'docs')
  const menu = root.getByRole('menu', { name: 'File' })
  await show(page, root, 'save as', 'Save As…')
  await expect(menu).toBeVisible()
  await expectShown(page, root, 'file-menu.saveAs')
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()

  const tab = page.locator('.tab[aria-selected="true"]')
  const tabText = await tab.innerText()
  const tabId = await tab.getAttribute('id')
  const search = root.locator('[data-command="quick.search"]')
  const dialog = page.locator('#save-format-dialog')
  let downloads = 0
  page.on('download', () => (downloads += 1))
  for (const [query, name, type] of [
    ['markdown', 'Save as Markdown (.md)', 'md'],
    ['word template', 'Save as Word Template (.dotx)', 'dotx'],
    ['folder', 'Save as GladOffice Document Folder (.gladdoc)', 'gladdoc_folder'],
  ] as const) {
    if (type === 'gladdoc_folder' && !(await page.evaluate(() => 'showDirectoryPicker' in window)))
      continue
    await show(page, root, query, name)
    await expect(menu).toBeVisible()
    await expectSpotlight(root.locator('[data-command="file-menu.saveAs"]'))
    await expect(dialog).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()

    await search.click()
    await root
      .locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
      .fill(query)
    await expect(root.locator('.gladoffice-command-search-name').first()).toHaveText(name)
    await page.keyboard.press('Shift+Enter')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.save-format-field')).toHaveAttribute('data-value', type)
    await expect(menu).toBeHidden()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await expect(tab).toHaveAttribute('id', tabId!)
    await expect(tab).toHaveText(tabText)
    expect(downloads).toBe(0)
  }
})

test("Design: a closed side panel's control is found, its panel opens and it is spotlit", async ({
  page,
}) => {
  test.slow()
  await page.setViewportSize({ width: 1280, height: 800 })
  const root = await open(page, 'design', 'design')
  // Design opens with no side panel (design.md, No side panel on open)
  await expect(root.locator('[data-command="panel.content.Close panel"]')).toHaveCount(0)
  await show(page, root, 'eraser', 'Eraser')
  await expect(root.locator('[data-command="panel.tab.draw"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expectShown(page, root, 'panel.draw.Eraser')
  // a click goes straight through the scrim to the control, and ends the spotlight
  await show(page, root, 'pen', 'Pen')
  const pen = root.locator('[data-command="panel.draw.pen.0"]')
  await expectSpotlight(pen)
  await pen.click()
  await expect(pen).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.gladoffice-spotlight')).toHaveCount(0)
  await page.keyboard.press('Escape')
  // a control of another closed panel
  await show(page, root, 'icon set', 'Icon set')
  await expectShown(page, root, 'panel.icons.Icon set')
})

for (const [size, width, height] of [
  ['phone', 390, 844],
  ['tablet', 820, 1180],
] as const) {
  test(`${size}: Docs: a folded command is opened, scrolled into view and spotlit`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    const root = await open(page, 'docs', 'docs')
    // the far end of Home and another tab's control
    await show(page, root, 'styles pane', 'Styles Pane')
    await expectShown(page, root, 'home.styles-pane')
    await show(page, root, 'page color', 'Page Color')
    await expectShown(page, root, 'design.pagecolor')
  })

  test(`${size}: Slides: a folded command is opened, scrolled into view and spotlit`, async ({
    page,
  }) => {
    test.slow()
    await page.setViewportSize({ width, height })
    const root = await open(page, 'slides', 'slides')
    // the last control of the Animate panel: its sheet (phone) or panel opens and scrolls
    await show(page, root, 'rehearse timings', 'Rehearse timings')
    await expectShown(page, root, 'panel.animate.Rehearse timings')
    // the top bar's Export
    await show(page, root, 'export', 'Export')
    await expectShown(page, root, 'toolbar.top.Export')
  })
}

test("phone: Slides and Website & App: the status bar's views fold into More and the search shows Slide Sorter and Fly-through there", async ({
  page,
}) => {
  test.slow()
  await page.setViewportSize({ width: 390, height: 844 })
  for (const [card, query, name, id] of [
    ['slides', 'slide sorter', 'Slide Sorter', 'panel.status.Slide Sorter'],
    ['web', 'fly-through', 'Fly-through', 'panel.status.fly-through'],
  ] as const) {
    const root = await open(page, card, card === 'slides' ? 'slides' : 'design')
    // the views are folded: only More shows at the bar's end
    const more = root.locator('.status-bar .gladoffice-toolbar-more')
    await expect(more).toBeVisible()
    await expect(root.locator(`.status-bar [data-command="${id}"]:visible`)).toHaveCount(0)
    // the search opens More and spotlights the row
    await show(page, root, query, name)
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await expectShown(page, root, id)
    await expect(root.locator(`.gladoffice-menu [data-command="${id}"]`)).toBeVisible()
  }
})
