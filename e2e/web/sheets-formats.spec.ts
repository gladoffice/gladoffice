// SPDX-License-Identifier: Apache-2.0
// Spreadsheet formats beyond xlsx (docs/spec/architecture.md, File formats): xlsm keeps
// its macros; xls and ods open as converted workbooks that save as xlsx. On a build with
// the office converter xls and ods go through it and stay themselves, so xlsx is chosen
// in Save As (sheets-converter.spec.ts). csv and tsv save back as text, so xlsx is
// chosen in Save As too.
import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import {
  closeActive,
  dropFile,
  converterManifest,
  editor,
  fallbackFileApis,
  repoRoot,
  saveDownload,
} from './helpers'
import { cell, openSheet, rowCount } from './sheets-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

for (const format of ['xls', 'ods'] as const) {
  test(`${format} opens as a converted workbook that saves as xlsx`, async ({ page }, testInfo) => {
    const frame = await openSheet(
      page,
      resolve(repoRoot, `fixtures/generated/legacy-workbook.${format}`),
    )
    await expect.poll(() => cell(frame, 'A1')).toBe('Old')
    await expect.poll(() => cell(frame, 'B1')).toBe(10)
    // with the converter the workbook is the file itself: xlsx is another format
    const converter = !!(await converterManifest(page))
    const saved = await saveDownload(
      page,
      testInfo,
      `converted-${format}.xlsx`,
      converter ? 'xlsx' : undefined,
    )
    expect(saved.download.suggestedFilename()).toBe('legacy-workbook.xlsx')
    const zip = await JSZip.loadAsync(saved.bytes)
    // inline (calamine) or shared (the office converter)
    const text = await Promise.all(
      ['xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml'].map(
        (name) => zip.file(name)?.async('string') ?? '',
      ),
    )
    expect(text.join('')).toContain('Old')
  })
}

test('CSV charset ties follow the UI language when opening a file', async ({ page }) => {
  test.slow() // the dev server compiles each language on its first open
  for (const [language, lang, hex, header, place] of [
    ['日本語', 'ja-JP', '93738e732c906c8cfb0a938c8b9e2c33370a', '都市', '東京'],
    ['简体中文', 'zh-CN', 'b3c7cad02cc8cbbfda0ab1b1bea92c33370a', '城市', '北京'],
    ['繁體中文', 'zh-TW', 'b8eaaec62ca448a4660abb4fa55f2c33370a', '資料', '臺北'],
  ] as const) {
    await page.locator('#language-button').click()
    await page.getByRole('menuitemradio', { name: language, exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await dropFile(page, `${language}.csv`, Buffer.from(hex, 'hex'), 'text/csv')
    await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
      timeout: 120_000,
    })
    const frame = await editor(page, 'sheets')
    await expect.poll(() => cell(frame, 'A1')).toBe(header)
    await expect.poll(() => cell(frame, 'A2')).toBe(place)
    await expect.poll(() => cell(frame, 'B2')).toBe(37)
  }
})

test('csv and tsv open as workbooks', async ({ page }, testInfo) => {
  for (const [name, text] of [
    ['prices.csv', 'Item,Price\nApples,3\nPears,4.5\n'],
    ['prices.tsv', 'Item\tPrice\nApples\t3\n'],
  ] as const) {
    const path = testInfo.outputPath(name)
    await writeFile(path, text)
    const frame = await openSheet(page, path)
    await expect.poll(() => cell(frame, 'A2')).toBe('Apples')
    await expect.poll(() => cell(frame, 'B2')).toBe(3)
    const saved = await saveDownload(page, testInfo, name.replace(/\.\w+$/, '.xlsx'), 'xlsx')
    expect(saved.download.suggestedFilename()).toBe(name.replace(/\.\w+$/, '.xlsx'))
    await closeActive(page)
  }
})

test('a CSV longer than a sheet opens its first 1,048,576 rows and says so', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  // The notice is a toast that fades after a few seconds, and opening this file can take
  // longer than that on a loaded machine: record every error toast the editor frame shows
  // from the moment it loads (init scripts run in every frame, the editor's included), then
  // check the record and the durable status line (a CSV of values streams; no preload).
  await page.addInitScript(() => {
    const seen: string[] = []
    ;(window.top as Window & { __errorToasts?: string[] }).__errorToasts ??= seen
    new MutationObserver(() => {
      const record = (window.top as Window & { __errorToasts?: string[] }).__errorToasts!
      for (const toast of document.querySelectorAll('.app-toast.error')) {
        const text = toast.textContent?.trim() ?? ''
        if (text && !record.includes(text)) record.push(text)
      }
    }).observe(document, { childList: true, subtree: true, characterData: true })
  })
  const path = testInfo.outputPath('long.csv')
  await writeFile(path, '1\n'.repeat(1_048_576 + 5))
  const frame = await openSheet(page, path)
  // the record, and any error toast still shown in a frame (Firefox gives the record nothing
  // from a frame its init scripts do not reach)
  const errorToasts = async () => {
    const shown = await Promise.all(
      page
        .frames()
        .map((f) =>
          f
            .evaluate(() =>
              [...document.querySelectorAll('.app-toast.error')].map((t) => t.textContent ?? ''),
            )
            .catch(() => []),
        ),
    )
    const record = await page.evaluate(
      () => (window as Window & { __errorToasts?: string[] }).__errorToasts ?? [],
    )
    return [...record, ...shown.flat()].join('\n')
  }
  await expect.poll(errorToasts).toContain('Only part of this file was opened')
  await expect(frame.locator('.status-msg')).toContainText('1,048,576 rows available')
  expect(await rowCount(frame)).toBeGreaterThanOrEqual(1_048_576)
  await expect.poll(() => cell(frame, 'A1')).toBe(1)
})

test('xlsm opens and keeps its macros on save', async ({ page }, testInfo) => {
  await openSheet(
    page,
    resolve(repoRoot, 'apps/sheets/fixtures/generated/compatibility-macro.xlsm'),
  )
  const saved = await saveDownload(page, testInfo, 'macros.xlsm')
  expect(saved.download.suggestedFilename()).toBe('compatibility-macro.xlsm')
  const zip = await JSZip.loadAsync(saved.bytes)
  expect(zip.file('xl/vbaProject.bin')).not.toBeNull()
})
