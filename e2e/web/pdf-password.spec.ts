// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { closeActive, editor, fallbackFileApis, openFile, saveDownload } from './helpers'
import { inspectPdf, openPdf } from './pdf-helpers'

test('pdf password protection survives save and rejects a wrong password', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page)
  await frame.getByTestId('tab-protect').click()
  await frame.getByTestId('protect-password').click()
  await frame.getByTestId('protect-user').fill('reader-password')
  await frame.getByTestId('protect-user-confirm').fill('reader-password')
  await frame.getByTestId('protect-owner').fill('owner-password')
  await frame.getByTestId('protect-submit').click()
  await expect(frame.getByTestId('protect-dialog')).toHaveCount(0)
  const saved = await saveDownload(page, info, 'protected.pdf')
  await expect(inspectPdf(saved.bytes, () => null, 'wrong')).rejects.toThrow()
  expect(
    await inspectPdf(saved.bytes, (doc) => extractPageText(doc, 0), 'reader-password'),
  ).toContain('Sample page 1')
  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'pdf')
  await expect(reopened.getByTestId('password-dialog')).toBeVisible()
  await reopened.getByTestId('password-input').fill('wrong')
  await reopened.getByTestId('password-submit').click()
  // the refusal draws the dialog anew, with an empty field
  await expect(reopened.getByTestId('password-dialog')).toContainText('The password is incorrect')
  await expect(reopened.getByTestId('page-0')).toHaveCount(0)
  await reopened.getByTestId('password-input').fill('reader-password')
  await reopened.getByTestId('password-submit').click()
  await expect(reopened.getByTestId('password-dialog')).toHaveCount(0)
  await expect(reopened.getByTestId('page-0').locator('canvas').first()).toBeVisible()
})
