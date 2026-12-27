// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

test('refuses native chart-sheet writes and duplication before the model changes', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, resolve(repoRoot, 'apps/sheets/tests/fixtures/chart-sheet.xlsx'))
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  // the end of loading writes its own message over the refusal
  await expect(frame.getByText('Workbook fully loaded', { exact: false })).toBeVisible()
  const before = await frame.locator('body').evaluate(async () => {
    const { univerAPI } = (window as any).__gladofficeDebug
    const workbook = univerAPI.getActiveWorkbook()
    const chart = workbook.getSheets().find((sheet: any) => sheet.getSheetName() === 'Chart1')
    workbook.setActiveSheet(chart)
    const target = { unitId: workbook.getId(), subUnitId: chart.getSheetId() }
    await univerAPI.executeCommand('sheet.command.set-range-values', {
      ...target,
      range: { startRow: 0, endRow: 0, startColumn: 1, endColumn: 1 },
      value: { v: 777 },
    })
    await univerAPI.executeCommand('sheet.mutation.set-range-values', {
      ...target,
      cellValue: { 0: { 1: { s: { bl: 1 } } } },
    })
    await univerAPI.executeCommand('sheet.command.copy-sheet', target)
    return {
      value: chart.getRange('B1').getValue(),
      style: chart.getRange('B1').getCellData()?.s,
      names: workbook.getSheets().map((sheet: any) => sheet.getSheetName()),
    }
  })
  expect(before.value).toBeFalsy()
  expect(before.style).toBeFalsy()
  expect(before.names).toEqual(['Chart1', 'Data'])
  await expect(
    frame.getByText('Chart sheets cannot be duplicated. Duplicate the source worksheet instead.'),
  ).toBeVisible()
  await frame.locator('body').evaluate(() => {
    const workbook = (window as any).__gladofficeDebug.univerAPI.getActiveWorkbook()
    const data = workbook.getSheets().find((sheet: any) => sheet.getSheetName() === 'Data')
    workbook.setActiveSheet(data)
    data.getRange('A1').setValue(11)
  })
  const saved = await saveDownload(page, testInfo, 'chart-preserved.xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  expect(await zip.file('xl/worksheets/sheet1.xml')!.async('string')).toContain('<v>11</v>')
  expect(zip.file('xl/chartsheets/_rels/sheet1.xml.rels')).not.toBeNull()
  expect(zip.file('xl/charts/chart1.xml')).not.toBeNull()
})
