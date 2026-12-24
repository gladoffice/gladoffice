// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { analyzeExtractedPages, convertExtractedPagesToDocx } from '../../src/glad/convert-pages'
import { rebuildPptx } from '../../src/rebuild-pptx'
import { rebuildXlsx } from '../../src/rebuild-xlsx'
import type { ExtractedPage } from '../../src/extract'
import type { PdfChar, RawPath } from '../../src/ir'
import { mkText } from '../helpers/chars'

/** a Letter page (612 × 792 pt) with a heading, two body lines and a shaded panel */
function syntheticPage(index = 0): ExtractedPage {
  const font = { fontFamily: 'Source Sans 3' }
  const chars: PdfChar[] = [
    ...mkText('Quarterly report', 72, { ...font, y: 700, fontSize: 24, fontWeight: 700 }).chars,
    ...mkText('The first line of the body text runs here.', 72, { ...font, y: 660 }).chars,
    ...mkText('A second line follows right below it.', 72, { ...font, y: 646 }).chars,
  ]
  const panel: RawPath = {
    subpaths: [
      {
        points: [
          { x: 0, y: 760 },
          { x: 612, y: 760 },
          { x: 612, y: 792 },
          { x: 0, y: 792 },
        ],
        closed: true,
        hasCurves: false,
      },
    ],
    filled: true,
    stroked: false,
    fillColor: '1f4e79',
    strokeColor: '000000',
    strokeWidth: 0,
    z: 0,
  }
  return {
    index,
    widthPt: 612,
    heightPt: 792,
    rotation: 0,
    chars,
    images: [],
    paths: [panel],
    degraded: false,
    scanned: false,
    hasStructTree: false,
    vectorRegions: [],
    badUnicodeRatio: 0,
  }
}

describe('convertExtractedPagesToDocx', () => {
  it('writes a valid docx from a synthetic extracted page', async () => {
    const out = await convertExtractedPagesToDocx([syntheticPage()])
    expect(out.pages).toBe(1)
    expect(out.pageResults[0]?.status).toBe('ok')
    const zip = await JSZip.loadAsync(out.docx)
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('Quarterly report')
    expect(xml).toContain('The first line of the body text runs here.')
    // Letter: 8.5 × 11 in = 12240 × 15840 twips
    expect(xml).toMatch(/<w:pgSz [^>]*w:w="12240"[^>]*w:h="15840"/)
    expect(xml).toContain('w:ascii="Source Sans 3"')
    expect(xml).toMatch(/<w:b\/>/)
  })

  it('needs no fallback render while every page converts', () => {
    const doc = analyzeExtractedPages([syntheticPage(0), syntheticPage(1)])
    expect(doc.irPages).toHaveLength(2)
    expect(doc.irPages.every((p) => !p.degraded && !p.render)).toBe(true)
  })

  it('asks the caller for the bitmap of a page that degrades', () => {
    const page = syntheticPage()
    // the extraction lost the page's text: the content-lost guard ships its bitmap
    page.textLost = true
    const render = {
      data: new Uint8Array([1]),
      mime: 'image/png' as const,
      pixelWidth: 1,
      pixelHeight: 1,
    }
    const asked: number[] = []
    const doc = analyzeExtractedPages([page], {
      renderPage: (i) => (asked.push(i), render),
    })
    expect(asked).toEqual([0])
    expect(doc.pageResults[0]).toMatchObject({ status: 'degraded', reason: 'content-lost' })
    expect(doc.irPages[0]?.render).toBe(render)
  })

  it('keeps a page coloured edge to edge when the graphics guard is off', () => {
    const dark = (): ExtractedPage => {
      const page = syntheticPage()
      page.paths = [
        {
          ...page.paths[0]!,
          subpaths: [
            {
              points: [
                { x: 0, y: 0 },
                { x: 612, y: 0 },
                { x: 612, y: 792 },
                { x: 0, y: 792 },
              ],
              closed: true,
              hasCurves: false,
            },
          ],
          fillColor: '233D48',
        },
      ]
      return page
    }
    const render = {
      data: new Uint8Array([1]),
      mime: 'image/png' as const,
      pixelWidth: 1,
      pixelHeight: 1,
    }
    const guarded = analyzeExtractedPages([dark()], { renderPage: () => render })
    expect(guarded.pageResults[0]).toMatchObject({ status: 'degraded', reason: 'graphics-lost' })
    const kept = analyzeExtractedPages([dark()], { renderPage: () => render, graphicsGuard: false })
    expect(kept.pageResults[0]?.status).toBe('ok')
    expect(kept.irPages[0]?.bgColor).toBe('233D48')
  })

  it('writes the page colour as a picture behind the page when asked', async () => {
    const coloured = (): ExtractedPage => {
      const page = syntheticPage()
      page.paths.push({
        ...page.paths[0]!,
        subpaths: [
          {
            points: [
              { x: 0, y: 0 },
              { x: 612, y: 0 },
              { x: 612, y: 792 },
              { x: 0, y: 792 },
            ],
            closed: true,
            hasCurves: false,
          },
        ],
        fillColor: '9E3E27',
        z: -1,
      })
      return page
    }
    const documentXml = async (docx: Uint8Array) =>
      (await JSZip.loadAsync(docx)).file('word/document.xml')!.async('string')
    const asColour = await convertExtractedPagesToDocx([coloured()], { graphicsGuard: false })
    expect(await documentXml(asColour.docx)).toContain('<w:background w:color="9E3E27"')
    const asPicture = await convertExtractedPagesToDocx([coloured()], {
      graphicsGuard: false,
      pageColorAsPicture: true,
    })
    const xml = await documentXml(asPicture.docx)
    expect(xml).not.toContain('<w:background')
    // a behind-the-text picture pinned to the page's corner, the page's size
    expect(xml).toMatch(
      /<wp:anchor [^>]*behindDoc="1"[^>]*>.*?<wp:positionH relativeFrom="page"><wp:posOffset>0<\/wp:posOffset>.*?<wp:extent cx="7772400" cy="10058400"\/>/s,
    )
  })
})

describe('running headers on targets without a header seat', () => {
  /** three Letter pages, each topped by "Harbour letter, page N" over one body line */
  const letterPages = (): ExtractedPage[] =>
    [0, 1, 2].map((i) => ({
      ...syntheticPage(i),
      paths: [],
      chars: [
        ...mkText(`Harbour letter, page ${i + 1}`, 72, { y: 760 }).chars,
        ...mkText('The harbour master writes about lanterns and tides.', 72, { y: 600 }).chars,
      ],
    }))

  it('a PDF page’s running header stays on its slide in PowerPoint', async () => {
    const doc = analyzeExtractedPages(letterPages(), { absoluteLayout: true })
    const zip = await JSZip.loadAsync(await rebuildPptx(doc.irPages))
    for (const n of [1, 2, 3]) {
      const xml = await zip.file(`ppt/slides/slide${n}.xml`)!.async('string')
      expect(xml).toContain(`Harbour letter, page ${n}`)
      expect(xml).toContain('lanterns and tides')
    }
  })

  it('Excel carries the running header as each sheet’s print header, page number as &P', async () => {
    const doc = analyzeExtractedPages(letterPages(), { cellData: true })
    const { xlsx } = await rebuildXlsx(doc.irPages, doc.furnitureHf)
    const zip = await JSZip.loadAsync(xlsx)
    const sheets = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    expect(sheets.length).toBeGreaterThan(0)
    for (const name of sheets) {
      const xml = await zip.file(name)!.async('string')
      expect(xml).toContain('Harbour letter, page &amp;P')
    }
  })

  it('Word still takes the running header as its page header with a PAGE field', () => {
    const doc = analyzeExtractedPages(letterPages())
    expect(doc.furnitureHf.some((hf) => hf.pageNo && hf.text.startsWith('Harbour letter'))).toBe(
      true,
    )
  })
})
