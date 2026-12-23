// SPDX-License-Identifier: Apache-2.0
// Home › Paste Special in a real browser: Univer's clipboard needs the rendered grid. The
// source is copied with the ribbon's Copy (data-command="ribbon.copy"); each variant then
// runs the Univer command the ribbon maps it to (apps/sheets/tests/ribbon-paste.test.ts).
import { expect, test, type FrameLocator } from '@playwright/test'
import { allowClipboard, clipboardTestOptions } from './helpers'
import { api, newSheet, select } from './sheets-nightly-helpers'

test.use(clipboardTestOptions)
// each test pastes from the system clipboard, which Playwright's Linux WebKit never lets a
// page read (NotAllowedError even inside a click handler; Chromium and Firefox read it)
test.skip(({ browserName }) => browserName === 'webkit', "Linux WebKit's clipboard cannot be read")

const sheet = 'const sheet = api.getActiveWorkbook().getActiveSheet()'
const cell = (frame: FrameLocator, a1: string) =>
  api<{ v?: unknown; f?: string; bold: number; border: boolean }>(
    frame,
    `${sheet}; const r = sheet.getRange('${a1}'); const s = r.getCellStyleData() ?? {};
     return { v: r.getValue(), f: r.getFormula(), bold: s.bl ?? 0, border: Boolean(s.bd && s.bd.b) }`,
  )
const width = (frame: FrameLocator, column: number) =>
  api<number>(frame, `${sheet}; return sheet.getColumnWidth(${column})`)

/** A1 = 2 (bold, bottom border), B1 = =A1*3, column A 160 px wide; A1:B1 copied. */
async function copied(page: Parameters<typeof newSheet>[0]) {
  await allowClipboard(page.context())
  const frame = await newSheet(page)
  await api(
    frame,
    `${sheet}; sheet.getRange('A1:B1').setValues([[2, '=A1*3']]); sheet.getRange('A1').setFontWeight('bold');
     sheet.getRange('A1').setBorder('bottom', 1); sheet.setColumnWidth(0, 160)`,
  )
  // copy once B1 is calculated, so its value goes on the clipboard
  await expect.poll(async () => (await cell(frame, 'B1')).v).toBe(6)
  await select(frame, 'A1:B1')
  // the copy reaches the system clipboard asynchronously, and the pastes read it from there
  await page.evaluate(() => navigator.clipboard.writeText('before'))
  await frame.locator('[data-command="ribbon.copy"]').first().click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).not.toBe('before')
  await select(frame, 'D3')
  return frame
}
const pasteSpecial = (frame: FrameLocator, univerId: string) =>
  api(frame, `return api.executeCommand('${univerId}')`)

test('Sheets Paste Special values pastes computed values without formats', async ({ page }) => {
  const frame = await copied(page)
  await pasteSpecial(frame, 'sheet.command.paste-value')
  await expect.poll(() => cell(frame, 'E3')).toMatchObject({ v: 6, f: '' })
  expect(await cell(frame, 'D3')).toMatchObject({ v: 2, bold: 0 })
})

test('Sheets Paste Special formulas shifts the formula and leaves formats', async ({ page }) => {
  const frame = await copied(page)
  await pasteSpecial(frame, 'sheet.command.paste-formula')
  await expect.poll(async () => (await cell(frame, 'E3')).f).toBe('=D3*3')
  expect((await cell(frame, 'D3')).bold).toBe(0)
})

test('Sheets Paste Special formats copies the format and no values', async ({ page }) => {
  const frame = await copied(page)
  await pasteSpecial(frame, 'sheet.command.paste-format')
  await expect.poll(async () => (await cell(frame, 'D3')).bold).toBe(1)
  expect((await cell(frame, 'D3')).v ?? null).toBeNull()
})

test("Sheets Paste Special formats keeps the target's formula", async ({ page }) => {
  const frame = await copied(page)
  await api(
    frame,
    `${sheet}; sheet.getRange('B3').setValue(4); sheet.getRange('D3').setValue('=B3*2')`,
  )
  await expect.poll(async () => (await cell(frame, 'D3')).v).toBe(8)
  await pasteSpecial(frame, 'sheet.command.paste-format')
  await expect.poll(async () => (await cell(frame, 'D3')).bold).toBe(1)
  expect(await cell(frame, 'D3')).toMatchObject({ v: 8, f: '=B3*2' })
  await api(frame, `${sheet}; sheet.getRange('B3').setValue(5)`)
  await expect.poll(async () => (await cell(frame, 'D3')).v).toBe(10)
  await api(frame, 'return api.undo()')
  await api(frame, 'return api.undo()')
  await expect.poll(async () => (await cell(frame, 'D3')).bold).toBe(0)
  expect((await cell(frame, 'D3')).f).toBe('=B3*2')
})

test("the paste options popup's Format keeps the target's formula", async ({ page }) => {
  const frame = await copied(page)
  await api(
    frame,
    `${sheet}; sheet.getRange('B3').setValue(4); sheet.getRange('D3').setValue('=B3*2')`,
  )
  await expect.poll(async () => (await cell(frame, 'D3')).v).toBe(8)
  // the ribbon's Paste (ribbon-actions.ts)
  await api(frame, `return api.executeCommand('univer.command.paste', { value: 'default-paste' })`)
  await expect.poll(async () => (await cell(frame, 'D3')).v).toBe(2)
  // the popup's choice rolls the paste back and pastes again (sheet.command.optional-paste)
  await api(
    frame,
    `return api.executeCommand('sheet.command.optional-paste', { type: 'SPECIAL_PASTE_FORMAT' })`,
  )
  await expect.poll(async () => (await cell(frame, 'D3')).bold).toBe(1)
  expect(await cell(frame, 'D3')).toMatchObject({ v: 8, f: '=B3*2' })
  await api(frame, `${sheet}; sheet.getRange('B3').setValue(5)`)
  await expect.poll(async () => (await cell(frame, 'D3')).v).toBe(10)
})

test('Sheets Paste Special column widths copies the width only', async ({ page }) => {
  const frame = await copied(page)
  await pasteSpecial(frame, 'sheet.command.paste-col-width')
  await expect.poll(() => width(frame, 3)).toBe(160)
  expect((await cell(frame, 'D3')).v ?? null).toBeNull()
})

test('Sheets Paste Special all except borders keeps values and bold, drops the border', async ({
  page,
}) => {
  const frame = await copied(page)
  await pasteSpecial(frame, 'sheet.command.paste-besides-border')
  await expect.poll(() => cell(frame, 'D3')).toMatchObject({ v: 2, bold: 1, border: false })
})

test('Sheets ribbon Paste after Copy pastes values, formulas and formats', async ({ page }) => {
  const frame = await copied(page)
  await frame.locator('[data-command="ribbon.paste"]').first().click()
  await expect.poll(() => cell(frame, 'D3')).toMatchObject({ v: 2, bold: 1, border: true })
  await expect.poll(async () => (await cell(frame, 'E3')).f).toBe('=D3*3')
})
