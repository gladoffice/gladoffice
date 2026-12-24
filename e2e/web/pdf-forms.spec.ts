// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported PDF editor browser suite (cb677b18).
import { fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf, saveAndReopenPdf } from './pdf-helpers'

import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import { FIELD, flattenForms, readFields } from '../../apps/pdf/src/engine/pdfium/forms'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { buildClassicPdf } from '../../apps/pdf/tests/engine/text/pdfFixtures'

// The ribbon shows every group at this width; narrower, groups fold into menus.
test.use({ viewport: { width: 1920, height: 1080 } })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('pdf forms fill, export and flatten without losing their values', async ({ page }, info) => {
  const frame = await openPdf(page)
  await expect(frame.getByTestId('page-0')).toBeVisible()
  await frame.getByTestId('home-zoom').click()
  await frame.getByTestId('zoom-fit-page').click()
  await frame.getByTestId('tab-forms').click()
  const box = (await frame.getByTestId('page-0').boundingBox())!
  const s = box.width / 595
  const tx = (x: number) => box.x + x * s
  const ty = (y: number) => box.y + (842 - y) * s

  // Text field by dragging, check box by clicking.
  await frame.getByTestId('field-text').click()
  await page.mouse.move(tx(72), ty(500))
  await page.mouse.down()
  await page.mouse.move(tx(300), ty(476), { steps: 6 })
  await page.mouse.up()
  await expect(frame.locator('[data-testid^="field-0-"][data-field-type="6"]')).toHaveCount(1)
  await expect(frame.getByTestId('field-properties')).toBeVisible()
  await frame.getByTestId('field-name').fill('email')
  await frame.getByTestId('field-name').blur()
  await expect(frame.locator('[data-testid^="field-0-"]', { hasText: 'email' })).toHaveCount(1)

  await frame.getByTestId('field-checkbox').click()
  await page.mouse.click(tx(72), ty(440))
  await expect(frame.locator('[data-testid^="field-0-"][data-field-type="2"]')).toHaveCount(1)

  // Back to the Home tab: the fields become fillable controls.
  await frame.getByTestId('tab-home').click()
  const text = frame.locator('input[data-testid^="fill-0-"]').first()
  await text.fill('ada@example.org')
  await text.blur()
  await expect(frame.getByTestId('status-bar')).toContainText('Modified')
  await frame.locator('button[data-testid^="fill-0-"]').first().click()
  await expect(frame.locator('button[data-testid^="fill-0-"][aria-pressed="true"]')).toHaveCount(1)

  // Export XFDF.
  await frame.getByTestId('tab-forms').click()
  const xfdf = page.waitForEvent('download')
  await frame.getByTestId('forms-export').click()
  const xml = readFileSync(await (await xfdf).path(), 'utf8')
  expect(xml).toContain('<field name="email">')
  expect(xml).toContain('<value>ada@example.org</value>')

  const { bytes: saved } = await saveDownload(page, info, 'saved.pdf')
  const doc = await PdfDocument.open(saved)
  const fields = readFields(doc, 0)
  expect(fields.map((f) => f.type)).toEqual([FIELD.TEXTFIELD, FIELD.CHECKBOX])
  expect(fields[0]).toMatchObject({ name: 'email', value: 'ada@example.org' })
  expect(fields[1]!.checked).toBe(true)
  doc.dispose()

  await frame.getByRole('button', { name: 'Flatten', exact: true }).click()
  await expect(frame.locator('[data-testid^="field-0-"]')).toHaveCount(0)
  const flattened = await saveAndReopenPdf(page, info, 'flattened.pdf')
  await inspectPdf(flattened.bytes, (doc) => {
    expect(readFields(doc, 0)).toHaveLength(0)
    expect(extractPageText(doc, 0)).toContain('ada@example.org')
  })
  await expect(flattened.frame.locator('[data-testid^="fill-0-"]')).toHaveCount(0)
})

// docs/spec/editors/pdf.md, Text in any script
test('filling a name in another script keeps the number format of the amount beside it', async ({
  page,
}, info) => {
  const field = (y: number, more: string) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /DA (/Helv 12 Tf 0 g) /Rect [50 ${y} 300 ${y + 20}] ${more} >>`
  const path = info.outputPath('amount.pdf')
  writeFileSync(
    path,
    buildClassicPdf(
      [
        {
          num: 1,
          body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R 6 0 R] /NeedAppearances true /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv 4 0 R >> >> >> >>',
        },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        {
          num: 3,
          body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [5 0 R 6 0 R] >>',
        },
        {
          num: 4,
          body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
        },
        { num: 5, body: field(740, '/T (Name)') },
        {
          num: 6,
          body: field(
            700,
            '/T (Amount) /V (1234.5) /AA << /F << /S /JavaScript /JS (AFNumber_Format\\(2, 0, 0, 0, "$", true\\);) >> >>',
          ),
        },
      ],
      1,
    ),
  )
  const frame = await openPdf(page, path)
  const name = frame.getByTestId('fill-0-0')
  await name.fill('山田太郎')
  await name.blur()
  await expect(frame.getByTestId('status-bar')).toContainText('Modified')
  const { bytes } = await saveDownload(page, info, 'filled.pdf')
  const doc = await PdfDocument.open(bytes)
  expect(readFields(doc, 0).map((item) => item.value)).toEqual(['山田太郎', '1234.5'])
  await flattenForms(doc)
  const flat = await PdfDocument.open(doc.save())
  expect(extractPageText(flat, 0)).toContain('$1,234.50')
  doc.dispose()
  flat.dispose()
})
