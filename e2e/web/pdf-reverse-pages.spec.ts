// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { fallbackFileApis } from './helpers'
import { inspectPdf, openPdf, saveAndReopenPdf } from './pdf-helpers'
import { extractDocumentText } from '../../apps/pdf/src/engine/pdfium/text'

test('PDF Reverse saves the reversed whole document and Undo restores its order', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page)
  await frame.getByTestId('tab-layout').click()
  await frame.getByTestId('layout-reverse').click()
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  await expect(frame.getByTestId('status-bar')).toContainText('Modified')
  const reversed = await saveAndReopenPdf(page, info, 'reversed.pdf')
  const texts = await inspectPdf(reversed.bytes, extractDocumentText)
  expect(texts[0]).toContain('Sample page 2')
  expect(texts[1]).toContain('Sample page 1')
  await reversed.frame.getByTestId('tab-layout').click()
  await reversed.frame.getByTestId('layout-reverse').click()
  await expect(reversed.frame.getByTestId('busy')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(reversed.frame.getByTestId('busy')).toHaveCount(0)
  const undone = await saveAndReopenPdf(page, info, 'reverse-undone.pdf')
  expect(await inspectPdf(undone.bytes, extractDocumentText)).toEqual(texts)
})
