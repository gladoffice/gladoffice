// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { fallbackFileApis, fileMenuItem, closeActive, pickMenu, SAVE_ITEM } from './helpers'
import { cell, openSheet } from './sheets-helpers'
import { api, ribbonControl, select, selection } from './sheets-nightly-helpers'

async function openText(page: Page, info: TestInfo, format: 'csv' | 'tsv') {
  const path = info.outputPath(`Values.${format}`)
  await writeFile(path, format === 'csv' ? 'name,count\nold,2\n' : 'name\tcount\nold\t2\n')
  const frame = await openSheet(page, path)
  // the grid shows before the file's cells are in it
  await expect.poll(() => cell(frame, 'A1')).toBe('name')
  return frame
}

async function editA1(page: Page, frame: FrameLocator, value: string) {
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type(value)
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(frame, 'A1')).toBe(value.startsWith('=') ? 3 : value)
}

async function downloadBytes(page: Page, info: TestInfo, action: () => Promise<unknown>) {
  const next = page.waitForEvent('download')
  await action()
  const download = await next
  const path = info.outputPath(`saved-${download.suggestedFilename()}`)
  await download.saveAs(path)
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Saving…/)
  return { bytes: await readFile(path), name: download.suggestedFilename(), path }
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('CSV and TSV Save writes edited values without a warning', async ({ page }, info) => {
  // four editor opens: in WebKit at load 30-40 one takes 30-60 s, and the test reached the
  // TSV reopen at the 180 s default (Home left with no editor)
  test.slow()
  for (const format of ['csv', 'tsv'] as const) {
    const frame = await openText(page, info, format)
    await editA1(page, frame, 'edited')
    const saved = await downloadBytes(page, info, () => fileMenuItem(page, SAVE_ITEM))
    expect(saved.name).toBe(`Values.${format}`)
    // LF and no byte-order mark, as the file
    expect(saved.bytes.toString('utf8')).toBe(
      format === 'csv' ? 'edited,count\nold,2\n' : 'edited\tcount\nold\t2\n',
    )
    await expect(frame.getByRole('dialog')).toHaveCount(0)
    await closeActive(page)
    const reopened = await openSheet(page, saved.path)
    await expect.poll(() => cell(reopened, 'A1')).toBe('edited')
    await closeActive(page)
  }
})

// docs/spec/editors/spreadsheet.md, Typing while the file loads
test('a key pressed the moment a file opens is in the cell', async ({ page }, info) => {
  await page.addInitScript(() => {
    if (window === window.top) return
    const pressed = new MutationObserver((_, observer) => {
      const shell = document.querySelector('main.app-shell[aria-busy="false"]')
      const input = shell?.querySelector<HTMLElement>('#univer-container [contenteditable="true"]')
      if (!input) return
      observer.disconnect()
      input.focus()
      document.execCommand('insertText', false, '4')
      input.dataset.firstKey = 'pressed'
    })
    // Firefox runs this script in the frame's empty page alone, whose window the editor's
    // document then takes over
    addEventListener('DOMContentLoaded', () =>
      pressed.observe(document, {
        subtree: true,
        childList: true,
        attributeFilter: ['aria-busy'],
      }),
    )
  })
  const frame = await openText(page, info, 'csv')
  await expect(frame.locator('.status-msg')).toContainText(/Workbook fully loaded|rows available/)
  // the rows can be there before the window takes its first key
  await expect(frame.locator('[data-first-key]')).toBeAttached()
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(frame, 'A1')).toBe(42)
})

// docs/spec/editors/spreadsheet.md, Cell writes
test('a cell keeps its text and line breaks through Enter without typing, Ctrl+Enter and Replace All', async ({
  page,
}, info) => {
  const path = info.outputPath('Lines.csv')
  await writeFile(path, 'id,note\n007,"l1\nl2"\n')
  const frame = await openSheet(page, path)
  const editing = () => api<boolean>(frame, 'return api.getActiveWorkbook().isCellEditing()')
  const f2 = async () => {
    await frame.locator('#univer-container [contenteditable="true"]').first().focus()
    await page.keyboard.press('F2')
  }
  const formulaBar = () => frame.locator('[data-u-comp="formula-bar"] canvas').click()
  const closedUntouched = async (at: string, open: () => Promise<void>, below: string) => {
    await select(frame, at)
    const before = await cell(frame, at)
    await open()
    await expect.poll(editing).toBe(true)
    await page.keyboard.press('Enter')
    await expect.poll(editing).toBe(false)
    // Enter moves on once the entry is through
    await expect.poll(() => selection(frame)).toBe(below)
    expect(await cell(frame, at)).toBe(before)
  }
  // the grid shows before the file's cells are in it
  await expect.poll(() => cell(frame, 'B2')).toBe('l1\nl2')
  await closedUntouched('B2', f2, 'B3')
  await closedUntouched('A2', f2, 'A3')
  await closedUntouched('A2', formulaBar, 'A3')
  expect(await cell(frame, 'A2')).toBe('007')
  expect(await cell(frame, 'B2')).toBe('l1\nl2')
  await expect(page.locator('.tab[aria-selected="true"] .dirty-dot')).toBeHidden()

  await select(frame, 'A2:A3')
  await f2()
  await expect.poll(editing).toBe(true)
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect.poll(() => cell(frame, 'A3')).toBe('007')
  await expect.poll(editing).toBe(false)

  // Find searches only a selection of several cells, as in Excel
  await select(frame, 'A1')
  await (await ribbonControl(frame, 'ribbon.replace')).click()
  await frame.locator('[data-command="find.query"]').fill('l1')
  await frame.locator('[data-command="find.replace-with"]').fill('X1')
  const replaceAll = frame.getByRole('button', { name: 'Replace All', exact: true })
  await expect(replaceAll).toBeEnabled()
  await replaceAll.click()
  await expect.poll(() => cell(frame, 'B2')).toBe('X1\nl2')
  const saved = await downloadBytes(page, info, () => fileMenuItem(page, SAVE_ITEM))
  expect(saved.bytes.toString('utf8')).toBe('id,note\n007,"X1\nl2"\n007,\n')
})

test('CSV Save keeps the text of cells whose row was sorted or whose neighbour was deleted', async ({
  page,
}, info) => {
  const path = info.outputPath('Prices.csv')
  await writeFile(path, 'gone,2\n3.0,c\n1.50,a\n2.00,b\n')
  const frame = await openSheet(page, path)
  await expect.poll(() => cell(frame, 'A4')).toBe(2)
  await api(frame, 'api.getActiveWorkbook().getActiveSheet().deleteRow(0)')
  await select(frame, 'A1:B3')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Data', exact: true }).click()
  await (await ribbonControl(frame, 'ribbon.menu:appSort')).click()
  await frame.getByRole('option', { name: 'Sort A → Z' }).click()
  await expect.poll(() => cell(frame, 'A1')).toBe(1.5)
  const saved = await downloadBytes(page, info, () => fileMenuItem(page, SAVE_ITEM))
  expect(saved.bytes.toString('utf8')).toBe('1.50,a\n2.00,b\n3.0,c\n')
})

test('CSV Save keeps the separator, the quotes, the short rows and the encoding of the file', async ({
  page,
}, info) => {
  const path = info.outputPath('Orte.csv')
  const lines = ['"Stadt";"Land";"Straße"', '"Köln";"DE";"Große Straße"', '"Zürich"', '']
  await writeFile(path, lines.join('\n'), 'latin1')
  const frame = await openSheet(page, path)
  await expect.poll(() => cell(frame, 'A3')).toBe('Zürich')
  await editA1(page, frame, 'Ort')
  const saved = await downloadBytes(page, info, () => fileMenuItem(page, SAVE_ITEM))
  expect(saved.bytes.toString('latin1')).toBe(lines.join('\n').replace('Stadt', 'Ort'))
})

test('CSV Save warns, cancels and saves formula results', async ({ page }, info) => {
  const frame = await openText(page, info, 'csv')
  await editA1(page, frame, '=1+2')
  let downloads = 0
  page.on('download', () => downloads++)
  await frame.locator('#univer-container canvas').first().click()
  await page.keyboard.press('Control+s')
  const dialog = frame.getByRole('dialog', { name: 'Save as CSV?' })
  await expect(dialog).toContainText('Formula results are kept as values')
  await expect(dialog.getByRole('button', { name: 'Save as CSV', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(downloads).toBe(0)
  await expect(page.locator('.tab[aria-selected="true"] .dirty-dot')).toBeVisible()
  await fileMenuItem(page, SAVE_ITEM)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(downloads).toBe(0)
  await fileMenuItem(page, SAVE_ITEM)
  const saved = await downloadBytes(page, info, () =>
    dialog.getByRole('button', { name: 'Save as CSV', exact: true }).click(),
  )
  expect(saved.bytes.toString('utf8')).toBe('3,count\nold,2\n')
})

test('CSV Save can switch to xlsx and remember keeping CSV', async ({ page }, info) => {
  const frame = await openText(page, info, 'csv')
  await editA1(page, frame, '=1+2')
  await fileMenuItem(page, SAVE_ITEM)
  const dialog = frame.getByRole('dialog', { name: 'Save as CSV?' })
  const saved = await downloadBytes(page, info, () =>
    dialog.getByRole('button', { name: 'Save as .xlsx', exact: true }).click(),
  )
  expect(saved.name).toBe('Values.xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  expect(await zip.file('xl/worksheets/sheet1.xml')!.async('string')).toContain('<f>1+2</f>')
  // a copy: the tab keeps its CSV, still unsaved (docs/spec/shell.md, Save as type)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Values.csv')
  await closeActive(page)
  await page.locator('#close-dialog').getByRole('button', { name: 'Discard' }).click()
  // the tab closes a moment after Discard: opening before then took its editor's File › Open
  // in a panel that went away and waited out the test (GitHub's runner)
  await expect(page.locator('.tab')).toHaveCount(0)
  const csv = await openText(page, info, 'csv')
  await editA1(page, csv, '=1+2')
  await fileMenuItem(page, SAVE_ITEM)
  const warning = csv.getByRole('dialog', { name: 'Save as CSV?' })
  await warning.getByRole('checkbox', { name: "Don't ask again" }).check()
  await downloadBytes(page, info, () =>
    warning.getByRole('button', { name: 'Save as CSV', exact: true }).click(),
  )
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('gladoffice.sheets.delimitedSaveNoWarning')),
    )
    .toBe('1')
  await csv.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type('another edit')
  await page.keyboard.press('Enter')
  await downloadBytes(page, info, () => fileMenuItem(page, SAVE_ITEM))
  await expect(warning).toHaveCount(0)
})

/** a minimal workbook with two sheets, A1 holding each sheet's name */
async function twoSheets(info: TestInfo) {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>',
  )
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="First" sheetId="1" r:id="rId1"/><sheet name="Second" sheetId="2" r:id="rId2"/></sheets>' +
      '</workbook>',
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
      '</Relationships>',
  )
  for (const [index, name] of ['First', 'Second'].entries())
    zip.file(
      `xl/worksheets/sheet${index + 1}.xml`,
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        `<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${name}</t></is></c></row></sheetData>` +
        '</worksheet>',
    )
  const path = info.outputPath('Two sheets.xlsx')
  await writeFile(path, await zip.generateAsync({ type: 'nodebuffer' }))
  return path
}

// docs/spec/shell.md, Save as type › A workbook keeps its sheets (owner decision, 2026-11-13)
test('a Save As CSV writes a copy and the tab keeps both sheets and its xlsx', async ({
  page,
}, info) => {
  const frame = await openSheet(page, await twoSheets(info))
  const tab = page.locator('.tab[aria-selected="true"]')
  await expect(tab).toContainText('Two sheets.xlsx')
  await expect(frame.getByRole('tab', { name: 'Second', exact: true })).toBeVisible()
  await fileMenuItem(page, /^Save As…/)
  const chooser = page.locator('#save-format-dialog')
  await pickMenu(chooser, 'csv')
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  // two sheets: the loss warning asks first
  const warning = frame.getByRole('dialog', { name: 'Save as CSV?' })
  const copy = await downloadBytes(page, info, () =>
    warning.getByRole('button', { name: 'Save as CSV', exact: true }).click(),
  )
  expect(copy.name).toBe('Two sheets.csv')
  expect(copy.bytes.toString('utf8')).toBe('﻿First\r\n')
  // the same tab: still the xlsx with both sheets
  await page.waitForTimeout(500)
  await expect(tab).toContainText('Two sheets.xlsx')
  await expect(tab).not.toContainText('.csv')
  await expect(frame.getByRole('tab', { name: 'First', exact: true })).toBeVisible()
  await expect(frame.getByRole('tab', { name: 'Second', exact: true })).toBeVisible()
  // and a later Save writes the workbook as xlsx
  await editA1(page, frame, 'edited')
  const saved = await downloadBytes(page, info, () => fileMenuItem(page, SAVE_ITEM))
  expect(saved.name).toBe('Two sheets.xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  expect(zip.file('xl/worksheets/sheet2.xml')).not.toBeNull()
  await expect(tab).toContainText('Two sheets.xlsx')
})
