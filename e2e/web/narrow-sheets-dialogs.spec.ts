// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import { dropFile, editor, openFile, repoRoot, saveDownload } from './helpers'
import { resolve } from 'node:path'
import {
  clickReachable,
  expectChromeRegion,
  expectMobileShell,
  startMobile,
} from './mobile-reachability-helpers'
import { dismissPhoneDialog, inspectPhoneDialog } from './narrow-dialog-helpers'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, actionTimeout: 30_000 })

/** the matched elements are there, and nothing of them lies past the window's sides */
async function expectInWindow(elements: Locator) {
  await expect(elements.first()).toBeVisible()
  await expect
    .poll(() =>
      elements.evaluateAll((nodes) =>
        // a notice that has closed by itself is not in the window
        nodes.length
          ? nodes
              .filter((node) => {
                const box = node.getBoundingClientRect()
                return box.left < -0.5 || box.right > innerWidth + 0.5
              })
              .map((node) => node.outerHTML.slice(0, 120))
          : ['gone'],
      ),
    )
    .toEqual([])
}

async function openSheet(page: Page, lang: 'en' | 'pl' | 'ar' = 'en') {
  await startMobile(page, lang)
  await dropFile(
    page,
    'Phone.csv',
    Buffer.from('Fruit,Count,Date\napple,3,2026-01-01\npear,5,2026-02-01\napple,7,2026-03-01\n'),
    'text/csv',
  )
  await expect(page.locator('iframe[data-editor-kind="sheets"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 90000,
  })
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await select(frame, 'A1:C4')
  return frame
}

// Select cells and read results through the live grid facade; every tested operation uses the UI.
async function workbook(frame: FrameLocator, source: string) {
  return frame.locator('body').evaluate((_, source) => {
    const api = (window as Window & { __gladofficeDebug?: { univerAPI?: unknown } })
      .__gladofficeDebug?.univerAPI
    return new Function('api', source)(api) as unknown
  }, source)
}
async function select(frame: FrameLocator, range: string) {
  await workbook(frame, `api.getActiveWorkbook().getActiveSheet().getRange('${range}').activate()`)
}
async function ribbon(frame: FrameLocator, tab: string, group: string, name: string | RegExp) {
  const tabButton = frame.locator('.ribbon-tabs').getByRole('tab', { name: tab, exact: true })
  if ((await tabButton.getAttribute('aria-selected')) !== 'true') await clickReachable(tabButton)
  const section = frame.locator(`.ribbon-group[aria-label="${group}"]`)
  const folded = section.locator('.ribbon-group-fold')
  const command = section
    .getByRole('button', { name, exact: typeof name === 'string' })
    .and(frame.locator('button:not(.ribbon-group-fold)'))
  // A tab just opened is fitted, and fitted again when its web fonts arrive: each fit draws the
  // folded groups anew, so a press on one can be lost until its list is open.
  await expect(async () => {
    if ((await folded.count()) && (await folded.getAttribute('aria-expanded')) !== 'true')
      await clickReachable(folded)
    await expect(command).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30000 })
  await clickReachable(command)
}
async function fileMenu(frame: FrameLocator, item: RegExp) {
  await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(frame.getByRole('menuitem', { name: item }))
}
async function cancel(frame: FrameLocator, kind: string) {
  // the dialog that opened is the one asked for (Dialogs.svelte marks the open kind)
  await expect(frame.locator(`[data-command="dialog.${kind}"]`)).toBeAttached()
  const dialog = frame.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const search = dialog.locator('.fn-filter-row input')
  if (await search.count()) await search.fill('SUM')
  await inspectPhoneDialog(dialog)
  await dismissPhoneDialog(
    dialog,
    (await dialog.getByRole('button', { name: 'Cancel', exact: true }).count())
      ? 'Cancel'
      : 'Close',
  )
  await expect(frame.locator(`[data-command="dialog.${kind}"]`)).toHaveCount(0)
}

test('Sheets phone Format Cells keeps every tab usable and applies a number format', async ({
  page,
}) => {
  const frame = await openSheet(page)
  await ribbon(frame, 'Home', 'Cells', /^Format Cells/)
  const dialog = frame.getByRole('dialog', { name: 'Format Cells' })
  await inspectPhoneDialog(dialog)
  await clickReachable(dialog.getByRole('tab', { name: 'Number', exact: true }))
  for (const category of [
    'Number',
    'Currency',
    'Accounting',
    'Date',
    'Time',
    'Percentage',
    'Fraction',
    'Scientific',
    'Text',
    'Custom',
  ]) {
    await clickReachable(
      dialog.locator('.numfmt-cats').getByRole('option', { name: category, exact: true }),
    )
    await inspectPhoneDialog(dialog.locator('.numfmt-body'))
  }
  await dialog.locator('.numfmt-body input').first().fill('0.000')
  await clickReachable(dialog.getByRole('button', { name: 'OK', exact: true }))
  await expect(dialog).toBeHidden()
  await ribbon(frame, 'Home', 'Cells', /^Format Cells/)
  await clickReachable(
    dialog.locator('.numfmt-cats').getByRole('option', { name: 'Custom', exact: true }),
  )
  await expect(dialog.locator('.numfmt-body input').first()).toHaveValue('0.000')
  await dismissPhoneDialog(dialog)
  await expectMobileShell(page, frame)
})

test('Sheets phone: Escape closes the Number format menu and leaves its folded group open', async ({
  page,
}) => {
  const frame = await openSheet(page)
  await clickReachable(frame.locator('.ribbon-group[aria-label="Number"] .ribbon-group-fold'))
  const pop = frame.locator('.ribbon-group-pop')
  await expect(pop).toBeVisible()
  await clickReachable(pop.getByRole('button', { name: 'Number format' }))
  const list = frame.getByRole('listbox')
  await expect(list).toBeVisible()
  // WebKit leaves the focus outside a clicked menu: the Escape reaches the window
  await frame.locator('body').evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  await expect(pop).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(pop).toHaveCount(0)
})

test('Sheets phone: the colour palettes stay in the window', async ({ page }) => {
  const frame = await openSheet(page)
  await clickReachable(frame.locator('.ribbon-group[aria-label="Font"] .ribbon-group-fold'))
  const pop = frame.locator('.ribbon-group-pop')
  for (const name of ['Font Color options', 'Fill Color options']) {
    const caret = pop.getByRole('button', { name })
    await caret.click()
    await expectInWindow(frame.locator('.gcp-palette, .gcp-palette button'))
    await caret.click()
    await expect(frame.locator('.gcp-palette')).toHaveCount(0)
  }
})

test('Sheets phone: every Editing button is in the window in Polish', async ({ page }) => {
  const frame = await openSheet(page, 'pl')
  await clickReachable(frame.locator('.ribbon-group[aria-label="Edytowanie"] .ribbon-group-fold'))
  const buttons = frame.locator('.ribbon-group-pop button')
  await expect(buttons).toHaveCount(7)
  await expectInWindow(buttons)
})

test('Sheets phone: the clipboard permission notice is in the window in Arabic', async ({
  page,
}) => {
  const frame = await openSheet(page, 'ar')
  await frame.locator('body').evaluate(() => {
    const refused = () => Promise.reject(new DOMException('refused', 'NotAllowedError'))
    navigator.clipboard.read = refused
    navigator.clipboard.readText = refused
    navigator.permissions.query = () => Promise.resolve({ state: 'denied' } as PermissionStatus)
  })
  await clickReachable(frame.locator('.ribbon-group-fold').first())
  await frame.locator('.ribbon-group-pop [data-command="ribbon.paste"]').click()
  await expectInWindow(frame.locator('[data-sonner-toast], [data-sonner-toast] *'))
})

test('Sheets phone insertion dialogs cancel without changing the workbook', async ({ page }) => {
  // the Symbol and Icons pickers hold hundreds of buttons, each checked for reachability
  test.setTimeout(480_000)
  const frame = await openSheet(page)
  const before = await workbook(
    frame,
    "return api.getActiveWorkbook().getActiveSheet().getRange('A1:C4').getValues()",
  )
  for (const [group, action, kind] of [
    ['Links', /^Link/, 'link'],
    ['Text', /^Header & Footer/, 'header-footer'],
    ['Symbols', 'Equation', 'equation'],
    ['Symbols', 'Symbol', 'symbol'],
    ['Illustrations', 'Icons', 'icons'],
  ] as const) {
    await test.step(String(action), async () => {
      await ribbon(frame, 'Insert', group, action)
      await cancel(frame, kind)
    })
  }
  for (const option of [/Insert Cells/, /Delete Cells/] as const) {
    await ribbon(frame, 'Home', 'Cells', option)
    await cancel(frame, 'cells')
  }
  expect(
    await workbook(
      frame,
      "return api.getActiveWorkbook().getActiveSheet().getRange('A1:C4').getValues()",
    ),
  ).toEqual(before)
  await expectMobileShell(page, frame)
})

test('Sheets phone data and formula dialogs keep their fields and actions reachable', async ({
  page,
}) => {
  const frame = await openSheet(page)
  const before = await workbook(
    frame,
    "return api.getActiveWorkbook().getActiveSheet().getRange('A1:C4').getValues()",
  )
  for (const [tab, group, action, kind] of [
    ['Data', 'Data Tools', /^Remove Duplicates/, 'remove-duplicates'],
    ['Data', 'Data Tools', /^Consolidate/, 'consolidate'],
    ['Data', 'Sort & Filter', 'Advanced', 'advanced-filter'],
    ['Data', 'Outline', /^Subtotal/, 'subtotal'],
    ['Formulas', 'Function Library', /^Insert Function/, 'insert-function'],
    ['Formulas', 'Defined Names', /^Name Manager/, 'name-manager'],
    ['Review', 'Protection', /^Allow Edit Ranges/, 'allow-edit-ranges'],
    ['Home', 'Editing', 'Go To', 'goto'],
  ] as const) {
    await test.step(String(action), async () => {
      await ribbon(frame, tab, group, action)
      await cancel(frame, kind)
    })
  }
  // the status bar's percentage is edited in place; the dialog is on the View tab
  await ribbon(frame, 'View', 'Zoom', 'Zoom')
  await clickReachable(frame.getByRole('option', { name: /^Custom…/ }))
  await cancel(frame, 'zoom')
  await ribbon(frame, 'Data', 'Sort & Filter', /^Sort$/)
  await clickReachable(frame.getByRole('option', { name: /Custom Sort/ }))
  await cancel(frame, 'sort')
  await ribbon(frame, 'Data', 'Forecast', /What-If Analysis/)
  await clickReachable(frame.getByRole('option', { name: /Goal Seek/ }))
  await cancel(frame, 'goal-seek')
  for (const option of [/^Row Height/, /^Column Width/]) {
    await ribbon(frame, 'Home', 'Cells', 'Format')
    await clickReachable(frame.getByRole('option', { name: option }))
    await cancel(frame, 'axis-size')
  }
  expect(
    await workbook(
      frame,
      "return api.getActiveWorkbook().getActiveSheet().getRange('A1:C4').getValues()",
    ),
  ).toEqual(before)
  await expectMobileShell(page, frame)
})

test('Sheets phone charts keep recommendations data and format controls usable', async ({
  page,
}) => {
  const frame = await openSheet(page)
  await select(frame, 'A1:B4')
  await ribbon(frame, 'Insert', 'Charts', /^Recommended Charts/)
  const recommendations = frame.getByRole('dialog', { name: 'Recommended Charts' })
  await inspectPhoneDialog(recommendations)
  await clickReachable(recommendations.locator('.recommended-charts-grid button').first())
  await expect(recommendations).toBeHidden()
  await frame.locator('.xlsx-chart').first().click()
  await ribbon(frame, 'Chart Design', 'Data', /^Select Data/)
  const data = frame.getByRole('dialog', { name: 'Select Data Source' })
  await inspectPhoneDialog(data)
  await clickReachable(data.getByRole('button', { name: /Add Series$/ }))
  await inspectPhoneDialog(data)
  await data.locator('.select-data-row input').nth(0).fill('Phone counts')
  await clickReachable(data.getByRole('button', { name: 'Remove Series', exact: true }).last())
  await clickReachable(data.getByRole('button', { name: 'OK', exact: true }))
  await ribbon(frame, 'Chart Design', 'Data', /^Format Pane/)
  const pane = frame.locator('.chart-format-pane')
  await inspectPhoneDialog(pane)
  await pane.locator('input[type="text"]').first().fill('Phone chart')
  await pane.locator('input[type="text"]').first().press('Enter')
  await dismissPhoneDialog(pane, 'Close')
  await expect(frame.locator('.xlsx-chart').first()).toContainText('Phone chart')
  await expectMobileShell(page, frame)
})

test('Sheets phone tables pivots slicers and timelines remain operable', async ({ page }) => {
  test.slow()
  let frame = await openSheet(page)
  await ribbon(frame, 'Insert', 'Tables', /^Table$/)
  await expect(frame.locator('.status-msg')).toContainText(/table/i)
  await ribbon(frame, 'Insert', 'Tables', /^PivotTable$/)
  const pivot = frame.getByRole('dialog', { name: 'Create PivotTable' })
  await inspectPhoneDialog(pivot)
  await clickReachable(pivot.getByRole('button', { name: /Add value/i }))
  await inspectPhoneDialog(pivot)
  await clickReachable(
    pivot
      .locator('.pivot-fieldset')
      .last()
      .getByRole('button', { name: /^Delete: Values/ })
      .last(),
  )
  const rows = pivot.locator('.pivot-fieldset').first()
  await clickReachable(rows.getByRole('button', { name: '+ Add field', exact: true }))
  await clickReachable(rows.locator('.pivot-row').last().locator('.gs-dd-btn').first())
  await clickReachable(frame.getByRole('option', { name: 'Date', exact: true }))
  await pivot.getByLabel('Destination cell').fill('F1')
  await clickReachable(pivot.getByRole('button', { name: 'Create', exact: true }))
  await expect(pivot).toBeHidden()
  // Pivot filter panels use the saved OOXML definitions; reopen the real export.
  const saved = await saveDownload(page, test.info(), 'phone-pivot.xlsx', 'xlsx')
  // Insert › Table above made a real Excel table over the selection A1:C4
  const zip = await JSZip.loadAsync(saved.bytes)
  const tablePart = Object.keys(zip.files).find((name) => /^xl\/tables\/table\d+\.xml$/.test(name))
  expect(tablePart).toBeTruthy()
  expect(await zip.file(tablePart!)!.async('string')).toMatch(/ref="A1:C4"/)
  await dropFile(
    page,
    'Phone pivot.xlsx',
    saved.bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 90000,
  })
  // the reopened file is a new tab: its frame, not the first tab's (editor() pins a tab's panel)
  frame = await editor(page, 'sheets')
  await select(frame, 'F2')
  await ribbon(frame, 'Insert', 'Filters', 'Slicer')
  const picker = frame.getByRole('dialog', { name: 'Insert Slicer' })
  await inspectPhoneDialog(picker)
  await clickReachable(picker.getByRole('button', { name: 'Fruit', exact: true }))
  const slicer = frame.getByRole('region', { name: 'Slicer Fruit', exact: true })
  await inspectPhoneDialog(slicer)
  await clickReachable(slicer.getByRole('button', { name: 'pear', exact: true }))
  await expect(slicer.getByRole('button', { name: 'pear', exact: true })).not.toHaveClass(
    /selected/,
  )
  await clickReachable(slicer.getByRole('button', { name: /Clear filter/ }))
  await select(frame, 'F2')
  await ribbon(frame, 'Insert', 'Filters', 'Timeline')
  const datePicker = frame.getByRole('dialog', { name: 'Insert Timeline' })
  await inspectPhoneDialog(datePicker)
  await clickReachable(datePicker.getByRole('button', { name: 'Date', exact: true }))
  const timeline = frame.getByRole('region', { name: 'Timeline Date', exact: true })
  await inspectPhoneDialog(timeline)
  await inspectPhoneDialog(slicer)
  await clickReachable(timeline.locator('.timeline-month').first())
  await expect(timeline.locator('.timeline-month.selected')).toHaveCount(1)
  await clickReachable(timeline.getByRole('button', { name: /Clear filter/ }))
  await clickReachable(timeline.getByRole('button', { name: /Remove timeline/ }))
  await expect(timeline).toBeHidden()
  await clickReachable(slicer.getByRole('button', { name: /Remove slicer/ }))
  await expect(slicer).toBeHidden()
  await select(frame, 'F2')
  await ribbon(frame, 'Insert', 'Tables', /^Edit PivotTable/)
  await cancel(frame, 'pivot-edit')
  await expectMobileShell(page, frame)
})

test('Sheets phone Find and Replace and Watch Window act on the workbook', async ({ page }) => {
  const frame = await openSheet(page)
  await ribbon(frame, 'Home', 'Editing', 'Replace')
  const find = frame.getByRole('dialog', { name: 'Find and Replace' })
  await find.getByLabel('Find what', { exact: true }).fill('apple')
  await find.getByLabel('Replace with', { exact: true }).fill('plum')
  await inspectPhoneDialog(find)
  await clickReachable(find.getByRole('button', { name: 'Find All', exact: true }))
  await expect(find.locator('.fr-results tbody tr')).toHaveCount(2)
  await inspectPhoneDialog(find)
  await clickReachable(find.getByRole('button', { name: 'Replace All', exact: true }))
  await expect(find.locator('.fr-status')).toContainText('2')
  await dismissPhoneDialog(find, 'Close')
  await select(frame, 'A1:B10')
  await ribbon(frame, 'Formulas', 'Formula Auditing', /^Watch Window/)
  const watch = frame.getByRole('dialog', { name: 'Watch Window' })
  await clickReachable(watch.getByRole('button', { name: 'Add Watch' }))
  await inspectPhoneDialog(watch)
  await expect(watch.locator('tbody')).toContainText('plum')
  await clickReachable(watch.getByRole('button', { name: 'Delete', exact: true }).last())
  await expect(watch.locator('tbody tr')).toHaveCount(19)
  await dismissPhoneDialog(watch, 'Close')
  await expectMobileShell(page, frame)
})

test('Sheets phone conditional formatting and validation rules can be edited', async ({ page }) => {
  const frame = await openSheet(page)
  await ribbon(frame, 'Home', 'Styles', 'Conditional Formatting')
  await expect(frame.getByText('Conditional Formatting', { exact: true }).last()).toBeVisible()
  // The rule editors are supplied by Univer and are exercised through their visible controls.
  const sidebar = frame.locator('[data-u-comp="sidebar"][aria-expanded="true"]')
  await inspectPhoneDialog(sidebar)
  await clickReachable(sidebar.locator('a:has(.univerjs-icon-increase-icon)'))
  await inspectPhoneDialog(sidebar)
  await sidebar.locator('input').last().fill('apple')
  await clickReachable(sidebar.getByRole('button', { name: 'Submit', exact: true }))
  await expect(sidebar).toContainText('apple')
  await clickReachable(sidebar.getByRole('button', { name: /Close/i }))
  await ribbon(frame, 'Data', 'Data Tools', /^Data Validation/)
  await inspectPhoneDialog(sidebar)
  await clickReachable(sidebar.getByRole('button', { name: /Add/i }))
  await inspectPhoneDialog(sidebar)
  await sidebar.getByPlaceholder('Please input value or formula').fill('7')
  await clickReachable(sidebar.getByText('Advanced options', { exact: true }))
  await inspectPhoneDialog(sidebar)
  await clickReachable(sidebar.getByRole('button', { name: 'Done', exact: true }))
  await expect(sidebar).toContainText('7')
  await clickReachable(sidebar.getByRole('button', { name: /Close/i }))
  await expectMobileShell(page, frame)
})

test('Sheets phone page setup print and exports retain real workbook content', async ({
  page,
}, info) => {
  const frame = await openSheet(page)
  await ribbon(frame, 'Insert', 'Text', /^Header & Footer/)
  const header = frame.getByRole('dialog', { name: 'Header & Footer' })
  await inspectPhoneDialog(header)
  await header.locator('input').nth(1).fill('Phone report')
  await clickReachable(header.getByRole('button', { name: 'OK', exact: true }))
  await ribbon(frame, 'Page Layout', 'Page Setup', 'Orientation')
  await clickReachable(frame.getByRole('option', { name: 'Landscape', exact: true }))
  await ribbon(frame, 'Page Layout', 'Page Setup', 'Margins')
  await clickReachable(frame.getByRole('option', { name: 'Narrow', exact: true }))
  for (const kind of ['CSV', 'PDF']) {
    const next = page.waitForEvent('download')
    await fileMenu(frame, new RegExp(`^Export ${kind}`))
    const download = await next
    const path = info.outputPath(`phone.${kind.toLowerCase()}`)
    await download.saveAs(path)
    const bytes = await readFile(path)
    if (kind === 'CSV') expect(bytes.toString('utf8')).toContain('apple,3')
    else {
      const pdf = await PDFDocument.load(bytes)
      expect(pdf.getPageCount()).toBe(1)
      expect(pdf.getPage(0).getWidth()).toBeGreaterThan(pdf.getPage(0).getHeight())
    }
    const notice = page.locator('#notices .notice').last()
    await expectChromeRegion(notice)
    await clickReachable(notice.getByRole('button', { name: 'Dismiss' }))
  }
  await expectMobileShell(page, frame)
  await frame.locator('body').evaluate((body) => {
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLIFrameElement) || !node.classList.contains('sheets-print'))
            continue
          observer.disconnect()
          // Observe the call from the editor realm; the sandbox disables frame callbacks.
          node.addEventListener('load', () => {
            const printWindow = node.contentWindow!
            const nativePrint = printWindow.print.bind(printWindow)
            printWindow.print = () => {
              const sheet = printWindow.document.querySelector('.sheet-page')
              if (sheet)
                (window.top as Window & { __phoneSheetPrint?: string }).__phoneSheetPrint =
                  sheet.textContent ?? ''
              nativePrint()
            }
          })
        }
    })
    observer.observe(body, { childList: true })
  })
  // Native printing blocks Firefox's page, so hand off after the interactive exports.
  await fileMenu(frame, /^Print/)
  const printed = frame.frameLocator('iframe.sheets-print')
  await expect(printed.locator('.sheet-page').first()).toContainText('Phone report')
  await expect(printed.locator('.sheet-page').first()).toContainText('apple')
  await expect
    .poll(() =>
      page.evaluate(() => (window as Window & { __phoneSheetPrint?: string }).__phoneSheetPrint),
    )
    .toContain('Phone report')
})

test('Sheets phone full workbook prompt can be cancelled before loading and filtering', async ({
  page,
}) => {
  await startMobile(page, 'en')
  await openFile(page, resolve(repoRoot, 'apps/sheets/tests/fixtures/fallback-60001-rows.xlsx'))
  await expect(page.locator('iframe[data-editor-kind="sheets"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 90000,
  })
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await select(frame, 'A1:B4')
  await ribbon(frame, 'Data', 'Sort & Filter', /^Filter/)
  const dialog = frame.getByRole('dialog', { name: 'This command needs the full workbook' })
  await inspectPhoneDialog(dialog)
  await dismissPhoneDialog(dialog)
  await ribbon(frame, 'Data', 'Sort & Filter', /^Filter/)
  // the last row is far below the part an opening loads
  const lastCell = () =>
    workbook(frame, "return api.getActiveWorkbook().getActiveSheet().getRange('A60001').getValue()")
  expect(await lastCell()).not.toBe(0)
  await clickReachable(dialog.getByRole('button', { name: 'Load all', exact: true }))
  await expect(dialog).toBeHidden()
  // the load's own message can go undrawn: the recalculation that follows replaces it at once
  await expect.poll(lastCell, { timeout: 60000 }).toBe(0)
  await ribbon(frame, 'Data', 'Sort & Filter', /^Filter/)
  await expect(dialog).toBeHidden()
  // the loaded workbook now has an auto-filter over the selection
  await expect
    .poll(() =>
      workbook(
        frame,
        'const filter = api.getActiveWorkbook().getActiveSheet().getFilter(); return filter ? filter.getRange().getA1Notation() : null',
      ),
    )
    .toMatch(/^A1:B\d+$/)
  // and a second press takes it off again
  await ribbon(frame, 'Data', 'Sort & Filter', /^Filter/)
  await expect
    .poll(() => workbook(frame, 'return api.getActiveWorkbook().getActiveSheet().getFilter()'))
    .toBeNull()
  await expectMobileShell(page, frame)
})
