// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { convertPdfToPptx } from '../../src'
import { getRunLinks, openPptx } from '../../../pptx-engine/src/index'
import { loadPdfium } from '../helpers/wasm'

/** a line, a link to a site, a link to page 2, and a link in a cell of a ruled table */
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
  p1.drawText('Plain heading text', { x: 72, y: 720, size: 14, font })
  p2.drawText('Second page body', { x: 72, y: 700, size: 12, font })
  const annots = [
    link('Visit the example site', 72, 660, uri('https://example.com/docs?a=1&b=2')),
    link('Jump to the second page', 72, 600, { Dest: [p2.ref, 'XYZ', null, null, null] }),
    link('Order form', 80, 475, uri('https://example.com/order')),
  ]
  for (const y of [500, 470, 440, 410])
    p1.drawLine({ start: { x: 72, y }, end: { x: 472, y }, thickness: 1 })
  for (const x of [72, 272, 472])
    p1.drawLine({ start: { x, y: 410 }, end: { x, y: 500 }, thickness: 1 })
  for (const [text, x, y] of [
    ['Printed form', 280, 475],
    ['Price list', 80, 445],
    ['Twelve pages', 280, 445],
    ['Terms of sale', 80, 415],
    ['Three pages', 280, 415],
  ] as const)
    p1.drawText(text, { x, y, size: 12, font })
  p1.node.set(PDFName.of('Annots'), doc.context.obj(annots))
  return doc.save()
}

describe('PDF to PowerPoint: links', () => {
  it('keeps links to sites and to pages in text and in tables', async () => {
    const { pptx } = await convertPdfToPptx(await linkedPdf(), { pdfium: await loadPdfium() })
    const opened = await openPptx(pptx)
    expect(getRunLinks(opened, 0).map((l) => l.target)).toEqual([
      { kind: 'url', url: 'https://example.com/docs?a=1&b=2' },
      { kind: 'slide', slideIndex: 1 },
    ])
    const slide = opened.archive.readText(opened.deck.slides[0]!.path)!
    const cell = /<a:tc>(?:(?!<\/a:tc>).)*Order form/s.exec(slide)![0]
    const id = /<a:hlinkClick[^>]*r:id="([^"]+)"/.exec(cell)![1]!
    const rels = opened.archive.readRels(opened.deck.slides[0]!.path)
    expect(rels.get(id)?.target).toBe('https://example.com/order')
  })
})
