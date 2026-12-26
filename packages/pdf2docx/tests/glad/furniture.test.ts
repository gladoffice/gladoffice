// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import { convertPdfToDocx } from '../../src'
import { detectFurniture, HF_PAGE_MARK, type FurniturePage } from '../../src/analyze/furniture'
import type { PdfChar } from '../../src/ir'
import { mkText } from '../helpers/chars'
import { loadPdfium } from '../helpers/wasm'

const HEIGHT = 792

function pageOf(index: number, ...lineChars: PdfChar[][]): FurniturePage {
  return { index, heightPt: HEIGHT, chars: lineChars.flat() }
}

const header = (text: string) => mkText(text, 72, { y: HEIGHT - 40 }).chars
const footer = (text: string) => mkText(text, 280, { y: 40 }).chars
const body = (text: string, y = 400) => mkText(text, 72, { y }).chars

const line = (text: string, y: number) => mkText(text, 72, { y }).chars

describe('page numbers', () => {
  it('recognises page numbers on the outside of facing pages', () => {
    const pages = [0, 1, 2, 3].map((i) =>
      pageOf(i, body('Text'), mkText(String(i + 1), i % 2 ? 72 : 530, { y: 40 }).chars),
    )
    expect(detectFurniture(pages).hf).toMatchObject([{ band: 'bottom', text: HF_PAGE_MARK }])
  })

  it('keeps the page field beside a repeated line closer to the edge', () => {
    const pages = [0, 1, 2].map((i) =>
      pageOf(
        i,
        header('ACME'),
        line(String(i + 1), HEIGHT - 60),
        body('Text'),
        line(String(i + 1), 60),
        footer('Confidential'),
      ),
    )
    const { hf } = detectFurniture(pages)
    expect(hf.map((h) => h.text)).toEqual([HF_PAGE_MARK, 'ACME', HF_PAGE_MARK, 'Confidential'])
  })

  it('recognises 9 to 10 at a fixed left edge, centre or right edge', () => {
    for (const shift of [0, 8, 16]) {
      const pages = Array.from({ length: 10 }, (_, i) => {
        const x = i < 9 ? 280 : 280 - shift
        return pageOf(i, body('Text'), mkText(String(i + 1), x, { y: 40, fontSize: 32 }).chars)
      })
      expect(detectFurniture(pages).droppedLines).toBe(10)
    }
  })

  it('starts the page footer on page two after a cover', () => {
    const pages = [
      pageOf(0, body('Cover')),
      ...[1, 2, 3].map((i) => pageOf(i, body('Text'), footer(String(i + 1)))),
    ]
    expect(detectFurniture(pages).hf).toMatchObject([
      { band: 'bottom', text: HF_PAGE_MARK, coversFirstPage: false },
    ])
  })

  it('Word keeps running row numbers in the body', async () => {
    const pdf = await PDFDocument.create()
    for (const n of [1, 2, 3]) {
      const page = pdf.addPage([612, HEIGHT])
      page.drawText('Sales by region', { x: 72, y: 400 })
      page.drawText(String(n), { x: 72, y: 80 })
      page.drawText(String(n), { x: 280, y: 40 })
    }
    const { docx } = await convertPdfToDocx(await pdf.save(), { pdfium: await loadPdfium() })
    const zip = await JSZip.loadAsync(docx)
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml.replace(/<[^>]+>/g, ' ').match(/\d+/g)).toEqual(['1', '2', '3'])
  })

  it('keeps a number that moves across the page as it counts', () => {
    const pages = [0, 1, 2].map((i) =>
      pageOf(i, body('Text'), mkText(String(i + 1), 100 * (i + 1), { y: 40 }).chars),
    )
    expect(detectFurniture(pages).droppedLines).toBe(0)
  })
})

describe('detectFurniture: what leaves the page', () => {
  it('treats a line repeated at the top of both pages of a two-page document as its header', () => {
    const pages = [0, 1].map((i) => pageOf(i, header('ACME Corp Confidential'), body(`p${i}`)))
    const { drop, hf } = detectFurniture(pages)
    expect(drop.every((s) => s.size > 0)).toBe(true)
    expect(hf).toEqual([expect.objectContaining({ band: 'top', text: 'ACME Corp Confidential' })])
  })

  it('a two-page letterhead loses only the lines that became the header', () => {
    const head = [
      'ACME LTD',
      '12 High Street',
      'London N1 1AA',
      'Tel 020 7946 0000',
      'VAT 123456789',
    ]
    const { drop, hf } = detectFurniture(
      [0, 1].map((i) =>
        pageOf(
          i,
          ...head.map((text, n) => line(text, HEIGHT - 22 - n * 14)),
          body(`Receipt ${i + 1}`),
        ),
      ),
    )
    for (const page of drop) {
      const dropped = [...page].map((c) => c.text).join('')
      expect(dropped).toBe(hf.map((h) => h.text).join(''))
    }
  })

  it('only numbers that count with the pages are page numbers without a seat', () => {
    const dropped = (...numbers: string[]) =>
      detectFurniture(numbers.map((n, i) => pageOf(i, footer(n), body(`Body ${'q'.repeat(i)}`))))
        .droppedLines
    expect(dropped('i', 'ii', 'iii', 'iv', '1', '2', '3')).toBe(7)
    expect(dropped('Page 7 of 20', 'Page 8 of 20', 'Page 9 of 20')).toBe(3)
    expect(dropped('2024', '2024')).toBe(0)
    expect(dropped('250', '1200', '40')).toBe(0)
  })
})
