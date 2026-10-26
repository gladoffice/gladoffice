// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { fallbackFileApis, fileMenuItem, closeActive } from './helpers'
import { cell, openSheet } from './sheets-helpers'

async function openText(page: Page, info: TestInfo, format: 'csv' | 'tsv') {
  const path = info.outputPath(`Values.${format}`)
  await writeFile(path, format === 'csv' ? 'name,count\nold,2\n' : 'name\tcount\nold\t2\n')
  return openSheet(page, path)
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
  for (const format of ['csv', 'tsv'] as const) {
    const frame = await openText(page, info, format)
    await editA1(page, frame, 'edited')
    const saved = await downloadBytes(page, info, () => fileMenuItem(page, /^Save(?! As)/))
    expect(saved.name).toBe(`Values.${format}`)
    expect([...saved.bytes.subarray(0, 3)]).toEqual([239, 187, 191])
    expect(saved.bytes.toString('utf8')).toBe(
      format === 'csv' ? '\ufeffedited,count\r\nold,2\r\n' : '\ufeffedited\tcount\r\nold\t2\r\n',
    )
    await expect(frame.getByRole('dialog')).toHaveCount(0)
    await closeActive(page)
    const reopened = await openSheet(page, saved.path)
    await expect.poll(() => cell(reopened, 'A1')).toBe('edited')
    await closeActive(page)
  }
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
  await fileMenuItem(page, /^Save(?! As)/)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(downloads).toBe(0)
  await fileMenuItem(page, /^Save(?! As)/)
  const saved = await downloadBytes(page, info, () =>
    dialog.getByRole('button', { name: 'Save as CSV', exact: true }).click(),
  )
  expect(saved.bytes.toString('utf8')).toBe('\ufeff3,count\r\nold,2\r\n')
})

test('CSV Save can switch to xlsx and remember keeping CSV', async ({ page }, info) => {
  const frame = await openText(page, info, 'csv')
  await editA1(page, frame, '=1+2')
  await fileMenuItem(page, /^Save(?! As)/)
  const dialog = frame.getByRole('dialog', { name: 'Save as CSV?' })
  const saved = await downloadBytes(page, info, () =>
    dialog.getByRole('button', { name: 'Save as .xlsx', exact: true }).click(),
  )
  expect(saved.name).toBe('Values.xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  expect(await zip.file('xl/worksheets/sheet1.xml')!.async('string')).toContain('<f>1+2</f>')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Values.xlsx')
  await closeActive(page)
  const csv = await openText(page, info, 'csv')
  await editA1(page, csv, '=1+2')
  await fileMenuItem(page, /^Save(?! As)/)
  const warning = csv.getByRole('dialog', { name: 'Save as CSV?' })
  await warning.getByRole('checkbox', { name: "Don't ask again" }).check()
  await downloadBytes(page, info, () =>
    warning.getByRole('button', { name: 'Save as CSV', exact: true }).click(),
  )
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('gladoffice-sheets-delimited-save-no-warning')),
    )
    .toBe('1')
  await csv.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type('another edit')
  await page.keyboard.press('Enter')
  await downloadBytes(page, info, () => fileMenuItem(page, /^Save(?! As)/))
  await expect(warning).toHaveCount(0)
})
