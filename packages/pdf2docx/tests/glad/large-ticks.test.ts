// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { expect, it } from 'vitest'
import { convertPdfToDocx, convertPdfToPptx, convertPdfToXlsx } from '../../src'
import { loadPdfium } from '../helpers/wasm'

/** a large check box alone, one beside a label, and one that covers a part of the page */
async function form(ticked: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Tick what applies to you today.', { x: 72, y: 720, size: 12, font })
  page.drawText('Resident', { x: 130, y: 565, size: 12, font })
  for (const [name, x, y, width, height] of [
    ['alone', 76, 608, 39.6, 25.2],
    ['beside', 76, 555, 40, 30],
    ['whole', 72, 200, 300, 200],
  ] as const) {
    const box = doc.getForm().createCheckBox(name)
    box.addToPage(page, { x, y, width, height })
    if (ticked) box.check()
  }
  return doc.save()
}

it('a check box larger than its text keeps its answer in Word, Excel and PowerPoint', async () => {
  const pdfium = await loadPdfium()
  const marks = async (ticked: boolean) => {
    const pdf = await form(ticked)
    const files = [
      (await convertPdfToDocx(pdf, { pdfium })).docx,
      (await convertPdfToXlsx(pdf, { pdfium })).xlsx,
      (await convertPdfToPptx(pdf, { pdfium })).pptx,
    ]
    return Promise.all(
      files.map(async (file) => {
        const zip = await JSZip.loadAsync(file)
        const parts = zip.file(/^(word\/document|xl\/worksheets\/sheet1|ppt\/slides\/slide1)\.xml$/)
        const xml = await Promise.all(parts.map((part) => part.async('string')))
        return xml.join('').replace(/[^☐☒]/g, '')
      }),
    )
  }
  expect(await marks(true)).toEqual(['☒☒', '☒☒', '☒☒'])
  expect(await marks(false)).toEqual(['☐☐', '☐☐', '☐☐'])
})
