// SPDX-License-Identifier: Apache-2.0
// A CSV at Excel's row limit opens, saves an edit and reopens in time (docs/spec/editors.md,
// Large CSVs).
import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { expectBudget } from '../../tools/testing/perf-gate.mjs'
import { closeActive, fallbackFileApis, saveDownload } from './helpers'
import { cell, openSheet, rowCount } from './sheets-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

// Recording the editor's asset requests and DOM snapshots distorts this wall-time
// measurement. Keep the real file/UI path and both budgets, without trace capture
// (a worker option, so this test has its own file).
test.use({ trace: 'off' })

// editors/spreadsheet.md, Large CSVs: 1,048,576 rows produce a 190 MiB worksheet part.
test(
  'a 40 MB CSV edits saves and reopens within its time budget',
  { tag: '@perf' },
  async ({ page, browserName }, testInfo) => {
    // Firefox gets 3x every budget (owner decision, 2026-11-06): Playwright's Firefox runs
    // pages under its debugger, so WebAssembly runs without the optimizing compiler and the
    // engine's open_csv takes 15.3 s there against 3.2 s in the same Firefox without
    // Playwright (../tmp/perf-alpha/). The app is not slow in Firefox; the harness is.
    const scale = browserName === 'firefox' ? 3 : 1
    test.setTimeout(240_000 * scale)
    const TIME_BUDGET_MS = 25_000 * scale
    // the other reads, the first after reopening among them (the config's expect timeout)
    const READ_MS = 30_000 * scale
    const rows = 1_048_576
    const countries = ['AU","AUS","Australia', 'CN","CHN","China', 'FR","FRA","France']
    const lines: string[] = []
    for (let i = 0; i < rows; i++)
      lines.push(`"${16777216 + i * 256}","${16777471 + i * 256}","${countries[i % 3]}"`)
    const path = testInfo.outputPath('ip-to-country.csv')
    await writeFile(path, lines.join('\r\n'))
    lines.length = 0
    const started = Date.now()
    const frame = await openSheet(page, path)
    // waits, not budgets: the budgets below are checked on an idle machine or in CI only
    // (docs/testing/e2e.md, Timing in tests)
    await expect.poll(() => cell(frame, 'A1'), { timeout: 4 * TIME_BUDGET_MS }).toBe(16777216)
    await expect.poll(() => rowCount(frame), { timeout: READ_MS }).toBeGreaterThanOrEqual(rows)
    const elapsed = Date.now() - started
    testInfo.annotations.push({ type: 'open time', description: `${elapsed} ms` })
    // A startup budget miss must not hide a save or reopen regression.
    expectBudget(expect.soft, 'a 47 MB CSV opened, ms', elapsed, TIME_BUDGET_MS)
    // nothing was cut, so no notice
    await expect(frame.locator('.app-toast.error')).toHaveCount(0)
    // Type into the selected A1 cell through the real grid editor.
    await frame.locator('#univer-container [contenteditable="true"]').first().focus()
    await page.keyboard.type('large sheet edit')
    await page.keyboard.press('Enter')
    await expect.poll(() => cell(frame, 'A1'), { timeout: READ_MS }).toBe('large sheet edit')
    const saved = await saveDownload(page, testInfo, 'ip-to-country.xlsx', 'xlsx')
    const zip = await JSZip.loadAsync(saved.bytes)
    const sst = await zip.file('xl/sharedStrings.xml')!.async('string')
    expect(sst).toContain('Australia')
    // the xlsx is a copy: the tab keeps its own CSV, unsaved, so Close asks (shell.md, A
    // workbook keeps its sheets: "a copy, unless the workbook has no file of its own yet")
    await closeActive(page)
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
    await expect(
      page.getByRole('button', { name: 'Open or drop a file', exact: false }),
    ).toBeVisible()
    const reopened = await openSheet(page, saved.path)
    await expect.poll(() => cell(reopened, 'A1'), { timeout: READ_MS }).toBe('large sheet edit')
    await expect.poll(() => cell(reopened, 'B1'), { timeout: READ_MS }).toBe(16777471)
    expectBudget(expect, 'large CSV edit/save/reopen, ms', Date.now() - started, 90_000 * scale)
  },
)
