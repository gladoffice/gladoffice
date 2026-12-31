// SPDX-License-Identifier: Apache-2.0
// Sheets chrome in a browser window: the ribbon fits any width.
import { expect, test, type FrameLocator } from '@playwright/test'
import { editor, fallbackFileApis, homeCardName } from './helpers'
import { api, gridPoint } from './sheets-nightly-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('manual sheet insertion stays undoable before the first AI request', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.press('Shift+F11')
  await expect(frame.getByRole('tab', { name: 'Sheet2', exact: true })).toBeVisible()
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(frame.getByRole('tab', { name: 'Sheet2', exact: true })).toHaveCount(0)
  await expect(frame.getByRole('tab', { name: 'Sheet1', exact: true })).toBeVisible()
})

test('new sheet names keep their creation language while tab labels switch live', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.language', 'fr'))
  await page.goto('/new/sheet')
  const frame = await editor(page, 'sheets')
  await expect(frame.getByRole('tab', { name: 'Feuil1', exact: true })).toBeVisible()
  await expect(frame.getByRole('tablist', { name: 'Onglets de feuille' })).toBeVisible()
  await page.locator('#language-button').click()
  // the bar's list; the narrow Menu holds the same list (docs/spec/shell.md, Narrow bar)
  await page.locator('.language-menu [role="menuitemradio"][lang="de-DE"]').click()
  await expect(frame.getByRole('tablist', { name: 'Blattregister' })).toBeVisible()
  await expect(frame.getByRole('tab', { name: 'Feuil1', exact: true })).toBeVisible()
  await expect(frame.getByRole('tab', { name: 'Tabelle1', exact: true })).toHaveCount(0)
})

test('a narrow window folds ribbon groups instead of scrolling them away', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 })
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const ribbon = frame.locator('.ribbon')
  await expect(ribbon.locator('.ribbon-group.folded').first()).toBeVisible()
  const [scroll, client] = await ribbon.evaluate((el) => [el.scrollWidth, el.clientWidth])
  expect(scroll).toBeLessThanOrEqual(client)
  // The last group opens in full, and its commands work from there.
  const fold = ribbon.locator('.ribbon-group.folded .ribbon-group-fold').last()
  await fold.click()
  const pop = frame.locator('.ribbon-group-pop')
  await expect(pop).toBeVisible()
  const box = await pop.boundingBox()
  expect(box!.x + box!.width).toBeLessThanOrEqual(1024)
  await page.keyboard.press('Escape')
  await expect(pop).toHaveCount(0)
  // A wide window shows every group.
  await page.setViewportSize({ width: 1920, height: 700 })
  await expect(ribbon.locator('.ribbon-group.folded')).toHaveCount(0)
})

for (const [kind, action] of [
  ['sheets', 'New Sheet'],
  ['slides', 'New Slides'],
] as const) {
  test(`a new ${kind} document is not marked unsaved before any edit`, async ({ page }) => {
    await page.goto('/')
    await page.getByRole('link', { name: homeCardName(action) }).click()
    await editor(page, kind)
    // Give late layout passes time to report; none of them is a user edit.
    await page.waitForTimeout(1500)
    await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/is-dirty/)
  })
}

test('an editor never pulls focus out of an open shell menu', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  // A ribbon tab press makes the grid re-select its cell a moment later.
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Data', exact: true }).click()
  await page.locator('#language-button').click()
  await page.waitForTimeout(800)
  await expect(page.getByRole('menuitemradio', { name: 'Français', exact: true })).toBeVisible()
  await expect(page.locator('#language-button')).toBeFocused()
})

/** Runs `script` against the live workbook through the grid's debug API (on in tests). */
const withWorkbook = (frame: FrameLocator, script: string) =>
  frame.locator('body').evaluate((_, source) => {
    const api = (window as Window & { __gladofficeDebug?: { univerAPI?: unknown } })
      .__gladofficeDebug?.univerAPI
    return new Function('api', source)(api) as unknown
  }, script)

// Find loads on its first use, out of Sheets' first open (editors/spreadsheet.md, First open):
// the first Ctrl+F reaches the app's shortcut, which waits for the load and opens Find
test('Find opens at once after the sheet opens', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await withWorkbook(
    frame,
    `api.getActiveWorkbook().getActiveSheet().getRange('A1:A3').setValues([['apple'], ['pear'], ['plum']])`,
  )
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.press('ControlOrMeta+f')
  const find = frame.locator('.find-replace-panel')
  await expect(find).toBeVisible()
  const query = find.locator('[data-command="find.query"]')
  await expect(query).toBeFocused()
  await page.keyboard.type('p')
  await find.getByRole('button', { name: 'Find All' }).click()
  await expect(find.locator('.fr-results tbody tr')).toHaveCount(3)
  // the loaded Find takes Ctrl+H itself and shows the Replace tab
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.press('Control+h')
  await expect(find.getByRole('tab', { name: 'Replace', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
})

test('the floating panels open over the grid and act on the workbook', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await withWorkbook(
    frame,
    `const sheet = api.getActiveWorkbook().getActiveSheet()
     sheet.getRange('A1:B3').setValues([['Fruit', 'Count'], ['apple', 3], ['pear', 5]])
     sheet.getRange('A1:B3').activate()`,
  )

  // Watch Window (Formulas): adds the selection and shows the values
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Formulas', exact: true }).click()
  await frame.getByRole('button', { name: 'Watch Window', exact: true }).click()
  const watch = frame.getByRole('dialog', { name: 'Watch Window' })
  await expect(watch).toBeVisible()
  await watch.getByRole('button', { name: 'Add Watch' }).click()
  await expect(watch.locator('tbody tr')).toHaveCount(6)
  await expect(watch.locator('tbody tr').nth(5).locator('td').nth(2)).toHaveText('5')
  await watch.getByRole('button', { name: 'Close' }).click()
  await expect(watch).toBeHidden()

  // Find and Replace (Ctrl+F): Find All lists the matches
  // the grid takes the keyboard (Univer layers its canvases)
  await frame
    .locator('#univer-container canvas')
    .first()
    .click({
      position: { x: 300, y: 300 },
      force: true,
    })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f')
  const find = frame.getByRole('dialog', { name: 'Find and Replace' })
  await expect(find).toBeVisible()
  await page.keyboard.type('p')
  await find.getByRole('button', { name: 'Find All' }).click()
  await expect(find.locator('.fr-results tbody tr')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(find).toBeHidden()

  // a chart's Format pane and Select Data (Chart Design)
  await withWorkbook(frame, `api.getActiveWorkbook().getActiveSheet().getRange('A1:B3').activate()`)
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Insert', exact: true }).click()
  await frame.getByRole('button', { name: 'Column chart — from selection' }).click()
  await frame.locator('.xlsx-chart').first().click()
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Chart Design' }).click()
  await frame.getByRole('button', { name: 'Format Pane', exact: true }).click()
  const pane = frame.locator('.chart-format-pane')
  await expect(pane).toBeVisible()
  await pane.locator('input[type="text"]').first().fill('Fruit count')
  await pane.locator('input[type="text"]').first().press('Enter')
  await pane.getByRole('button', { name: 'Close' }).click()
  await expect(pane).toBeHidden()
  await frame.getByRole('button', { name: 'Select Data', exact: true }).click()
  const data = frame.getByRole('dialog', { name: 'Select Data Source' })
  await expect(data).toBeVisible()
  await expect(data.locator('.select-data-rows .select-data-row')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(data).toBeHidden()
})

// docs/spec/editors/spreadsheet.md, Floating panels
test('the open Format pane follows the selected chart', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await withWorkbook(
    frame,
    `const sheet = api.getActiveWorkbook().getActiveSheet()
     sheet.getRange('A1:B3').setValues([['Fruit', 'Count'], ['apple', 3], ['pear', 5]])`,
  )
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Insert', exact: true }).click()
  const charts = frame.locator('.xlsx-chart')
  for (const [at, kind] of ['Column', 'Line'].entries()) {
    await withWorkbook(
      frame,
      `api.getActiveWorkbook().getActiveSheet().getRange('A1:B3').activate()`,
    )
    await frame.getByRole('button', { name: `${kind} chart — from selection` }).click()
    await expect(charts).toHaveCount(at + 1)
  }
  // both are put at one place, so they are selected as the keyboard does it
  const [first, second] = [charts.nth(0), charts.nth(1)].map((chart) =>
    chart.locator('xpath=ancestor-or-self::*[@tabindex="0"][1]'),
  )
  await first!.focus()
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Chart Design' }).click()
  await frame.getByRole('button', { name: 'Format Pane', exact: true }).click()
  const title = frame.locator('.chart-format-pane input[type="text"]').first()
  await title.fill('Fruit count')
  await second!.focus()
  await expect(title).not.toHaveValue('Fruit count')
  await expect(charts.nth(0)).toContainText('Fruit count')
  await expect(charts.nth(1)).not.toContainText('Fruit count')
  await first!.focus()
  await expect(title).toHaveValue('Fruit count')
})

// docs/spec/editors/spreadsheet.md, Ready at the first click: Univer starts its painter
// only at its Steady stage, which it sets 3 s after the grid draws; Sheets sets it at once
test('Format Painter clicked right after opening paints the next selection', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const sheet = 'const sheet = api.getActiveWorkbook().getActiveSheet();'
  await expect.poll(() => api<boolean>(frame, 'return !!api.getActiveWorkbook()')).toBe(true)
  await api(frame, `${sheet} sheet.getRange('A1').setFontWeight('bold')`)
  // a person's first click, a moment after the grid shows: within a few hundred ms of the
  // first draw Univer's painter can still miss a pointer press (C3:C2, nothing painted),
  // with or without the fix; Univer's own Steady stage comes only 3 s after the draw
  await page.waitForTimeout(1000)
  await frame.locator('[data-command="ribbon.format-painter"]').first().click()
  // the next selection, as a user makes it: a click on the cell
  const target = await gridPoint(frame, { row: 2, column: 2 })
  await page.mouse.click(target.x, target.y)
  await expect
    .poll(() => api<string>(frame, `${sheet} return sheet.getActiveRange().getA1Notation()`))
    .toBe('C3')
  await expect
    .poll(() =>
      api<number>(frame, `${sheet} return sheet.getRange('C3').getCellStyleData()?.bl ?? 0`),
    )
    .toBe(1)
})
