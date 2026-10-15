// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

type SheetsWindow = Window & {
  __gladofficeDebug?: {
    univerAPI?: {
      getActiveWorkbook(): {
        getActiveSheet(): { getRange(address: string): { getValue(): unknown } }
        setActiveRange(range: unknown): void
        isCellEditing(): boolean
      }
    }
  }
}

test('Sheets background selection keeps the shell language menu open', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  const cellEditor = frame.locator('#univer-container [contenteditable="true"]').first()
  await expect(cellEditor).toBeAttached()
  await page.locator('#language-button').click()
  // A background selection change takes the same Univer focus path as a late
  // cell-editor initialization; it must respect focus already moved to the shell.
  await frame.locator('body').evaluate(() => {
    const api = (window as SheetsWindow).__gladofficeDebug?.univerAPI
    if (!api) throw new Error('Workbook is not ready')
    const workbook = api.getActiveWorkbook()
    workbook.setActiveRange(workbook.getActiveSheet().getRange('B2'))
  })
  await expect(frame.locator('#univer-container input').first()).toHaveValue('B2')
  await expect(page.getByRole('menu', { name: 'Language' })).toBeVisible()
  await page.getByRole('menuitemradio', { name: 'Français', exact: true }).click()
  await expect(frame.locator('.gladoffice-file-menu-trigger')).toHaveText('Fichier')
  // Returning to a cell explicitly must still permit typing.
  await cellEditor.focus()
  await page.keyboard.type('42')
  await page.keyboard.press('Enter')
  await expect
    .poll(() =>
      frame
        .locator('body')
        .evaluate(() =>
          (window as SheetsWindow).__gladofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            .getActiveSheet()
            .getRange('B2')
            .getValue(),
        ),
    )
    .toBe(42)
})

test('an uncommitted Sheets cell draft marks the tab unsaved and protects reload', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  const cellEditor = frame.locator('#univer-container [contenteditable="true"]').first()
  await expect(cellEditor).toBeAttached()
  await cellEditor.focus()
  await page.keyboard.press('F2')
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/is-dirty/)
  await page.keyboard.type('draft before Enter')
  await expect
    .poll(() =>
      frame
        .locator('body')
        .evaluate(() =>
          (window as SheetsWindow).__gladofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            .isCellEditing(),
        ),
    )
    .toBe(true)
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/is-dirty/)
  const prompt = page.waitForEvent('dialog')
  await page.evaluate(() => {
    window.setTimeout(() => window.location.reload(), 0)
  })
  const dialog = await prompt
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await page.keyboard.press('Enter')
  await expect
    .poll(() =>
      frame
        .locator('body')
        .evaluate(() =>
          (window as SheetsWindow).__gladofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            .getActiveSheet()
            .getRange('A1')
            .getValue(),
        ),
    )
    .toBe('draft before Enter')
})
