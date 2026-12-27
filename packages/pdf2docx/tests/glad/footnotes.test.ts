// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { expect, it } from 'vitest'
import { convertPdfToPptx, convertPdfToXlsx } from '../../src'
import { loadPdfium } from '../helpers/wasm'

it('PDF to Excel and PowerPoint keeps raised footnote numbers in place', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const body = 'The purpose of this system'
  page.drawText(body, { x: 72, y: 700, size: 12, font })
  page.drawText('12', { x: 72 + font.widthOfTextAtSize(body, 12), y: 705, size: 7, font })
  page.drawLine({ start: { x: 64, y: 100 }, end: { x: 208, y: 100 }, thickness: 0.5 })
  page.drawText('12', { x: 64, y: 90, size: 6, font })
  page.drawText('Final goal', { x: 74, y: 82, size: 9, font })
  const pdf = await doc.save()
  const opts = { pdfium: await loadPdfium() }
  const { xlsx } = await convertPdfToXlsx(pdf, opts)
  const { pptx } = await convertPdfToPptx(pdf, opts)
  for (const [bytes, path] of [
    [xlsx, 'xl/worksheets/sheet1.xml'],
    [pptx, 'ppt/slides/slide1.xml'],
  ] as const) {
    const xml = await (await JSZip.loadAsync(bytes)).file(path)!.async('string')
    const text = xml.replace(/<[^>]+>/g, '')
    expect.soft(text, path).toContain(body + '¹²')
    expect.soft(text, path).toContain('¹² Final goal')
  }
})
