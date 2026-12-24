// SPDX-License-Identifier: Apache-2.0
// .gladsheet in Sheets (docs/spec/gladsheet.md, Sheets editor; acceptance "Sheets and shell"):
// a workbook saved as .gladsheet reopens on the saved file, a .gladsheet opens and saves with
// the row ids it opened with, and a merged one opens with the review notice.
import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import {
  checkGladsheet,
  gladsheetToXlsx,
  isGladsheetZip,
  packGladsheet,
  unpackGladsheet,
} from '@gladoffice/gladsheet'
import {
  closeActive,
  fallbackFileApis,
  fileMenuItem,
  menuEntries,
  saveDownload,
  SAVE_ITEM,
} from './helpers'
import { cell, keepNotices, openSheet } from './sheets-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await keepNotices(page)
  await page.goto('/')
})

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
/** the one sheet's path and text */
function sheetOf(bytes: Uint8Array) {
  const files = unpackGladsheet(bytes)
  const path = [...files.keys()].find((name) => /^sheets\/[^/]+\.gst$/.test(name))!
  return {
    files,
    path,
    sid: path.slice('sheets/'.length, -'.gst'.length),
    text: decode(files.get(path)!),
  }
}
/** the row ids of a sheet's text, in order (`row <id>`) */
const rowIds = (text: string) => [...text.matchAll(/^row (\S+)/gm)].map((match) => match[1]!)

async function editA1(page: Page, frame: FrameLocator, value: string) {
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type(value)
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(frame, 'A1')).toBe(value)
}

/** a CSV saved as .gladsheet: a copy, the tab keeps its CSV (docs/spec/shell.md, Save as type) */
async function savedAsGladsheet(page: Page, info: TestInfo) {
  const path = info.outputPath('Values.csv')
  await writeFile(path, 'name,count\nold,2\nnew,3\n')
  await openSheet(page, path)
  const saved = await saveDownload(page, info, 'Values.gladsheet', 'gladsheet')
  expect(saved.download.suggestedFilename()).toBe('Values.gladsheet')
  return saved
}

test('Save As .gladsheet writes a copy that opens on its own', async ({ page }, info) => {
  const saved = await savedAsGladsheet(page, info)
  expect(isGladsheetZip(saved.bytes)).toBe(true)
  expect(checkGladsheet(unpackGladsheet(saved.bytes))).toEqual([])
  // the Excel package it holds has the workbook's values
  expect(gladsheetToXlsx(unpackGladsheet(saved.bytes)).byteLength).toBeGreaterThan(0)
  expect(sheetOf(saved.bytes).text).toContain('old')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Values.csv')
  const reopened = await openSheet(page, saved.path)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Values.gladsheet')
  await expect.poll(() => cell(reopened, 'A2')).toBe('old')
})

test('the Save as type chooser lists .gladsheet, and its folder where folders can be written', async ({
  page,
}, info) => {
  const path = info.outputPath('Book.csv')
  await writeFile(path, 'a,b\n1,2\n')
  await openSheet(page, path)
  await fileMenuItem(page, /^Save As…/)
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).toBeVisible()
  const folders = (await page.evaluate(() => 'showDirectoryPicker' in window))
    ? ['GladOffice Spreadsheet Folder (.gladsheet)']
    : []
  const labels = async () => (await menuEntries(chooser)).map((entry) => entry.label)
  await expect.poll(labels).toContain('GladOffice Spreadsheet (.gladsheet)')
  const listed = await labels()
  const at = listed.indexOf('GladOffice Spreadsheet (.gladsheet)')
  expect(listed.slice(at + 1, at + 1 + folders.length)).toEqual(folders)
  if (!folders.length) expect(listed).not.toContain('GladOffice Spreadsheet Folder (.gladsheet)')
  await chooser.getByRole('button', { name: 'Cancel' }).click()
  await expect(chooser).toBeHidden()
})

test('a .gladsheet opens in Sheets and saving it carries the row ids of the opened file', async ({
  page,
}, info) => {
  const first = await savedAsGladsheet(page, info)
  await closeActive(page)
  const frame = await openSheet(page, first.path)
  await expect.poll(() => cell(frame, 'A2')).toBe('old')
  await editA1(page, frame, 'edited')
  const download = page.waitForEvent('download')
  await fileMenuItem(page, SAVE_ITEM)
  const again = await download
  expect(again.suggestedFilename()).toBe('Values.gladsheet')
  const path = info.outputPath('Values-again.gladsheet')
  await again.saveAs(path)
  const before = sheetOf(first.bytes)
  const after = sheetOf(new Uint8Array(await readFile(path)))
  // the same sheet and row ids; the edit is one changed line
  expect(after.path).toBe(before.path)
  expect(rowIds(after.text)).toEqual(rowIds(before.text))
  const lines = (text: string) => text.split('\n')
  const changed = lines(after.text).filter((line) => !lines(before.text).includes(line))
  expect(changed).toHaveLength(1)
  expect(changed[0]).toContain('edited')
})

test('opening a merged .gladsheet shows the review notice', async ({ page }, info) => {
  // two editor opens and a save: in WebKit at load 35-40 that reached the 180 s default
  test.slow()
  const saved = await savedAsGladsheet(page, info)
  await closeActive(page)
  // two branches each inserted rows of the sheet: two move marks (gladsheet.md, Layout marks)
  const { files, sid, text } = sheetOf(saved.bytes)
  const [, second, third] = rowIds(text)
  files.set(
    `marks/${sid}/aaaaaa.txt`,
    new TextEncoder().encode(`move after start\nrows ${second}\n`),
  )
  files.set(
    `marks/${sid}/bbbbbb.txt`,
    new TextEncoder().encode(`move after start\nrows ${third}\n`),
  )
  expect(checkGladsheet(files).some((issue) => issue.severity === 'review')).toBe(true)
  const path = info.outputPath('Merged.gladsheet')
  await writeFile(path, packGladsheet(files))
  const frame = await openSheet(page, path)
  await expect(frame.locator('.app-toast')).toContainText(
    'This workbook was merged in git. Check these rows and formulas:',
  )
  await expect(frame.locator('.app-toast')).toContainText('marks them as reviewed')
  // saving marks them as reviewed: the saved file has no review issue
  await editA1(page, frame, 'checked')
  const download = page.waitForEvent('download')
  await fileMenuItem(page, SAVE_ITEM)
  const reviewed = info.outputPath('Merged-reviewed.gladsheet')
  await (await download).saveAs(reviewed)
  const issues = checkGladsheet(unpackGladsheet(new Uint8Array(await readFile(reviewed))))
  expect(issues.filter((issue) => issue.severity !== 'warning')).toEqual([])
})
