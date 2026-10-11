// SPDX-License-Identifier: Apache-2.0
import { writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { fallbackFileApis, saveDownload } from './helpers'
import { openPdf, inspectPdf } from './pdf-helpers'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import { createBlankDocument } from '../../apps/pdf/src/engine/pdfium/create'
import { allFields, createField, FIELD, FIELD_FLAG } from '../../apps/pdf/src/engine/pdfium/forms'
import { ANNOT, readAnnotations } from '../../apps/pdf/src/engine/pdfium/annots'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('PDF Previous and Next wrap through virtual fields and Finish saves the committed draft', async ({
  page,
}, info) => {
  const doc = await PdfDocument.open(await createBlankDocument(8))
  for (const [pageIndex, name] of [
    [0, 'Name'],
    [7, 'Address'],
  ] as const)
    createField(doc, pageIndex, {
      type: FIELD.TEXTFIELD,
      name,
      flags: FIELD_FLAG.REQUIRED,
      rect: { left: 72, bottom: 500, right: 260, top: 524 },
    })
  createField(doc, 7, {
    type: FIELD.TEXTFIELD,
    name: 'Locked',
    flags: FIELD_FLAG.READONLY | FIELD_FLAG.REQUIRED,
    rect: { left: 72, bottom: 450, right: 260, top: 474 },
  })
  const path = info.outputPath('required-fields.pdf')
  writeFileSync(path, doc.save())
  doc.dispose()
  const frame = await openPdf(page, path)
  await frame.getByTestId('tab-forms').click()
  await frame.getByTestId('forms-next').click()
  await expect(frame.getByTestId('fill-0-0')).toBeFocused()
  await frame.getByTestId('fill-0-0').fill('Ada')
  await frame.getByTestId('forms-next').click()
  await expect(frame.getByTestId('fill-7-0')).toBeFocused()
  await expect(frame.getByTestId('form-fill-controls').getByRole('status')).toHaveAttribute(
    'data-current',
    '2',
  )
  await expect(frame.getByTestId('form-fill-controls').getByRole('status')).toHaveAttribute(
    'data-total',
    '2',
  )
  await frame.getByTestId('forms-finish').click()
  await expect(frame.getByTestId('fill-7-0')).toBeFocused()
  await frame.getByTestId('fill-7-0').fill('Paris')
  await frame.getByTestId('forms-finish').click()
  await expect(frame.getByText('All required fields are complete.', { exact: true })).toBeVisible()
  await frame.getByTestId('forms-next').click()
  await expect(frame.getByTestId('fill-0-0')).toBeFocused()
  const saved = await saveDownload(page, info, 'filled.pdf')
  await inspectPdf(saved.bytes, (document) => {
    expect(
      Object.fromEntries(allFields(document).map(({ field }) => [field.name, field.value])),
    ).toEqual({ Name: 'Ada', Address: 'Paris', Locked: '' })
  })
})

test('PDF check and cross place ordinary compact stamps that survive save', async ({
  page,
}, info) => {
  const frame = await openPdf(page)
  await frame.getByTestId('tab-forms').click()
  for (const [kind, offset] of [
    ['check', 80],
    ['cross', 130],
  ] as const) {
    await frame.getByTestId(`forms-${kind}`).click()
    const box = (await frame.getByTestId('page-0').boundingBox())!
    await page.mouse.click(box.x + offset, box.y + 200)
    await expect(frame.getByTestId('status-bar')).toContainText('Modified')
  }
  // Marks are not comments: no "(no text)" cards beside the page (PDF-077, PDF-116).
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="13"]')).toHaveCount(2)
  await expect(frame.getByTestId('margin-thread')).toHaveCount(0)
  await expect(frame.getByTestId('comment-margin')).toHaveCount(0)
  const saved = await saveDownload(page, info, 'marks.pdf')
  await inspectPdf(saved.bytes, (document) => {
    const stamps = readAnnotations(document, 0).filter(
      (annotation) => annotation.subtype === ANNOT.STAMP,
    )
    expect(stamps).toHaveLength(2)
    for (const stamp of stamps) expect(stamp.rect.right - stamp.rect.left).toBeCloseTo(24, 1)
    expect(allFields(document)).toEqual([])
  })
})
