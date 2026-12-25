// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { expect, it } from 'vitest'
import { convertPdfToXlsx } from '../../src'
import { loadPdfium } from '../helpers/wasm'

/** Links in lines and in a cell of a ruled table, two in one line, and one to a too long address. */
async function linkedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const [p1, p2] = [doc.addPage([612, 792]), doc.addPage([612, 792])]
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const link = (text: string, x: number, y: number, target: object) => {
    p1.drawText(text, { x, y, size: 12, font })
    const Rect = [x, y - 3, x + font.widthOfTextAtSize(text, 12), y + 12]
    return doc.context.register(
      doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect, Border: [0, 0, 0], ...target }),
    )
  }
  const uri = (address: string) => ({
    A: { Type: 'Action', S: 'URI', URI: PDFString.of(address) },
  })
  p2.drawText('Second page body', { x: 72, y: 700, size: 12, font })
  const annots = [
    link('Visit the example site', 72, 720, uri('https://example.com/docs?a=1&b=2')),
    link('Jump to the second page', 72, 660, { Dest: [p2.ref, 'XYZ', null, null, null] }),
    link('Alpha', 72, 600, uri('https://example.com/alpha')),
    link('Beta', 108, 600, uri('https://example.com/beta')),
    link('A long address', 72, 540, uri(`https://example.com/${'x'.repeat(2100)}`)),
    link('Order form', 80, 475, uri('https://example.com/order')),
  ]
  for (const y of [500, 470, 440])
    p1.drawLine({ start: { x: 72, y }, end: { x: 472, y }, thickness: 1 })
  for (const x of [72, 272, 472])
    p1.drawLine({ start: { x, y: 440 }, end: { x, y: 500 }, thickness: 1 })
  for (const [text, x, y] of [
    ['Printed form', 280, 475],
    ['Price list', 80, 445],
    ['Twelve pages', 280, 445],
  ] as const)
    p1.drawText(text, { x, y, size: 12, font })
  p1.node.set(PDFName.of('Annots'), doc.context.obj(annots))
  return doc.save()
}

it('PDF to Excel keeps links to sites and to pages, one to a cell, and counts those left out', async () => {
  const { xlsx, warnings } = await convertPdfToXlsx(await linkedPdf(), {
    pdfium: await loadPdfium(),
  })
  const zip = await JSZip.loadAsync(xlsx)
  const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
  const rels = await zip.file('xl/worksheets/_rels/sheet1.xml.rels')!.async('string')
  const target = (words: string) => {
    const ref = new RegExp(`<c r="([A-Z]+\\d+)"[^>]*>(?:(?!</c>).)*${words}`, 's').exec(sheet)![1]
    const link = new RegExp(`<hyperlink ref="${ref}"([^>]*)/>`).exec(sheet)?.[1]
    const id = /r:id="([^"]+)"/.exec(link ?? '')?.[1]
    if (!id) return /location="([^"]*)"/.exec(link ?? '')?.[1]
    return new RegExp(`Id="${id}"[^>]*Target="([^"]*)" TargetMode="External"`).exec(rels)![1]
  }
  expect(target('Visit the example site')).toBe('https://example.com/docs?a=1&amp;b=2')
  expect(target('Jump to the second page')).toBe("'Page 2'!A1")
  expect(target('Alpha')).toBe('https://example.com/alpha')
  expect(target('A long address')).toBeUndefined()
  expect(target('Order form')).toBe('https://example.com/order')
  expect(target('Printed form')).toBeUndefined()
  // Excel asks for this order
  expect(sheet).toMatch(/<\/sheetData>.*<hyperlinks>.*<\/hyperlinks>(<pageSetup|<\/worksheet>)/s)
  expect(warnings).toContain(
    'Page 1: 2 link(s) left out: Excel holds one in a cell, of 2079 characters at most',
  )
  expect(Object.keys(zip.files)).not.toContain('xl/worksheets/_rels/sheet2.xml.rels')
})
