// SPDX-License-Identifier: Apache-2.0
// The Docs PDF's bookmarks (docs/spec/docs-pdf-export.md, Bookmarks).
import { describe, expect, it, vi } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef } from 'pdf-lib'
import { addOutline, outlineTree, sheetHeadings } from '../src/web/pdf-export/outline'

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
