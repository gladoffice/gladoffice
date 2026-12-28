// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { api, gridPoint, modKey, newSheet, ribbonControl, select } from './sheets-nightly-helpers'

type SheetsWindow = Window & {
  __gladofficeDebug?: {
    univerAPI?: {
      getActiveWorkbook(): {
        getActiveSheet(): { getRange(address: string): { getValue(): unknown } }
        setActiveRange(range: unknown): void
        isCellEditing(): boolean
      }
    }
  }
}

test('Sheets background selection keeps the shell language menu open', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const cellEditor = frame.locator('#univer-container [contenteditable="true"]').first()
  await expect(cellEditor).toBeAttached()
  await page.locator('#language-button').click()
  // A background selection change takes the same Univer focus path as a late
  // cell-editor initialization; it must respect focus already moved to the shell.
  await frame.locator('body').evaluate(() => {
    const api = (window as SheetsWindow).__gladofficeDebug?.univerAPI
    if (!api) throw new Error('Workbook is not ready')
    const workbook = api.getActiveWorkbook()
    workbook.setActiveRange(workbook.getActiveSheet().getRange('B2'))
  })
  await expect(frame.locator('#univer-container input').first()).toHaveValue('B2')
  await expect(page.getByRole('menu', { name: 'Language' })).toBeVisible()
  await page.getByRole('menuitemradio', { name: 'Français', exact: true }).click()
  await expect(frame.locator('.gladoffice-file-menu-trigger')).toHaveText('Fichier')
  // Returning to a cell explicitly must still permit typing.
  await cellEditor.focus()
  await page.keyboard.type('42')
  await page.keyboard.press('Enter')
  await expect
    .poll(() =>
      frame
        .locator('body')
        .evaluate(() =>
          (window as SheetsWindow).__gladofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            .getActiveSheet()
            .getRange('B2')
            .getValue(),
        ),
    )
    .toBe(42)
})

test('text typed right after the frame was inert reaches the cell', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const cellEditor = frame.locator('#univer-container [contenteditable="true"]').first()
  await expect(cellEditor).toBeAttached()
  // The order a slow machine gives when a file opens: the grid's hidden input gets its first
  // layout while the frame is inert
  await cellEditor.evaluate(async (input: HTMLElement) => {
    const shell = input.closest<HTMLElement>('.app-shell')!
    const painted = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
    input.blur()
    input.style.display = 'none'
    shell.inert = true
    await painted()
    input.style.display = ''
    await painted()
    shell.inert = false
    await painted()
  })
  await cellEditor.focus()
  await page.keyboard.type('42')
  await page.keyboard.press('Enter')
  await expect
    .poll(() =>
      frame
        .locator('body')
        .evaluate(() =>
          (window as SheetsWindow).__gladofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            .getActiveSheet()
            .getRange('A1')
            .getValue(),
        ),
    )
    .toBe(42)
})

test('an uncommitted Sheets cell draft marks the tab unsaved and protects reload', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const cellEditor = frame.locator('#univer-container [contenteditable="true"]').first()
  await expect(cellEditor).toBeAttached()
  await cellEditor.focus()
  await page.keyboard.press('F2')
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/is-dirty/)
  await page.keyboard.type('draft before Enter')
  await expect
    .poll(() =>
      frame
        .locator('body')
        .evaluate(() =>
          (window as SheetsWindow).__gladofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            .isCellEditing(),
        ),
    )
    .toBe(true)
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/is-dirty/)
  const prompt = page.waitForEvent('dialog')
  await page.evaluate(() => {
    window.setTimeout(() => window.location.reload(), 0)
  })
  const dialog = await prompt
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await page.keyboard.press('Enter')
  await expect
    .poll(() =>
      frame
        .locator('body')
        .evaluate(() =>
          (window as SheetsWindow).__gladofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            .getActiveSheet()
            .getRange('A1')
            .getValue(),
        ),
    )
    .toBe('draft before Enter')
})

test('the status bar checklist opens only from the status bar and closes on an outside click', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const canvas = frame.locator('#univer-container canvas[id^="univer-sheet-main-canvas"]')
  await expect(canvas).toBeVisible()
  const checklist = frame.locator('.status-stats-menu')
  // a cell's right-click opens Univer's menu, never the status bar checklist
  await canvas.click({ button: 'right', position: { x: 160, y: 80 } })
  await expect(checklist).toHaveCount(0)
  await page.keyboard.press('Escape')
  // the status bar's own right-click opens it; a click on a cell closes it
  await frame.locator('.status-bar .status-left').click({ button: 'right' })
  await expect(checklist).toBeVisible()
  await expect(checklist.getByRole('menuitemcheckbox')).toHaveCount(6)
  await canvas.click({ position: { x: 160, y: 80 } })
  await expect(checklist).toHaveCount(0)
  // the zoom group: no fit buttons, and Ctrl+Alt+1 is 100 %
  const group = frame.locator('.status-bar [data-zoom-group]')
  await expect(group.getByRole('button')).toHaveCount(3)
  await group.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await expect(group.locator('[data-zoom-percent]')).toHaveText('110%')
  await canvas.click({ position: { x: 160, y: 80 } })
  await page.keyboard.press('Control+Alt+Digit1')
  await expect(group.locator('[data-zoom-percent]')).toHaveText('100%')
})

test('Sheets Ctrl+Z undoes typing in the cell editor, then the committed edit; Ctrl+Y redoes', async ({
  page,
  browserName,
}) => {
  const mod = modKey(browserName)
  const frame = await newSheet(page)
  const value = (ref: string) =>
    frame
      .locator('body')
      .evaluate(
        (_, at) =>
          (window as SheetsWindow).__gladofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            .getActiveSheet()
            .getRange(at)
            .getValue() ?? null,
        ref,
      )
  const editing = () =>
    frame
      .locator('body')
      .evaluate(
        () =>
          (window as SheetsWindow).__gladofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            .isCellEditing() ?? false,
      )

  // while the cell is edited, Ctrl+Z takes back the typing and the editor stays open
  // (letters typed over 300 ms apart are undo steps of their own, so one press per letter;
  // a press with nothing left to take back does nothing)
  await page.keyboard.type('typo')
  await expect.poll(editing).toBe(true)
  for (const _ of 'typo') await page.keyboard.press(`${mod}+z`)
  await expect.poll(editing).toBe(true)
  await page.keyboard.type('fine')
  await page.keyboard.press('Enter')
  await expect.poll(() => value('A1')).toBe('fine')

  // Ctrl+Y in the editor redoes what Ctrl+Z took back
  await page.keyboard.type('kept')
  for (const _ of 'kept') await page.keyboard.press(`${mod}+z`)
  for (const _ of 'kept') await page.keyboard.press(`${mod}+y`)
  await page.keyboard.press('Enter')
  await expect.poll(() => value('A2')).toBe('kept')

  // after the commit, Ctrl+Z undoes the edit; Ctrl+Y and Ctrl+Shift+Z redo it
  await page.keyboard.press(`${mod}+z`)
  await expect.poll(() => value('A2')).toBe(null)
  await page.keyboard.press(`${mod}+y`)
  await expect.poll(() => value('A2')).toBe('kept')
  await page.keyboard.press(`${mod}+z`)
  await expect.poll(() => value('A2')).toBe(null)
  await page.keyboard.press(`${mod}+Shift+z`)
  await expect.poll(() => value('A2')).toBe('kept')
})

test('Sheets Undo pressed while the keyboard composes takes back that word, never the loading of the cell', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium composes on command')
  const frame = await newSheet(page)
  const book = () =>
    frame.locator('body').evaluate(() => {
      const workbook = (window as SheetsWindow).__gladofficeDebug?.univerAPI?.getActiveWorkbook()
      const value = (at: string) => workbook?.getActiveSheet().getRange(at).getValue() ?? null
      return { A1: value('A1'), A2: value('A2'), editing: workbook?.isCellEditing() ?? false }
    })
  await page.keyboard.type('before')
  await page.keyboard.press('Enter')
  await expect.poll(book).toEqual({ A1: 'before', A2: null, editing: false })

  // a word without its end, as a phone's keyboard leaves it
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: 'word', selectionStart: 4, selectionEnd: 4 })
  await expect.poll(async () => (await book()).editing).toBe(true)
  const undo = frame.getByRole('button', { name: /^Undo/ }).first()
  await undo.click()
  // the button may be off now, as nothing typed is left
  await undo.click({ force: true })
  await expect.poll(book).toEqual({ A1: 'before', A2: null, editing: true })
  await frame.locator('[id="__editor___INTERNAL_EDITOR__DOCS_NORMAL"]').focus()
  await page.keyboard.type('new')
  await page.keyboard.press('Enter')
  await expect.poll(book).toEqual({ A1: 'before', A2: 'new', editing: false })
})

test('Sheets Undo in the formula bar takes back the typing by key and by button, and still takes keys', async ({
  page,
  browserName,
}) => {
  const mod = modKey(browserName)
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const texts = () =>
    frame.locator('body').evaluate(() => {
      const api = (window as SheetsWindow).__gladofficeDebug?.univerAPI
      const value = api?.getActiveWorkbook().getActiveSheet().getRange('A1').getValue() ?? null
      return { value, editing: api?.getActiveWorkbook().isCellEditing() ?? false }
    })
  const field = frame.locator('[id="__editor___INTERNAL_EDITOR__DOCS_FORMULA_BAR"]')
  const edit = async () => {
    await frame.locator('[data-u-comp="formula-bar"]').first().click()
    await expect(field).toBeFocused()
    await expect.poll(async () => (await texts()).editing).toBe(true)
  }
  // a new sheet takes the focus for its cells a moment after it opens, also from the bar
  await expect(frame.locator('[id="__editor___INTERNAL_EDITOR__DOCS_NORMAL"]')).toBeFocused()
  // what is typed and given up here is no step of the next edit
  await edit()
  await page.keyboard.type('gone')
  await page.keyboard.press('Escape')
  await expect.poll(texts).toEqual({ value: null, editing: false })

  await edit()
  await page.keyboard.type('typo')
  const undo = frame.getByRole('button', { name: /^Undo/ }).first()
  await undo.click()
  await undo.click()
  await expect(field).toBeFocused()
  await page.keyboard.type('by key')
  // letters typed far apart are steps of their own; a press with nothing left does nothing
  for (const _ of 'by key') await page.keyboard.press(`${mod}+z`)
  await page.keyboard.type('kept')
  await page.keyboard.press('Enter')
  await expect.poll(texts).toEqual({ value: 'kept', editing: false })
})

test('Sheets Alt+PgDn and Alt+PgUp switch sheets in a browser tab', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const sheetName = () =>
    frame.locator('body').evaluate(() =>
      (
        window as unknown as {
          __gladofficeDebug?: {
            univerAPI?: { getActiveWorkbook(): { getActiveSheet(): { getSheetName(): string } } }
          }
        }
      ).__gladofficeDebug?.univerAPI
        ?.getActiveWorkbook()
        .getActiveSheet()
        .getSheetName(),
    )
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  const first = await sheetName()
  // Shift+F11 adds a sheet and shows it
  await page.keyboard.press('Shift+F11')
  await expect.poll(sheetName).not.toBe(first)
  const second = await sheetName()
  await page.keyboard.press('Alt+PageUp')
  await expect.poll(sheetName).toBe(first)
  await page.keyboard.press('Alt+PageDown')
  await expect.poll(sheetName).toBe(second)
})

test('Sheets keys act on the sheet after a ribbon button or tab was pressed', async ({
  page,
  browserName,
}) => {
  const mod = modKey(browserName)
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const bold = () =>
    frame.locator('body').evaluate(
      () =>
        (
          window as unknown as {
            __gladofficeDebug?: {
              univerAPI?: {
                getActiveWorkbook(): {
                  getActiveSheet(): {
                    getRange(a: string): { getCellStyleData(): { bl?: number } | null }
                  }
                }
              }
            }
          }
        ).__gladofficeDebug?.univerAPI
          ?.getActiveWorkbook()
          .getActiveSheet()
          .getRange('A1')
          .getCellStyleData()?.bl ?? 0,
    )
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type('5')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowUp')
  // Bold from the ribbon; focus stays on the button, Ctrl+Z still undoes it
  await frame.getByRole('button', { name: /^Bold/ }).first().click()
  await expect.poll(bold).toBe(1)
  await page.keyboard.press(`${mod}+z`)
  await expect.poll(bold).toBe(0)
  await page.keyboard.press(`${mod}+y`)
  await expect.poll(bold).toBe(1)
  // after a ribbon tab, Ctrl+B toggles it back
  await frame.locator('.gladoffice-ribbon-tab', { hasText: 'Insert' }).click()
  await page.keyboard.press(`${mod}+b`)
  await expect.poll(bold).toBe(0)
  // a ribbon text field keeps its keys: Ctrl+A selects its own text
  await frame.locator('.gladoffice-ribbon-tab', { hasText: 'Home' }).click()
  const size = frame.locator('input[aria-label="Font size"]').first()
  await size.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('14')
  await expect(size).toHaveValue('14')
  await expect.poll(bold).toBe(0)
})

test('Sheets Shift+Home then Ctrl+B bolds the text typed in a cell', async ({
  page,
  browserName,
}) => {
  const mod = modKey(browserName)
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  type Range = { getCellStyleData(): unknown; getCellData(): unknown }
  // the cell's style and data (bold may sit in either, as a style or as text runs)
  const cell = (ref: string) =>
    frame.locator('body').evaluate((_, at) => {
      const range = (
        window as unknown as {
          __gladofficeDebug?: {
            univerAPI?: {
              getActiveWorkbook(): { getActiveSheet(): { getRange(a: string): Range } }
            }
          }
        }
      ).__gladofficeDebug?.univerAPI
        ?.getActiveWorkbook()
        .getActiveSheet()
        .getRange(at)
      return JSON.stringify([range?.getCellStyleData(), range?.getCellData()])
    }, ref)
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type('xyz')
  // Home and End work in the cell editor: Shift+Home selects the typed text
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press(`${mod}+b`)
  await page.keyboard.press('Enter')
  await expect.poll(() => cell('A1')).toMatch(/"bl":1/)
  // Home puts the caret at the start of the text
  await page.keyboard.type('bc')
  await page.keyboard.press('Home')
  await page.keyboard.type('a')
  await page.keyboard.press('Enter')
  await expect.poll(() => cell('A2')).toMatch(/"v":"abc"/)
})

test('text typed right after a choice from a ribbon menu reaches the cell', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await frame.locator('[data-command="tab.View"]').click()
  // a command that writes no cell: Univer itself takes the focus only when the cell changes
  await (await ribbonControl(frame, 'ribbon.menu:appFreezePanes')).click()
  await frame.locator('[data-command="ribbon.menu:appFreezePanes/freeze-top-row"]').click()
  await page.keyboard.type('42')
  await page.keyboard.press('Enter')
  await expect
    .poll(() =>
      frame
        .locator('body')
        .evaluate(() =>
          (window as SheetsWindow).__gladofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            .getActiveSheet()
            .getRange('A1')
            .getValue(),
        ),
    )
    .toBe(42)
})

test('Sheets Alt+= sums the numbers above the cell', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const a3 = () =>
    frame.locator('body').evaluate(() => {
      const range = (
        window as unknown as {
          __gladofficeDebug?: {
            univerAPI?: {
              getActiveWorkbook(): {
                getActiveSheet(): {
                  getRange(a: string): { getFormula(): string; getValue(): unknown }
                }
              }
            }
          }
        }
      ).__gladofficeDebug?.univerAPI
        ?.getActiveWorkbook()
        .getActiveSheet()
        .getRange('A3')
      return `${range?.getFormula()} ${range?.getValue()}`
    })
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type('5\n7\n')
  await page.keyboard.press('Alt+Equal')
  await expect.poll(a3).toBe('=SUM(A1:A2) 12')
})

const valueOf = (frame: FrameLocator, a1: string) =>
  api(frame, `return api.getActiveWorkbook().getActiveSheet().getRange('${a1}').getValue()`)

test('Sheets: a new spreadsheet takes typing without a click', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  // nothing here gives the grid the focus, as other tests do for themselves
  await expect(frame.locator('#univer-container [contenteditable="true"]:focus')).toHaveCount(1)
  await page.keyboard.type('Hello')
  await page.keyboard.press('Enter')
  await expect.poll(() => valueOf(frame, 'A1')).toBe('Hello')
})

test('Sheets: a cell with a dropdown list takes typing in its editor', async ({ page }) => {
  const frame = await newSheet(page)
  // drawn as a rule of a file is
  await api(
    frame,
    `const rule = api.newDataValidation().requireValueInList(['Gift', 'Gifts', 'Food']).setOptions({ renderMode: 0 }).build()
     return api.getActiveWorkbook().getActiveSheet().getRange('B2').setDataValidation(rule)`,
  )
  await select(frame, 'B2')
  await page.keyboard.press('F2')
  const list = frame.locator('[data-u-comp="sheets-dropdown-list"]')
  await expect(list).toBeVisible()
  await expect(list.locator('input')).toHaveCount(0)
  await page.keyboard.type('Gifts')
  await page.keyboard.press('Enter')
  await expect.poll(() => valueOf(frame, 'B2')).toBe('Gifts')
})

test('Sheets: one click on a cell with a new list selects it, and typing goes into the cell', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await api(
    frame,
    `const rule = api.newDataValidation().requireValueInList(['Gift', 'Gifts', 'Food']).build()
     return api.getActiveWorkbook().getActiveSheet().getRange('B2').setDataValidation(rule)`,
  )
  await select(frame, 'D4')
  const cell = await gridPoint(frame, { row: 1, column: 1 })
  await page.mouse.click(cell.x, cell.y)
  await expect(frame.locator('.data-validation-dropdown-button')).toBeVisible()
  await expect(frame.locator('[data-u-comp="sheets-dropdown-list"]')).toHaveCount(0)
  await page.keyboard.type('Gifts')
  await page.keyboard.press('Enter')
  await expect.poll(() => valueOf(frame, 'B2')).toBe('Gifts')
})

test('Sheets: Alt+Down opens the list of a cell, and the keys choose from it', async ({ page }) => {
  const frame = await newSheet(page)
  await api(
    frame,
    `const rule = api.newDataValidation().requireValueInList(['Gift', 'Gifts', 'Food']).build()
     return api.getActiveWorkbook().getActiveSheet().getRange('B2').setDataValidation(rule)`,
  )
  await select(frame, 'B2')
  const grid = frame.locator('#univer-container [contenteditable="true"]:focus')
  await expect(grid).toHaveCount(1)
  await page.keyboard.press('Alt+ArrowDown')
  const list = frame.locator('[data-u-comp="sheets-dropdown-list"]')
  await expect(list.locator('input')).toBeFocused()
  // the opening list gives its search field the focus once more, a moment later
  await expect(async () => {
    await page.keyboard.press('ArrowDown')
    await expect(list.locator('div:focus')).toHaveText('Gifts', { timeout: 500 })
  }).toPass()
  await page.keyboard.press('Enter')
  await expect.poll(() => valueOf(frame, 'B2')).toBe('Gifts')
  await expect(list).toBeHidden()
  await expect(grid).toHaveCount(1)
  // typing goes into the cell again
  await page.keyboard.type('Food')
  await page.keyboard.press('Enter')
  await expect.poll(() => valueOf(frame, 'B2')).toBe('Food')
  // scrolled out of view, the cell comes back for its list; its own value chosen again stays
  await select(frame, 'B2')
  await api(frame, `return api.getActiveWorkbook().getActiveSheet().scrollToCell(200, 0)`)
  await expect(grid).toHaveCount(1)
  await page.keyboard.press('Alt+ArrowDown')
  await expect(list.locator('input')).toBeFocused()
  const chosen = list.locator('div.univer-cursor-pointer', { hasText: 'Food' })
  await expect(chosen).toBeInViewport()
  await chosen.click()
  await expect(list).toBeHidden()
  expect(await valueOf(frame, 'B2')).toBe('Food')
})
