// SPDX-License-Identifier: Apache-2.0
// Excel's distributed alignment (docs/spec/editors.md → Distributed alignment): the
// fixture opens with its distributed cells, and Format Cells sets vertical distributed
// and "Justify distributed", which save as Excel writes them.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { fallbackFileApis, repoRoot, saveDownload } from './helpers'
import { openSheet } from './sheets-helpers'

/** Runs `source` against the grid's facade (`api`); the debug hooks are on in tests. */
const facade = (frame: FrameLocator, source: string) =>
  frame.locator('body').evaluate((_, body) => {
    const api = (window as Window & { __gladofficeDebug?: { univerAPI?: unknown } })
      .__gladofficeDebug?.univerAPI
    return new Function('api', body)(api) as unknown
  }, source)

const alignment = (frame: FrameLocator, ref: string) =>
  facade(
    frame,
    `const s = api.getActiveWorkbook().getActiveSheet().getRange('${ref}').getCellStyleData()
     return { ht: s?.ht ?? null, vt: s?.vt ?? null }`,
  )

/** Selects `ref` as a user does: the cell above it, then the down arrow key. */
async function selectCell(page: Page, frame: FrameLocator, ref: string) {
  const [, column, row] = /^([A-Z]+)(\d+)$/.exec(ref)!
  await facade(
    frame,
    `api.getActiveWorkbook().getActiveSheet().getRange('${column}${Number(row) - 1}').activate()`,
  )
  await page.keyboard.press('ArrowDown')
  await expect
    .poll(() =>
      facade(
        frame,
        `return api.getActiveWorkbook().getActiveSheet().getActiveRange().getA1Notation()`,
      ),
    )
    .toBe(ref)
}

/**
 * Selects `ref` and opens Format Cells › Alignment once the dialog echoes it: while the
 * workbook still streams in, the ribbon's echo of a selection can stay behind.
 */
async function openAlignment(
  page: Page,
  frame: FrameLocator,
  dialog: Locator,
  ref: string,
  horizontal: string,
) {
  await expect(async () => {
    if (await dialog.isVisible()) await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await selectCell(page, frame, ref)
    await page.keyboard.press('ControlOrMeta+1')
    await dialog.getByRole('tab', { name: 'Alignment', exact: true }).click({ timeout: 5000 })
    await expect(dialog.getByRole('button', { name: 'Horizontal', exact: true })).toHaveText(
      horizontal,
      { timeout: 1000 },
    )
  }).toPass({ timeout: 60_000 })
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('the distributed fixture opens and Format Cells sets distributed alignment', async ({
  page,
}, testInfo) => {
  const frame = await openSheet(
    page,
    resolve(repoRoot, 'fixtures/sheets/31-distributed-alignment.xlsx'),
  )
  // ht 6 distributed, 7 with justifyLastLine; vt 4 vertical distributed
  await expect.poll(() => alignment(frame, 'B3')).toEqual({ ht: 6, vt: null })
  expect(await alignment(frame, 'B7')).toEqual({ ht: 7, vt: null })
  expect(await alignment(frame, 'C13')).toEqual({ ht: null, vt: 4 })
  expect(await alignment(frame, 'D13')).toEqual({ ht: 6, vt: 4 })
  const shots = process.env.GLADOFFICE_SHOT_DIR
  if (shots) {
    await mkdir(shots, { recursive: true })
    await page.screenshot({ path: resolve(shots, 'grid-fixture-31.png') })
  }

  // B4 holds "Total", distributed; make it Justify distributed and vertically distributed
  const dialog = frame.getByRole('dialog', { name: 'Format Cells' })
  await openAlignment(page, frame, dialog, 'B4', 'Distributed (Indent)')
  const justify = dialog.getByRole('checkbox', { name: 'Justify distributed' })
  await expect(justify).toBeEnabled()
  await expect(justify).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Vertical', exact: true }).click()
  await frame.getByRole('option', { name: 'Distributed', exact: true }).click()
  await justify.check()
  // a non-zero indent turns it off, as in Excel
  const indent = dialog.getByRole('spinbutton')
  await indent.fill('1')
  await expect(justify).toBeDisabled()
  await indent.fill('0')
  await expect(justify).toBeEnabled()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => alignment(frame, 'B4')).toEqual({ ht: 7, vt: 4 })

  // A3 is left-aligned: Justify distributed is not offered
  await openAlignment(page, frame, dialog, 'A3', '(unchanged)')
  await expect(dialog.getByRole('checkbox', { name: 'Justify distributed' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  if (shots) await page.screenshot({ path: resolve(shots, 'grid-after-format-cells.png') })

  const saved = await saveDownload(page, testInfo, 'distributed.xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  const styles = (await zip.file('xl/styles.xml')?.async('string')) ?? ''
  const sheet = (await zip.file('xl/worksheets/sheet1.xml')?.async('string')) ?? ''
  const index = Number(/<c r="B4"[^>]*\ss="(\d+)"/.exec(sheet)?.[1])
  const xfs = [
    ...(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '').matchAll(
      /<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g,
    ),
  ].map((match) => match[0])
  const xf = xfs[index] ?? ''
  expect(xf).toContain('horizontal="distributed"')
  expect(xf).toContain('vertical="distributed"')
  expect(xf).toContain('justifyLastLine="1"')
  // untouched cells keep theirs: B6's indent, B7's justifyLastLine
  expect(styles).toContain('indent="2"')
  expect(styles.match(/justifyLastLine="1"/g)?.length).toBeGreaterThanOrEqual(2)
})
