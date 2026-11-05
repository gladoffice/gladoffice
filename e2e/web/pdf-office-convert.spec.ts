// SPDX-License-Identifier: Apache-2.0
// Word, Excel and PowerPoint to PDF through the shell (docs/spec/shell.md, Office files to
// PDF): the PDF editor's platform asks `EditorContext.convertToPdf`, which opens the file in
// its own editor in a hidden frame inside the PDF frame and returns that editor's export.
import { expect, test, type Frame, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { fallbackFileApis, repoRoot } from './helpers'
import { independentlyReadPdfText, inspectPdf, openPdf } from './pdf-helpers'

test.describe.configure({ timeout: 180_000 })

async function pdfFrame(page: Page): Promise<Frame> {
  await openPdf(page)
  const handle = await page.locator('.editor-panel:not([hidden]) iframe').elementHandle()
  return (await handle!.contentFrame())!
}

/** The PDF platform's convertToPdf, run inside the PDF frame; the PDF's bytes come back. */
async function convert(frame: Frame, name: string, bytes: Uint8Array): Promise<Uint8Array> {
  const base64 = await frame.evaluate(
    async ({ name, data }) => {
      const debug = (
        window as Window & {
          __gladofficeDebug?: {
            convertToPdf?(file: { name: string; bytes: Uint8Array }): Promise<Uint8Array>
          }
        }
      ).__gladofficeDebug
      const input = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
      const pdf = await debug!.convertToPdf!({ name, bytes: input })
      let text = ''
      for (let i = 0; i < pdf.length; i += 0x8000)
        text += String.fromCharCode(...pdf.subarray(i, i + 0x8000))
      return btoa(text)
    },
    { name, data: Buffer.from(bytes).toString('base64') },
  )
  return new Uint8Array(Buffer.from(base64, 'base64'))
}

async function expectPdfWith(page: Page, pdf: Uint8Array, text: string) {
  expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe('%PDF-')
  expect(await inspectPdf(pdf, (document) => document.pageCount)).toBeGreaterThanOrEqual(1)
  expect((await independentlyReadPdfText(pdf)).replace(/\s+/g, ' ')).toContain(text)
  // the hidden editor is gone, and it made no tab
  await expect(page.locator('.tab')).toHaveCount(1)
}

function xlsx(text: string): Uint8Array {
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  return zipSync({
    '[Content_Types].xml': strToU8(
      `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '</Types>',
    ),
    '_rels/.rels': strToU8(
      `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      `${xml}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    ),
    // column A fits the text: with B1 filled, a longer text is cut at the cell edge as
    // in Excel, and the PDF keeps only the characters that show (packages/pdf-text)
    'xl/worksheets/sheet1.xml': strToU8(
      `${xml}<worksheet xmlns="${main}"><cols><col min="1" max="1" width="30" customWidth="1"/></cols><sheetData><row r="1">` +
        `<c r="A1" t="inlineStr"><is><t>${text}</t></is></c><c r="B1"><v>42</v></c>` +
        '</row></sheetData></worksheet>',
    ),
  })
}

test.beforeEach(async ({ page }) => {
  // the platform hook the conversion is called through (e2e/web/helpers.ts)
  await fallbackFileApis(page)
  await page.goto('/')
})

test("a Word document becomes a PDF through the PDF editor's platform", async ({ page }) => {
  const frame = await pdfFrame(page)
  const docx = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Glad conversion check</w:t></w:r></w:p>',
  })
  const pdf = await convert(frame, 'Check.docx', new Uint8Array(docx))
  await expectPdfWith(page, pdf, 'Glad conversion check')
  await expect(frame.locator('iframe')).toHaveCount(0)
})

test("an Excel workbook becomes a PDF through the PDF editor's platform", async ({ page }) => {
  const frame = await pdfFrame(page)
  const pdf = await convert(frame, 'Book.xlsx', xlsx('Glad sheet check'))
  await expectPdfWith(page, pdf, 'Glad sheet check')
  await expect(frame.locator('iframe')).toHaveCount(0)
})

test("a PowerPoint deck becomes a PDF through the PDF editor's platform", async ({ page }) => {
  const frame = await pdfFrame(page)
  const pptx = await readFile(
    resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
  )
  const pdf = await convert(frame, 'Deck.pptx', new Uint8Array(pptx))
  await expectPdfWith(page, pdf, 'Q3 Business Review')
  await expect(frame.locator('iframe')).toHaveCount(0)
})
