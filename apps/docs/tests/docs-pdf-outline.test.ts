// SPDX-License-Identifier: Apache-2.0
// The Docs PDF's bookmarks (docs/spec/docs-pdf-export.md, Bookmarks).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef } from 'pdf-lib'
import { addOutline, outlineTree, sheetHeadings, sheetLinks } from '../src/web/pdf-export/outline'

// jsdom lays nothing out and has no such method
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList

/** the outline's titles as nested [title, page index, children] from a saved PDF */
async function readOutline(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes)
  const pages = pdf.getPages().map((p) => p.ref)
  const outlines = pdf.catalog.lookup(PDFName.of('Outlines'), PDFDict)
  const walk = (first: PDFRef | undefined): unknown[] => {
    const out: unknown[] = []
    for (let ref = first; ref;) {
      const item = pdf.context.lookup(ref, PDFDict)
      const dest = item.lookup(PDFName.of('Dest'), PDFArray)
      const page = pages.findIndex((p) => p === dest.get(0))
      const y = (dest.get(3) as PDFNumber).asNumber()
      out.push([
        (item.lookup(PDFName.of('Title')) as PDFHexString).decodeText(),
        page,
        y,
        walk(item.get(PDFName.of('First')) as PDFRef | undefined),
      ])
      ref = item.get(PDFName.of('Next')) as PDFRef | undefined
    }
    return out
  }
  return {
    mode: pdf.catalog.get(PDFName.of('PageMode'))?.toString(),
    items: walk(outlines.get(PDFName.of('First')) as PDFRef),
  }
}

describe('PDF bookmarks', () => {
  it('the outline nests the headings by level and points at where each starts', async () => {
    const pdf = await PDFDocument.create()
    const [one, two] = [pdf.addPage([600, 800]), pdf.addPage([600, 800])]
    addOutline(pdf, [
      { title: 'Introduction', level: 1, page: one, top: 72 },
      { title: '  Scope\n of work ', level: 2, page: one, top: 300 },
      { title: 'Details', level: 4, page: two, top: 100 },
      { title: 'Results', level: 1, page: two, top: 400 },
      { title: ' ', level: 2, page: two, top: 500 },
    ])
    const outline = await readOutline(await pdf.save())
    expect(outline.mode).toBe('/UseOutlines')
    expect(outline.items).toEqual([
      ['Introduction', 0, 728, [['Scope of work', 0, 500, [['Details', 1, 700, []]]]]],
      ['Results', 1, 400, []],
    ])
  })

  it('a document without headings gets no outline', async () => {
    const pdf = await PDFDocument.create()
    pdf.addPage()
    addOutline(pdf, [])
    expect(pdf.catalog.get(PDFName.of('Outlines'))).toBeUndefined()
    expect(outlineTree([])).toEqual([])
  })

  describe('on the sheet they stand on', () => {
    const style = document.createElement('style')
    style.textContent =
      '* { overflow-x: visible; overflow-y: visible; visibility: visible } .pv-clip { overflow-x: hidden; overflow-y: hidden } .gone { visibility: hidden }'
    /** the box an element's `data-y` gives (top, bottom), on a sheet 400 × 1000 */
    const box = (el: Element | null) => {
      const [top, bottom] = el!.closest<HTMLElement>('[data-y]')!.dataset.y!.split(',')
      return new DOMRect(0, Number(top), 400, Number(bottom) - Number(top))
    }
    beforeEach(() => {
      document.head.append(style)
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        return box(this)
      })
      vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
        return [box(this)] as unknown as DOMRectList
      })
      vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(function (this: Range) {
        return [box(this.startContainer.parentElement)] as unknown as DOMRectList
      })
    })
    afterEach(() => {
      vi.restoreAllMocks()
      style.remove()
      document.body.replaceChildren()
    })
    /** a sheet whose window shows `from` to `to` of the clone */
    const sheetOf = (from: number, to: number, clone: string, outside = '') => {
      const sheet = document.body.appendChild(document.createElement('div'))
      sheet.dataset.y = '0,1000'
      sheet.innerHTML = `<div class="pv-clip" data-y="${from},${to}"><div class="pv-content">${clone}</div></div>${outside}`
      return sheet
    }

    // measured on break2.docx: a line box starts a pixel or two above the page's window
    it('a heading behind a page break is a bookmark of the page it opens only', () => {
      const before = sheetOf(
        0,
        239,
        '<h1 data-y="126,152">Alpha</h1><h1 data-y="237.3,263.5">Beta</h1>',
      )
      const after = sheetOf(
        96,
        174,
        '<h1 data-y="-17,9">Alpha</h1><h1 data-y="94.3,120.5">Beta</h1>',
      )
      expect(sheetHeadings(before).map((h) => h.title)).toEqual(['Alpha'])
      expect(sheetHeadings(after)).toEqual([{ title: 'Beta', level: 1, top: 94.3 }])
    })

    it('a heading with the page break in it is a bookmark of the page of its words', () => {
      const heading = (y: number) =>
        `<h1 data-y="${y},${y + 60}"><span data-y="${y},${y + 26}"> </span><span data-y="${y + 30},${y + 56}">Beta</span></h1>`
      expect(sheetHeadings(sheetOf(0, 230, heading(200)))).toEqual([])
      expect(sheetHeadings(sheetOf(96, 400, heading(66)))).toEqual([
        { title: 'Beta', level: 1, top: 96 },
      ])
    })

    it('a heading the sheet hides is no bookmark of it', () => {
      expect(sheetHeadings(sheetOf(0, 500, '<h1 class="gone" data-y="100,126">Beta</h1>'))).toEqual(
        [],
      )
    })

    it('a link is on the sheet that shows its words, a note or a box outside the text too', () => {
      const link = (name: string, y: string) =>
        `<a data-y="${y}" href="https://example.org/${name}">${name}</a>`
      const sheet = sheetOf(
        96,
        174,
        `<p data-y="60,200">${link('earlier', '70,90')}${link('here', '100,120')}${link('later', '180,200')}</p>`,
        `<div class="pv-footnotes" data-y="800,900">${link('note', '820,840')}</div>`,
      )
      expect(sheetLinks(sheet).map((l) => l.url.split('/').at(-1))).toEqual(['here', 'note'])
    })
  })

  // docs/spec/docs-pdf-export.md, Markup: No Markup prints the final text, its bookmarks too
  it('No Markup bookmarks leave out deleted heading text', () => {
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = '.rev-display-none .doc-del { display: none; }'
    const sheet = document.body.appendChild(document.createElement('div'))
    sheet.className = 'rev-display-none'
    sheet.innerHTML =
      '<div class="pv-content"><h1>Offer for <span class="doc-del">Acme Secret</span><span class="doc-ins">a client</span></h1><h2>Annual<br>Report</h2><div class="doc-li" data-marker="1.1" role="heading" aria-level="2">Staff</div><div class="doc-li" data-marker="1.">Item</div></div>'
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 100,
      left: 0,
      right: 100,
      height: 20,
      width: 100,
    } as DOMRect)
    try {
      expect(sheetHeadings(sheet).map((h) => h.title)).toEqual([
        'Offer for a client',
        // a line break (Shift+Enter) keeps the words apart
        'Annual Report',
        // a numbered heading with its number, as Word names it
        '1.1 Staff',
      ])
    } finally {
      rect.mockRestore()
      sheet.remove()
      style.remove()
    }
  })
})
