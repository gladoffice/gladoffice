// SPDX-License-Identifier: Apache-2.0
// Sheets on screen (docs/spec/editors/spreadsheet-screen.md): Find with accents, Page Break
// Preview of a landscape file, the filters of several tables, the statistics, and Paste where the
// browser refuses the clipboard.
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import {
  allowClipboard,
  clipboardTestOptions,
  editor,
  fallbackFileApis,
  openFile,
  saveDownload,
} from './helpers'
import { cell, openSheet } from './sheets-helpers'
import {
  api,
  fill,
  gridPoint,
  newSheet,
  select,
  selection,
  univerItem,
} from './sheets-nightly-helpers'

test.use(clipboardTestOptions)

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const PART = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

/** A workbook of one sheet; `inside` stands in its part, before the parts of its `tables`. */
async function workbook(
  inside: string,
  tables: { name: string; ref: string; columns: string[] }[] = [],
): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${PART}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${PART}.worksheet+xml"/>${tables.map((_, n) => `<Override PartName="/xl/tables/table${n + 1}.xml" ContentType="${PART}.table+xml"/>`).join('')}</Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Wide" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  )
  const parts = tables.map((_, n) => `<tablePart r:id="rId${n + 1}"/>`).join('')
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet xmlns="${MAIN}" xmlns:r="${REL}">${inside}${parts && `<tableParts count="${tables.length}">${parts}</tableParts>`}</worksheet>`,
  )
  if (tables.length)
    zip.file(
      'xl/worksheets/_rels/sheet1.xml.rels',
      `<Relationships xmlns="${RELS}">${tables.map((_, n) => `<Relationship Id="rId${n + 1}" Type="${REL}/table" Target="../tables/table${n + 1}.xml"/>`).join('')}</Relationships>`,
    )
  for (const [n, { name, ref, columns }] of tables.entries())
    zip.file(
      `xl/tables/table${n + 1}.xml`,
      `<table xmlns="${MAIN}" id="${n + 1}" name="${name}" displayName="${name}" ref="${ref}"><autoFilter ref="${ref}"/><tableColumns count="${columns.length}">${columns.map((column, at) => `<tableColumn id="${at + 1}" name="${column}"/>`).join('')}</tableColumns></table>`,
    )
  return zip.generateAsync({ type: 'nodebuffer' })
}

/** 40 rows of 15pt and 12 columns: one landscape A4 page across, two pages down. */
const landscapeRows = Array.from(
  { length: 40 },
  (_, r) =>
    `<row r="${r + 1}" ht="15" customHeight="1"><c r="A${r + 1}"><v>${r % 2}</v></c><c r="L${r + 1}"><v>${r}</v></c></row>`,
).join('')
const landscapeWorkbook = () =>
  workbook(
    `<sheetData>${landscapeRows}</sheetData><pageSetup paperSize="9" orientation="landscape"/>`,
  )

const ONE = { name: 'One', ref: 'A1:B6', columns: ['hA', 'hB'] }
const TWO = { name: 'Two', ref: 'A9:B15', columns: ['hA', 'hB'] }
const SIDE = { name: 'Side', ref: 'D1:E6', columns: ['hD', 'hE'] }

/** Opens a sheet of `tables`: row n of columns A to G holds 10n to 10n + 6. */
async function openTables(
  page: Page,
  testInfo: TestInfo,
  tables: (typeof ONE)[],
  own = '',
): Promise<FrameLocator> {
  const headers = new Map(
    tables.flatMap(({ ref, columns }) =>
      columns.map((name) => [name.slice(1) + /\d+/.exec(ref)![0], name] as const),
    ),
  )
  const cell = (at: string, value: number) => {
    const name = headers.get(at)
    return name
      ? `<c r="${at}" t="inlineStr"><is><t>${name}</t></is></c>`
      : `<c r="${at}"><v>${value}</v></c>`
  }
  const rows = Array.from({ length: 18 }, (_, r) => {
    const cells = [...'ABCDEFG'].map((column, c) => cell(`${column}${r + 1}`, (r + 1) * 10 + c))
    return `<row r="${r + 1}">${cells.join('')}</row>`
  })
  const path = testInfo.outputPath('tables.xlsx')
  await writeFile(path, await workbook(`<sheetData>${rows.join('')}</sheetData>${own}`, tables))
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, path)
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('.status-msg')).toContainText(/Workbook fully loaded|rows available/)
  return frame
}

const SHEET = 'const sheet = api.getActiveWorkbook().getActiveSheet()'
/** The numbers of the rows that do not show. */
const hiddenRows = (frame: FrameLocator) =>
  api<number[]>(
    frame,
    `${SHEET}
     return Array.from({ length: 20 }, (_, r) => r + 1).filter((r) => !sheet.getSheet().getRowVisible(r - 1))`,
  )
/** Keeps `values` in the column of `cell`, in the filter that selecting it brings; `hides` are the
 *  rows hidden then. A filter is refused until every row is loaded. */
async function keep(frame: FrameLocator, cell: string, values: number[], hides: number[]) {
  await expect
    .poll(async () => {
      await select(frame, cell)
      await api(
        frame,
        `${SHEET}
         const colId = sheet.getRange('${cell}').getColumn()
         sheet.getFilter()?.setColumnFilterCriteria(colId, { colId, filters: { filters: ${JSON.stringify(values.map(String))} } })`,
      )
      return hiddenRows(frame)
    })
    .toEqual(hides)
}
/** The filters and hidden rows of the saved file. */
async function savedFilters(page: Page, testInfo: TestInfo) {
  const { bytes } = await saveDownload(page, testInfo, 'saved.xlsx')
  const zip = await JSZip.loadAsync(bytes)
  const read = async (name: string) => (await zip.file(name)?.async('string')) ?? ''
  const values = (xml: string) =>
    Array.from(xml.matchAll(/<filter val="(\d+)"/g), ([, value]) => Number(value))
  const sheet = await read('xl/worksheets/sheet1.xml')
  const hidden = sheet.match(/<row [^>]*hidden="(?:1|true)"[^>]*>/g) ?? []
  return {
    own: values(sheet),
    tables: await Promise.all(
      [1, 2, 3].map(async (n) => values(await read(`xl/tables/table${n}.xml`))),
    ),
    hidden: hidden.map((row) => Number(/ r="(\d+)"/.exec(row)?.[1])),
  }
}

test('the button of each of three tables opens its own values, and the choices hold side by side and in the saved file', async ({
  page,
}, testInfo) => {
  const frame = await openTables(page, testInfo, [ONE, TWO, SIDE])
  // the list inside the panel bears the panel's name too
  const panel = frame.locator(
    '[data-u-comp="sheets-filter-panel"]:has([data-u-comp="sheets-filter-panel-footer"])',
  )
  const items = panel.locator(
    '[data-u-comp="sheets-filter-panel-values-virtual"] div:has(> [data-u-comp="checkbox"])',
  )
  const shown = async () => (await items.allTextContents()).map((text) => parseInt(text, 10))
  /** Opens the panel by the button in a header cell and takes `value` out of its column. */
  const leaveOut = async (row: number, column: number, value: number, all: number[]) => {
    const centre = await gridPoint(frame, { row, column })
    const [width, height] = await api<[number, number]>(
      frame,
      `${SHEET}; return [sheet.getColumnWidth(${column}), sheet.getRowHeight(${row})]`,
    )
    // the button stands in the lower right corner; the canvas may draw it after the file is there
    await expect(async () => {
      if (!(await panel.isVisible()))
        await page.mouse.click(centre.x + width / 2 - 9, centre.y + height / 2 - 9)
      await expect(panel).toBeVisible({ timeout: 5_000 })
    }).toPass()
    await expect.poll(shown).toEqual(all)
    const item = items.filter({ hasText: new RegExp(`^${value}\\(`) })
    await item.locator('[data-u-comp="checkbox"]').click()
    await expect(item.locator('input')).not.toBeChecked()
    await panel.locator('[data-u-comp="sheets-filter-panel-footer"] button').last().click()
    await expect(panel).toBeHidden()
  }
  await leaveOut(8, 0, 110, [100, 110, 120, 130, 140, 150])
  await expect.poll(() => hiddenRows(frame)).toEqual([11])
  await leaveOut(0, 3, 53, [23, 33, 43, 53, 63])
  await expect.poll(() => hiddenRows(frame)).toEqual([5, 11])
  await leaveOut(0, 0, 20, [20, 30, 40, 50, 60])
  await expect.poll(() => hiddenRows(frame)).toEqual([2, 5, 11])

  expect(await savedFilters(page, testInfo)).toEqual({
    own: [],
    tables: [
      [30, 40, 50, 60],
      [100, 120, 130, 140, 150],
      [23, 33, 43, 63],
    ],
    hidden: [2, 5, 11],
  })
})

test('Dragging the fill handle upwards skips filtered rows and saves shifted formulas', async ({
  page,
}, info) => {
  const frame = await openTables(page, info, [], '<autoFilter ref="A1:A18"/>')
  await fill(frame, 'B6', [
    [10, '=A6'],
    [99, '=A7'],
    [11, '=B8'],
  ])
  await expect.poll(() => cell(frame, 'C8')).toBe(11)
  const kept = Array.from({ length: 17 }, (_, i) => (i + 2) * 10).filter(
    (v) => v !== 30 && v !== 70,
  )
  await keep(frame, 'A2', kept, [3, 7])
  await select(frame, 'B6:C8')
  await expect.poll(() => selection(frame)).toBe('B6:C8')

  const grid = frame.locator('canvas[id^="univer-sheet-main-canvas"]')
  const target = await gridPoint(frame, { row: 1, column: 2 })
  await expect(async () => {
    const [x, y] = await api<[number, number]>(
      frame,
      `${SHEET}; const r = sheet.getRange('C8').getCellRect(); return [r.right, r.bottom]`,
    )
    await grid.hover({ position: { x, y } })
    expect(await grid.evaluate((canvas) => getComputedStyle(canvas).cursor)).toBe('crosshair')
  }).toPass()
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => cell(frame, 'C2')).toBe(7)

  const saved = await saveDownload(page, info, 'filled.xlsx')
  const again = await openSheet(page, saved.path)
  await expect.poll(() => hiddenRows(again)).toEqual([3, 7])
  expect(await api(again, `${SHEET}; return sheet.getRange('B2:B8').getValues().flat()`)).toEqual([
    7, 31, 8, 9, 10, 99, 11,
  ])
  expect(await cell(again, 'C3')).toBe(32)
  await expect
    .poll(() => api(again, `${SHEET}; return sheet.getRange('C2:C8').getFormulas().flat()`))
    .toEqual(['=B2', '', '=A4', '=B5', '=A6', '=A7', '=B8'])
})

test("rows deleted by their headers leave the rows a table's filter hides, whichever table was selected last", async ({
  page,
}, testInfo) => {
  const frame = await openTables(page, testInfo, [ONE, TWO])
  const column = () =>
    api<unknown[]>(frame, `${SHEET}; return sheet.getRange('A1:A6').getValues().flat()`)
  const before = await column()
  await keep(frame, 'A2', [20, 50, 60], [3, 4])
  for (const last of ['A2', 'A10']) {
    await select(frame, last)
    const [first, end] = [await gridPoint(frame, { row: 1 }), await gridPoint(frame, { row: 4 })]
    await page.mouse.click(first.x, first.y)
    await page.keyboard.down('Shift')
    await page.mouse.click(end.x, end.y)
    await page.keyboard.up('Shift')
    await expect.poll(() => selection(frame)).toBe('2:5')
    await page.mouse.click(first.x, first.y, { button: 'right' })
    await univerItem(frame, 'Delete Selected Row').click()
    await expect.poll(column).toEqual(['hA', 30, 40, 60, 70, 80])
    await expect.poll(() => hiddenRows(frame)).toEqual([2, 3])
    await frame.locator('[data-command="quick.undo"]').click()
    await expect.poll(column).toEqual(before)
    await expect.poll(() => hiddenRows(frame)).toEqual([3, 4])
  }
})

test('an inserted row in a table undone on a sheet with its own filter leaves both filters, and the file saves', async ({
  page,
}, testInfo) => {
  const frame = await openTables(page, testInfo, [TWO], '<autoFilter ref="G1:G18"/>')
  const own = [26, 56, 66, 76, 86, 96, 106, 116, 126, 136, 146, 156, 166, 176, 186]
  await keep(frame, 'G2', own, [3, 4])
  await keep(frame, 'A10', [100, 110], [3, 4, 12, 13, 14, 15])
  await select(frame, 'A11')
  const cell = await gridPoint(frame, { row: 10, column: 0 })
  await page.mouse.click(cell.x, cell.y, { button: 'right' })
  await univerItem(frame, 'Insert').hover()
  // the item holds a count box (1 by default): click its icon, not the box
  await univerItem(frame, /rows above/).click({ position: { x: 8, y: 10 } })
  await expect.poll(() => hiddenRows(frame)).toEqual([3, 4, 13, 14, 15, 16])
  await frame.locator('[data-command="quick.undo"]').click()
  await expect.poll(() => hiddenRows(frame)).toEqual([3, 4, 12, 13, 14, 15])

  const ranges = []
  for (const at of ['A11', 'G2']) {
    await select(frame, at)
    ranges.push(await api(frame, `${SHEET}; return sheet.getFilter().getRange().getA1Notation()`))
  }
  expect(ranges).toEqual(['A9:B15', 'G1:G18'])
  expect(await savedFilters(page, testInfo)).toEqual({
    own,
    tables: [[100, 110], [], []],
    hidden: [3, 4, 12, 13, 14, 15],
  })
})

test('Page Break Preview shows the pages of a landscape file and follows a filter', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('wide.xlsx')
  await writeFile(path, await landscapeWorkbook())
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, path)
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('.status-msg')).toContainText(/Workbook fully loaded|rows available/)
  await frame.locator('[aria-label="Page break preview"]').click()
  const pages = frame.locator('.page-break-watermark')
  await expect(pages).toHaveCount(2)
  // a filter is refused until every row is loaded
  await expect
    .poll(() =>
      api<boolean>(
        frame,
        `const sheet = api.getActiveWorkbook().getActiveSheet()
         const filter = sheet.getFilter() ?? sheet.getRange('A1:L40').createFilter()
         filter?.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['1'] } })
         return sheet.getSheet().getRowVisible(2)`,
      ),
    )
    .toBe(false)
  await expect(pages).toHaveCount(1)
})

test('Find and Replace All find an accent stored as its own character', async ({ page }) => {
  const frame = await newSheet(page)
  await api(
    frame,
    `api.getActiveWorkbook().getActiveSheet().getRange('A1:A3')
       .setValues([['Cafe\\u0301 noir'], ['caf\\u00e9'], ['cafe']])`,
  )
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.press('Control+h')
  const find = frame.locator('.find-replace-panel')
  await find.locator('[data-command="find.query"]').fill('caf\u00e9')
  await find.getByRole('button', { name: 'Find All' }).click()
  await expect(find.locator('.fr-results tbody tr')).toHaveCount(2)
  await find.locator('[data-command="find.replace-with"]').fill('tea')
  await find.getByRole('button', { name: 'Replace All' }).click()
  await expect
    .poll(() =>
      api(
        frame,
        `return api.getActiveWorkbook().getActiveSheet().getRange('A1:A3').getValues().flat()`,
      ),
    )
    .toEqual(['tea noir', 'tea', 'cafe'])
})

test('a sheet renamed quickly at its tab is not left in a drag', async ({ page }) => {
  const frame = await newSheet(page)
  // Univer's long press is half a second: this one, set at the same presses, ends after it
  const longPresses = await frame.locator('body').evaluateHandle(() => {
    const ended = { count: 0 }
    addEventListener('pointerdown', () => setTimeout(() => ended.count++, 700), true)
    return ended
  })
  const tab = frame.locator('[data-u-comp="slide-tab-bar"] [data-u-comp="slide-tab-item"]')
  await tab.dblclick()
  await expect(tab.locator('span[contenteditable="true"]')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('Costs')
  await page.keyboard.press('Enter')
  await expect
    .poll(() => api(frame, 'return api.getActiveWorkbook().getActiveSheet().getSheetName()'))
    .toBe('Costs')
  await expect.poll(() => longPresses.evaluate(({ count }) => count)).toBe(2)
  await expect(tab).toHaveText('Costs')
  await expect(tab).not.toHaveCSS('position', 'fixed')
})

test('selected numbers show Average, Count and Sum in the status bar', async ({ page }) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [[1], [2], [3]])
  await select(frame, 'A1:A3')
  for (const text of ['Average: 2', 'Count: 3', 'Sum: 6'])
    await expect(frame.getByText(text, { exact: true })).toBeVisible()
})

test('Tab-separated numbers pasted from plain text reopen as numbers', async ({
  page,
  browserName,
}, info) => {
  test.skip(browserName === 'webkit', "Linux WebKit's clipboard cannot be read")
  await allowClipboard(page.context())
  const frame = await newSheet(page)
  await select(frame, 'B2')
  await expect.poll(() => selection(frame)).toBe('B2')
  await page.evaluate(() => navigator.clipboard.writeText('42\t12%\n007\t10'))
  await frame.locator('[data-command="ribbon.paste"]').first().click()
  const numbers = (frame: FrameLocator) =>
    api(frame, `${SHEET}; return sheet.getRange('B2:C3').getRawValues().flat()`)
  const expected = [42, 0.12, 7, 10]
  await expect.poll(() => numbers(frame)).toEqual(expected)
  const saved = await saveDownload(page, info, 'numbers.xlsx')
  const again = await openSheet(page, saved.path)
  await expect.poll(() => numbers(again)).toEqual(expected)
})

test('Paste says that the browser refuses the clipboard, and pastes nothing', async ({
  page,
  context,
}) => {
  // Copy may write: a refused Copy says the same words
  await allowClipboard(context)
  const frame = await newSheet(page)
  const sheet = 'const sheet = api.getActiveWorkbook().getActiveSheet()'
  await api(frame, `${sheet}; sheet.getRange('A1').setValue('older')`)
  await select(frame, 'A1')
  await frame.locator('[data-command="ribbon.copy"]').first().click()
  await select(frame, 'B2')
  await frame.locator('body').evaluate(() => {
    navigator.clipboard.read = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await frame.locator('[data-command="ribbon.paste"]').first().click()
  await expect(frame.getByText('Please allow GladOffice to access your clipboard.')).toBeVisible()
  expect(await api(frame, `${sheet}; return sheet.getRange('B2').getValue() ?? ''`)).toBe('')
})
