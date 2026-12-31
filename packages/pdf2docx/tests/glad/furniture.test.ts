// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { PDFDict, PDFDocument, PDFName, PDFOperator, PDFOperatorNames, type PDFRef } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { convertPdfToDocx } from '../../src'
import { detectFurniture, type FurniturePage } from '../../src/analyze/furniture'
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

  it('page numbers from another number, or i, ii, iii, become a PAGE field that counts as they do', async () => {
    const convert = async (numbers: string[], sizes: [number, number][] = []) => {
      const doc = await PDFDocument.create()
      for (const [at, number] of numbers.entries()) {
        const page = doc.addPage(sizes[at] ?? [612, 792])
        page.drawText(`Body ${'q'.repeat(at + 1)}`, { x: 72, y: 400, size: 11 })
        if (number) page.drawText(number, { x: 300, y: 40, size: 11 })
      }
      const { docx } = await convertPdfToDocx(await doc.save(), { pdfium: await loadPdfium() })
      const zip = await JSZip.loadAsync(docx)
      const xml = await zip.file('word/document.xml')!.async('string')
      const footers = await Promise.all(zip.file(/footer\d*\.xml$/).map((f) => f.async('string')))
      return {
        numbering: xml.match(/<w:pgNumType[^>]*>/g) ?? [],
        footer: footers.join(''),
        firstSection: xml.slice(0, xml.indexOf('<w:sectPr')),
      }
    }
    const rows = await convert(['101', '102', '103'])
    expect(rows.numbering).toEqual(['<w:pgNumType w:start="101"/>'])
    expect(rows.footer).toMatch(/PAGE/)
    const words = await convert(['Page 7 of 20', 'Page 8 of 20', 'Page 9 of 20'])
    expect(words.numbering).toEqual(['<w:pgNumType w:start="7"/>'])
    expect(words.footer).toContain('of 20')
    expect((await convert(['', '1', '2', '3', '4', '5'])).numbering).toEqual([
      '<w:pgNumType w:start="0"/>',
    ])
    // a later section goes on in the same format
    const landscape: [number, number] = [792, 612]
    expect((await convert(['i', 'ii', 'iii'], [[612, 792], landscape])).numbering).toEqual([
      '<w:pgNumType w:fmt="lowerRoman" w:start="1"/>',
      '<w:pgNumType w:fmt="lowerRoman"/>',
      '<w:pgNumType w:fmt="lowerRoman"/>',
    ])
    expect((await convert(['xxxv', 'xxxvi', 'xxxvii', 'xxxviii'])).numbering).toEqual([
      '<w:pgNumType w:fmt="lowerRoman" w:start="35"/>',
    ])
    expect((await convert(['1', '2', '3'])).numbering).toEqual([])
    const parts = await convert(['i', 'ii', '1', '2', '3'])
    expect(parts.numbering).toEqual([
      '<w:pgNumType w:fmt="lowerRoman" w:start="1"/>',
      '<w:pgNumType w:start="1"/>',
    ])
    expect(parts.footer).toMatch(/PAGE/)
    // the first page of a part shows no number
    const opener = await convert(['i', 'ii', 'iii', 'iv', '', '2', '3', '4'])
    expect(opener.numbering.at(-1)).toBe('<w:pgNumType w:start="1"/>')
    expect(opener.firstSection).toMatch(/Body qqqq</)
    expect(opener.firstSection).not.toMatch(/Body qqqqq/)
    // one page alone does not show how its number counts, and one footer has one text
    expect((await convert(['i', 'ii', 'iii', 'iv', '1'])).numbering).toEqual([])
    expect((await convert(['i', 'ii', '- 1 -', '- 2 -'])).numbering).toEqual([])
  })

  it('page numbers start anew on a page that is blank, holds only its number or ends a paragraph', async () => {
    const prose = Array.from(
      { length: 46 },
      (_, i) => `a full line of prose ${'abcdefghij'[i % 10]} that goes on`,
    )
    const convert = async (pages: [number: string, lines: string[]][]) => {
      const doc = await PDFDocument.create()
      for (const [number, lines] of pages) {
        const page = doc.addPage([612, 792])
        for (const [i, text] of lines.entries())
          page.drawText(text, { x: 72, y: 690 - 13 * i, size: 11 })
        if (number) page.drawText(number, { x: 300, y: 40, size: 11 })
      }
      const { docx } = await convertPdfToDocx(await doc.save(), { pdfium: await loadPdfium() })
      const zip = await JSZip.loadAsync(docx)
      const xml = await zip.file('word/document.xml')!.async('string')
      const second = xml.slice(xml.indexOf('</w:sectPr>'))
      return {
        numbering: xml.match(/<w:pgNumType[^>]*>/g),
        // what stands before the page break to the part's second page
        firstPage: second.slice(second.indexOf('</w:p>') + 6, second.indexOf('<w:pageBreakBefore')),
      }
    }
    const numbering = [
      '<w:pgNumType w:fmt="lowerRoman" w:start="1"/>',
      '<w:pgNumType w:start="1"/>',
    ]
    const roman: [string, string[]][] = ['i', 'ii', 'iii', 'iv'].map((n) => [n, [`Body ${n}`]])
    const rest: [string, string[]][] = ['2', '3', '4'].map((n) => [n, [`Text ${n}`]])
    const firstPages: [string, string[]][] = [
      ['', []],
      ['1', []],
    ]
    for (const first of firstPages) {
      const result = await convert([...roman, first, ...rest])
      expect(result.numbering).toEqual(numbering)
      expect(result.firstPage).toContain('</w:p>')
    }
    const tail = await convert([
      ['i', ['Preface']],
      ['ii', prose],
      ['1', prose.slice(0, 3)],
      ...rest,
    ])
    expect(tail.numbering).toEqual(numbering)
    expect(tail.firstPage).toContain('</w:p>')
  })

  it('a numbering of its own never runs on over pages numbered in another way, nor onto a cover', () => {
    const low = (text: string) => mkText(text, 280, { y: 60 }).chars
    const numbered = (pages: PdfChar[][]) =>
      detectFurniture(pages.map((chars, i) => ({ index: i, heightPt: HEIGHT, chars }))).hf
    const page = (i: number, foot: PdfChar[]) => [...foot, ...body(`Body ${'q'.repeat(i)}`)]
    const five = ['5', '6', '7', '8'].map((n, i) => page(i, footer(n)))
    expect(numbered([...five, page(4, low('1'))])).toEqual([])
    // a cover that is a picture alone has no text to number
    const cover = numbered([[], ...['1', '2', '3', '4'].map((n, i) => page(i, footer(n)))])
    expect(cover).toMatchObject([{ numbering: { start: 0 }, coversFirstPage: false }])
  })

  it('a tagged number that counts with the pages stays in the text', async () => {
    const convert = async (inTree: boolean, numbers = [2022, 2023, 2024]) => {
      const doc = await PDFDocument.create()
      const ctx = doc.context
      const root = ctx.register(ctx.obj({ Type: 'StructTreeRoot' }))
      doc.catalog.set(PDFName.of('StructTreeRoot'), root)
      doc.catalog.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }))
      const kids: PDFRef[] = []
      const parents: (number | PDFRef[])[] = []
      for (const [at, number] of numbers.entries()) {
        const page = doc.addPage([612, 792])
        page.node.set(PDFName.of('StructParents'), ctx.obj(at))
        const refs = [0, 1].map((id) =>
          ctx.register(ctx.obj({ Type: 'StructElem', S: 'P', K: id, P: root, Pg: page.ref })),
        )
        kids.push(...refs)
        parents.push(at, refs)
        const draw = (id: number, text: string, y: number, artifact: boolean) => {
          page.pushOperators(
            PDFOperator.of(
              artifact
                ? PDFOperatorNames.BeginMarkedContent
                : PDFOperatorNames.BeginMarkedContentSequence,
              artifact ? ['/Artifact'] : ['/P', `<</MCID ${id}>>`],
            ),
          )
          page.drawText(text, { x: 72, y, size: 11 })
          page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent))
        }
        draw(0, `Results ${'q'.repeat(at + 1)}`, 400, false)
        draw(1, String(number), 740, !inTree)
      }
      ctx.lookup(root, PDFDict).set(PDFName.of('K'), ctx.obj(kids))
      ctx.lookup(root, PDFDict).set(PDFName.of('ParentTree'), ctx.obj({ Nums: parents }))
      const { docx } = await convertPdfToDocx(await doc.save(), { pdfium: await loadPdfium() })
      const xml = await (await JSZip.loadAsync(docx)).file('word/document.xml')!.async('string')
      return xml.replace(/<w:pgNumType[^>]*>/g, '')
    }
    const tagged = await convert(true)
    const artifact = await convert(false)
    for (const year of ['2022', '2023', '2024']) {
      expect(tagged).toContain(year)
      expect(artifact).not.toContain(year)
    }
    // one of them is not its page's number: a header that counts the pages cannot stand for it
    expect(await convert(true, [1, 57, 3, 4])).toContain('57')
  })
})
