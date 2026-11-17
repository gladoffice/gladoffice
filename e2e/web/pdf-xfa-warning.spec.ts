// SPDX-License-Identifier: Apache-2.0
import { writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { fallbackFileApis, saveDownload } from './helpers'
import { openPdf, inspectPdf } from './pdf-helpers'
import { xfaFixture } from '../../apps/pdf/tests/engine/helpers/xfa'
import { readFields } from '../../apps/pdf/src/engine/pdfium/forms'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('PDF XFA open notice does not warn about rewriting an untouched byte-preserving save', async ({
  page,
}, info) => {
  const bytes = xfaFixture('foreground')
  const path = info.outputPath('untouched-xfa.pdf')
  writeFileSync(path, bytes)
  const frame = await openPdf(page, path)
  const notice = frame.getByRole('dialog', { name: 'XFA form', exact: true })
  await expect(notice).toContainText('AcroForm fields only')
  await notice.getByRole('button', { name: 'Close', exact: true }).last().click()
  const saved = await saveDownload(page, info, 'unchanged.pdf')
  expect(new Uint8Array(saved.bytes)).toEqual(bytes)
  await expect(frame.getByRole('dialog', { name: 'Save this XFA form?' })).toHaveCount(0)
})

test('PDF XFA user-save cancellation preserves the draft and a later accepted Save As persists it', async ({
  page,
}, info) => {
  const path = info.outputPath('editable-xfa.pdf')
  writeFileSync(path, xfaFixture('foreground', true))
  const frame = await openPdf(page, path)
  await frame
    .getByRole('dialog', { name: 'XFA form', exact: true })
    .getByRole('button', { name: 'Close', exact: true })
    .last()
    .click()
  await frame.getByTestId('fill-0-0').fill('Ada')
  await frame.getByTestId('fill-0-0').press('Enter')
  await expect(frame.getByTestId('status-bar')).toContainText('Modified')
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Save As…/ }).click()
  const warning = frame.getByRole('dialog', { name: 'Save this XFA form?' })
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(warning).toHaveCount(0)
  await expect(frame.getByTestId('status-bar')).toContainText('Modified')
  await expect(frame.getByTestId('fill-0-0')).toHaveValue('Ada')
  expect(downloads).toEqual([])
  const download = page.waitForEvent('download')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Save As…/ }).click()
  await warning.getByRole('button', { name: 'Save anyway', exact: true }).click()
  const savedPath = info.outputPath('accepted.pdf')
  await (await download).saveAs(savedPath)
  const { readFile } = await import('node:fs/promises')
  await inspectPdf(new Uint8Array(await readFile(savedPath)), (doc) =>
    expect(readFields(doc, 0)[0]?.value).toBe('Ada'),
  )
})
