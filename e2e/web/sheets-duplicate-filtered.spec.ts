// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { editor, fallbackFileApis, openFile, saveDownload } from './helpers'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PART = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

/// A filtered sheet as Excel and openpyxl save it: an autoFilter plus the
/// hidden sheet-scoped _xlnm._FilterDatabase, and a print area.
async function filteredWorkbook(): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="/xl/workbook.xml" ContentType="${PART}.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${PART}.worksheet+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="${PART}.worksheet+xml"/>` +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${MAIN}" xmlns:r="${REL}">` +
      '<sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets>' +
      `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Data'!$A$1:$B$4</definedName>` +
      `<definedName name="_xlnm.Print_Area" localSheetId="0">'Data'!$A$1:$B$4</definedName></definedNames>` +
      '</workbook>',
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
  )
  const rows = [
    ['Name', 'Qty'],
    ['a', 3],
    ['b', 6],
    ['c', 9],
  ]
    .map(
      ([name, qty], index) =>
        `<row r="${index + 1}"><c r="A${index + 1}" t="inlineStr"><is><t>${name}</t></is></c>` +
        (typeof qty === 'number'
          ? `<c r="B${index + 1}"><v>${qty}</v></c>`
          : `<c r="B${index + 1}" t="inlineStr"><is><t>${qty}</t></is></c>`) +
        '</row>',
    )
    .join('')
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}">` +
      `<sheetData>${rows}</sheetData><autoFilter ref="A1:B4"/></worksheet>`,
  )
  zip.file(
    'xl/worksheets/sheet2.xml',
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}"><sheetData/></worksheet>`,
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

async function sheetNames(page: Page): Promise<string[]> {
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  return frame.locator('body').evaluate(() =>
    (window as any).__gladofficeDebug.univerAPI
      .getActiveWorkbook()
      .getSheets()
      .map((sheet: any) => sheet.getSheetName() as string),
  )
}

test('duplicates a filtered sheet with its own _FilterDatabase and print area', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('filtered.xlsx')
  await writeFile(path, await filteredWorkbook())
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, path)
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await frame.locator('body').evaluate(async () => {
    const { univerAPI } = (window as any).__gladofficeDebug
    const workbook = univerAPI.getActiveWorkbook()
    const data = workbook.getSheets().find((sheet: any) => sheet.getSheetName() === 'Data')
    await univerAPI.executeCommand('sheet.command.copy-sheet', {
      unitId: workbook.getId(),
      subUnitId: data.getSheetId(),
    })
  })
  // a copy asked for while the workbook loads is made once it has (spreadsheet.md)
  await expect.poll(() => sheetNames(page)).toHaveLength(3)
  const names = await sheetNames(page)
  await expect(frame.getByText(/sheet-scoped defined names/)).toHaveCount(0)
  const copyName = names[1] as string
  const saved = await saveDownload(page, testInfo, 'filtered-duplicated.xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  const workbook = await zip.file('xl/workbook.xml')!.async('string')
  const quoted = `'${copyName.replaceAll("'", "''")}'`
  expect(workbook).toContain(
    `<definedName name="_xlnm._FilterDatabase" localSheetId="1" hidden="1">${quoted}!$A$1:$B$4</definedName>`,
  )
  expect(workbook).toContain(
    `<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Data'!$A$1:$B$4</definedName>`,
  )
  expect(workbook).toContain(
    `<definedName name="_xlnm.Print_Area" localSheetId="1">${quoted}!$A$1:$B$4</definedName>`,
  )
  const rels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string')
  const relId = new RegExp(
    `<sheet name="${copyName.replace(/[()]/g, '\\$&')}"[^>]*r:id="([^"]+)"`,
  ).exec(workbook)?.[1]
  const target = new RegExp(`Id="${relId}"[^>]*Target="([^"]+)"`).exec(rels)?.[1]
  const copy = await zip.file(`xl/${target}`)!.async('string')
  expect(copy).toContain('<autoFilter ref="A1:B4"/>')
})

// docs/spec/editors/spreadsheet.md, Limits
test('a duplicated sheet with a 25-character name saves and opens again', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('long-name.xlsx')
  await writeFile(path, await filteredWorkbook())
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, path)
  expect(await sheetNames(page)).toEqual(['Data', 'Other'])
  const frame = await editor(page, 'sheets')
  await frame.locator('body').evaluate(async () => {
    const { univerAPI } = (window as any).__gladofficeDebug
    const workbook = univerAPI.getActiveWorkbook()
    const target = { unitId: workbook.getId(), subUnitId: workbook.getSheets()[0].getSheetId() }
    const name = 'Regional Sales by Quarter'
    await univerAPI.executeCommand('sheet.command.set-worksheet-name', { ...target, name })
    await univerAPI.executeCommand('sheet.command.copy-sheet', target)
  })
  await expect.poll(() => sheetNames(page)).toHaveLength(3)
  const names = await sheetNames(page)
  expect(names[0]).toBe('Regional Sales by Quarter')
  expect(names[1].length).toBeLessThanOrEqual(31)
  const saved = await saveDownload(page, testInfo, 'long-name-saved.xlsx')
  await openFile(page, saved.path)
  await expect.poll(() => sheetNames(page)).toEqual(names)
})
