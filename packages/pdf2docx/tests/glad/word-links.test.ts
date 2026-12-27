// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { PDFDocument, PDFString, StandardFonts, rgb } from 'pdf-lib'
import { expect, it } from 'vitest'
import { convertPdfToDocx } from '../../src'
import { loadPdfium } from '../helpers/wasm'

it('PDF to Word keeps partial and wrapped links in tables and text boxes', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const width = (text: string) => font.widthOfTextAtSize(text, 12)
  const link = (x: number, y: number, text: string, label: string, href: string, white = false) => {
    page.drawText(text, { x, y, font, size: 12, color: white ? rgb(1, 1, 1) : rgb(0, 0, 0) })
    const left = x + width(text.slice(0, text.indexOf(label)))
    page.node.addAnnot(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [left, y - 2, left + width(label), y + 11],
          Border: [0, 0, 0],
          A: { S: 'URI', URI: PDFString.of(href) },
        }),
      ),
    )
  }
  for (const y of [500, 460, 420])
    page.drawLine({ start: { x: 72, y }, end: { x: 472, y }, thickness: 1 })
  for (const x of [72, 272, 472])
    page.drawLine({ start: { x, y: 420 }, end: { x, y: 500 }, thickness: 1 })
  const url = 'https://example.org/data?a=1&b=2'
  link(80, 475, 'Get report.csv here', 'report.csv', url)
  link(280, 475, 'Unsafe', 'Unsafe', 'javascript:print()')
  link(80, 435, 'Contact us', 'Contact', 'mailto:help@example.org')
  page.drawText('Sales', { x: 280, y: 435, font, size: 12 })
  page.drawRectangle({ x: 72, y: 570, width: 400, height: 100, color: rgb(0.1, 0.1, 0.3) })
  link(90, 630, 'See the annual', 'annual', url, true)
  link(90, 614, 'report online', 'report', url, true)

  const { docx } = await convertPdfToDocx(await doc.save(), { pdfium: await loadPdfium() })
  const zip = await JSZip.loadAsync(docx)
  const xml = await zip.file('word/document.xml')!.async('string')
  const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
  const ids = [...rels.matchAll(/ Id="([^"]+)"/g)].map((m) => m[1])
  expect(new Set(ids).size).toBe(ids.length)
  const linked = (container: string) =>
    [...container.matchAll(/<w:hyperlink r:id="([^"]+)"[^>]*>(.*?)<\/w:hyperlink>/gs)].map(
      ([, id, body]) => {
        const target = new RegExp(
          `Id="${id}" Type="[^"]+/hyperlink" Target="([^"]+)" TargetMode="External"`,
        ).exec(rels)?.[1]
        return [body!.replace(/<[^>]+>/g, '').trim(), target]
      },
    )
  const table = xml.match(/<w:tbl>.*?<\/w:tbl>/s)![0]
  const box = xml.match(/<w:txbxContent>.*?<\/w:txbxContent>/s)![0]
  const escaped = 'https://example.org/data?a=1&amp;b=2'
  expect.soft(linked(table)).toEqual([
    ['report.csv', escaped],
    ['Contact', 'mailto:help@example.org'],
  ])
  const wrapped = linked(box)
  expect(wrapped.map(([text]) => text).join(' ')).toBe('annual report')
  for (const [, target] of wrapped) expect(target).toBe(escaped)
  expect(rels).not.toContain('javascript:')
})
