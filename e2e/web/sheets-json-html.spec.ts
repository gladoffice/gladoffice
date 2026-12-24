// SPDX-License-Identifier: Apache-2.0
// Sheets: JSON and HTML (docs/spec/conversions.md, 6): a JSON list opens in Sheets
// through Open with and saves back as JSON; a workbook exports as one HTML page.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { dropFile, editor, fallbackFileApis, fileMenuItem, SAVE_ITEM } from './helpers'
import { cell, openSheet } from './sheets-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** The file `action` downloads, saved under the test's output folder. */
async function downloaded(page: Page, info: TestInfo, action: () => Promise<unknown>) {
  const next = page.waitForEvent('download')
  await action()
  const download = await next
  const path = info.outputPath(`saved-${download.suggestedFilename()}`)
  await download.saveAs(path)
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Saving…/)
  return { name: download.suggestedFilename(), text: await readFile(path, 'utf8') }
}

test('a JSON list opens in Sheets through Open with and saves back as JSON', async ({
  page,
}, info) => {
  const people = [
    { name: 'Ada', born: 1815 },
    { name: 'Grace', born: 1906, navy: true },
  ]
  await dropFile(page, 'People.json', Buffer.from(JSON.stringify(people)), 'application/json')
  // Code & Text stays the default for JSON
  const code = await editor(page, 'code')
  await code.locator('.gladoffice-file-menu-trigger').click()
  await code.getByRole('menuitem', { name: 'Open with' }).click()
  await code.getByRole('menuitemcheckbox', { name: 'Spreadsheet' }).click()
  const sheets = await editor(page, 'sheets')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect.poll(() => cell(sheets, 'A1')).toBe('name')
  await expect.poll(() => cell(sheets, 'B2')).toBe(1815)
  // the CSV path holds a boolean as the text TRUE; Save writes it as a boolean again (below)
  await expect.poll(() => cell(sheets, 'C3')).toBe('TRUE')

  await sheets.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type('label')
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(sheets, 'A1')).toBe('label')
  const saved = await downloaded(page, info, () => fileMenuItem(page, SAVE_ITEM))
  expect(saved.name).toBe('People.json')
  expect(saved.text.startsWith('[')).toBe(true)
  expect(JSON.parse(saved.text)).toEqual([
    { label: 'Ada', born: 1815 },
    { label: 'Grace', born: 1906, navy: true },
  ])
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('People.json')
})

test('JSON that is not a table does not open in Sheets', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('gladoffice.shell.openWith:json', 'sheets'))
  await dropFile(page, 'Settings.json', Buffer.from('{"theme":"dark"}'), 'application/json')
  await expect(page.locator('.editor-panel:not([hidden])')).toContainText(
    'This JSON is not a table.',
  )
})

test('a workbook exports as an HTML page', async ({ page }, info) => {
  const path = info.outputPath('Values.csv')
  await writeFile(path, 'name,count\n<b>,2\n')
  const frame = await openSheet(page, path)
  await frame.locator('.gladoffice-file-menu-trigger').click()
  const exported = await downloaded(page, info, () =>
    frame.getByRole('menuitem', { name: /^Export HTML/ }).click(),
  )
  expect(exported.name).toBe('Values.html')
  expect(exported.text).toMatch(/^<!doctype html>/)
  expect(exported.text).toContain('<h2>Values</h2>')
  expect(exported.text.match(/<table/g)).toHaveLength(1)
  expect(exported.text).toContain('&lt;b&gt;')
  expect(exported.text).not.toMatch(/<script|https?:|url\(/i)
  // the tab still edits the CSV
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Values.csv')
})
