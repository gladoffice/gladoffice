// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFHexString,
  decodePDFRawStream,
} from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withRenderedPage } from './rasterize'
import { createDocument, createShape, createText } from '../utils/factory'
import PageRenderer from '../components/canvas/PageRenderer.svelte'
import { pagePicture, readWords } from '@gladoffice/pdf-text'
import type { DocKind } from '../types'

// a 1 × 1 JPEG: the page picture (rendering needs a browser)
const JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  ),
  (c) => c.charCodeAt(0),
)
const EMPTY = { words: [], jpeg: JPEG, links: [], tags: { runs: [], runOf: [], links: new Map() } }
vi.mock('./rasterize', () => ({ withRenderedPage: vi.fn(async () => EMPTY) }))
vi.mock('../fonts/pdf-faces', () => ({
  pdfFonts: async () => ({
    choose: () => [{ url: 'test:font', bold: false, italic: false }],
    bytes: new Map([
      [
        'test:font',
        new Uint8Array(
          readFileSync(resolve(import.meta.dirname, '../../../ui/src/fonts/Carlito-Regular.ttf')),
        ),
      ],
    ]),
    missing: [],
  }),
}))
vi.mock('@gladoffice/fonts/picture', () => ({ pictureFonts: () => async () => false }))
vi.mock('../fonts/loader', () => ({ ensureFont: async () => {}, textFallbacks: () => [] }))
vi.mock('@gladoffice/pdf-text', async (original) => {
  const actual = await original<typeof import('@gladoffice/pdf-text')>()
  return {
    ...actual,
    readWords: vi.fn(actual.readWords),
    pagePicture: vi.fn(async () => JPEG),
    fetchSubsetWasm: async () =>
      readFileSync(
        resolve(
          import.meta.dirname,
          '../../../../node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm',
        ),
      ),
  }
})
// each wait for a painted frame, in order with the pages drawn
const steps = vi.hoisted(() => [] as string[])
vi.mock('@gladoffice/platform/yield-to-main', async (original) => ({
  ...(await original<object>()),
  nextPaint: async () => void steps.push('paint'),
}))
vi.mock('modern-screenshot', () => ({
  domToForeignObjectSvg: async () => document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  document.body.replaceChildren()
})

const { exportPdf, coveredLeaves, pdfPageGeometry } = await import('./pdf')

describe('print marks', () => {
  const page = async (marks?: boolean) => {
    const doc = createDocument({ width: 1123, height: 794 })
    doc.kind = 'design'
    doc.pages[0]!.fold = { type: 'half' }
    const blob = await exportPdf(doc, { marks })
    return (await PDFDocument.load(await blob.arrayBuffer())).getPage(0)
  }
  it('without marks the page is as before', async () => {
    const plain = await page()
    expect(plain.getMediaBox()).toMatchObject({ x: 0, y: 0 })
    expect(plain.getTrimBox()).toEqual(plain.getMediaBox())
    const marked = await page(true)
    expect(marked.getTrimBox()).toEqual(plain.getMediaBox())
    expect(marked.getMediaBox().x).toBeLessThan(0)
  })
})

it('a PDF of pages names its language and its title', async () => {
  const doc = createDocument({ width: 400, height: 300 })
  doc.name = 'Jahresbericht'
  doc.pages[0]!.elements = [
    createText({
      id: 'a',
      text: 'Die Kosten sind in diesem Jahr nicht gestiegen, und das ist gut.',
    }),
  ]
  const exported = async () =>
    PDFDocument.load(await (await exportPdf(doc)).arrayBuffer(), { updateMetadata: false })
  const lang = (pdf: PDFDocument) =>
    pdf.catalog.lookup(PDFName.of('Lang'), PDFHexString).decodeText()
  const pdf = await exported()
  expect(pdf.getTitle()).toBe('Jahresbericht')
  expect(lang(pdf)).toBe('de')
  // a hidden page is not in the file, so it does not name its language
  const [german] = doc.pages
  const english = createText({ id: 'b', text: 'The costs of the year.' })
  doc.pages = [
    { ...german!, hidden: true },
    { ...german!, id: 'de', hidden: true },
    { ...german!, id: 'en', elements: [english] },
  ]
  expect(lang(await exported())).toBe('en')
})

describe('coveredLeaves', () => {
  const box = (left: number, top: number, width: number, height: number) =>
    new DOMRect(left, top, width, height)
  it('a text box that overlaps a later element only below its lines keeps its text real', () => {
    // a slide title placeholder (y 43–223) reaches 7 px into the tables below it (y 216),
    // but its one line of text ends well above them
    const title = { rect: box(96, 43, 1728, 180), lines: [box(500, 150, 900, 60)], text: true }
    const table = { rect: box(72, 216, 864, 346), lines: [], text: false }
    const caption = { rect: box(72, 547, 576, 58), lines: [box(72, 560, 300, 30)], text: true }
    const picture = { rect: box(60, 540, 600, 40), lines: [], text: false }
    expect(coveredLeaves([title, table, caption, picture])).toEqual([caption])
  })
  it('text without measured lines falls back to its box', () => {
    const text = { rect: box(0, 0, 100, 30), lines: [], text: true }
    const shape = { rect: box(0, 0, 200, 100), lines: [], text: false }
    expect(coveredLeaves([text, shape])).toEqual([text])
    expect(coveredLeaves([shape, text])).toEqual([])
  })
})

describe('exportPdf', () => {
  it('covered text stays in the PDF picture while uncovered text remains real text', async () => {
    // jsdom has no layout or canvas. Only measurement, font IO and raster capture are
    // supplied here; word extraction, font embedding and PDF drawing run for real.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const leaf = this.closest<HTMLElement>('[data-el-id]')
      return leaf
        ? new DOMRect(
            parseFloat(leaf.style.left),
            parseFloat(leaf.style.top),
            parseFloat(leaf.style.width),
            parseFloat(leaf.style.height),
          )
        : new DOMRect(0, 0, 400, 300)
    })
    // pdf-text measures each character by its client rects; jsdom has no Range layout. A
    // leaf's whole-element range gets none, so the cover test falls back to the leaf's box.
    Range.prototype.getClientRects = function () {
      if (
        this.startContainer.nodeType !== Node.TEXT_NODE ||
        !this.startContainer.textContent?.trim()
      )
        return [] as unknown as DOMRectList
      const box = this.startContainer.parentElement!.getBoundingClientRect()
      const rect = new DOMRect(
        box.left + this.startOffset * 8,
        box.top,
        (this.endOffset - this.startOffset) * 8,
        16,
      )
      return [rect] as unknown as DOMRectList
    }
    vi.mocked(pagePicture).mockImplementationOnce(async (node) => {
      const covered = (node as HTMLElement).querySelector('[data-el-id="covered"]')!
      expect(covered.hasAttribute('data-pdf-picture-text')).toBe(true)
      expect(covered.textContent?.trim()).toBe('Covered')
      expect(covered.querySelector('[style*="transparent"]')).toBeNull()
      return JPEG
    })
    vi.mocked(withRenderedPage).mockImplementationOnce(async (_page, _w, _h, capture) => {
      const host = document.body.appendChild(document.createElement('div'))
      const app = mount(PageRenderer, {
        target: host,
        props: { page: _page, width: _w, height: _h },
      })
      flushSync()
      try {
        const node = host.firstElementChild as HTMLElement
        // This renderer also supplies the editor and PNG export.
        expect(
          [...node.querySelectorAll('[data-el-type]')].map((el) => el.getAttribute('data-el-type')),
        ).toEqual(['group', 'shape', 'text', 'text', 'shape'])
        // jsdom does not inherit font-size into the run spans.
        for (const el of node.querySelectorAll<HTMLElement>('*')) el.style.fontSize = '16px'
        const result = await capture(node)
        expect(node.querySelector('[data-pdf-picture-text]')).toBeNull()
        return result
      } finally {
        await unmount(app)
      }
    })
    const doc = createDocument({ width: 400, height: 300 })
    doc.pages[0]!.elements = [
      {
        id: 'back',
        type: 'group',
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        rotation: 0,
        opacity: 1,
        children: [
          createShape({ x: 0, y: 0, width: 200, height: 100 }),
          createText({
            id: 'covered',
            text: 'Covered',
            x: 0,
            y: 0,
            width: 100,
            height: 30,
            fontSize: 16,
            autoHeight: false,
          }),
          createText({
            id: 'uncovered',
            text: 'Uncovered',
            x: 250,
            y: 180,
            width: 100,
            height: 30,
            fontSize: 16,
            autoHeight: false,
          }),
        ],
      },
      createShape({ x: 0, y: 0, width: 200, height: 100, opacity: 0.6 }),
    ]
    const blob = await exportPdf(doc)
    const pdf = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()))
    const contents = pdf.getPage(0).node.Contents()!
    const refs = 'asArray' in contents ? contents.asArray() : [contents]
    const ops = refs
      .map((ref) => pdf.context.lookup(ref))
      .filter((s): s is PDFRawStream => s instanceof PDFRawStream)
      .map((s) => new TextDecoder().decode(decodePDFRawStream(s).decode()))
      .join('\n')
    expect(pagePicture).toHaveBeenCalledTimes(1)
    const words: Awaited<ReturnType<typeof readWords>> =
      await vi.mocked(readWords).mock.results[0]!.value
    expect(words.map((word) => word.text)).toEqual(['Uncovered'])
    // the picture, and once more over the covered text: its place in the structure
    expect(ops.match(/ Do\b/g)).toHaveLength(2)
    expect(ops.match(/\bBT\b/g)).toHaveLength(1)
    expect(ops.match(/\bBDC\b/g)).toHaveLength(2)
    expect(ops.match(/\/Artifact BMC/g)).toHaveLength(1)
    expect(pdf.catalog.has(PDFName.of('StructTreeRoot'))).toBe(true)
  })

  /** the PDF's page sizes in points, rounded to 0.01 */
  const pageSizes = async (doc: Parameters<typeof exportPdf>[0]) => {
    const pdf = await PDFDocument.load(new Uint8Array(await (await exportPdf(doc)).arrayBuffer()))
    return pdf.getPages().map((p) => {
      const box = p.getMediaBox()
      return [Math.round(box.width * 100) / 100, Math.round(box.height * 100) / 100]
    })
  }
  const blank = (kind: DocKind | undefined, width: number, height: number, heights = [0]) => ({
    ...createDocument({ width, height }),
    ...(kind ? { kind } : {}),
    pages: heights.map((h, i) => ({
      id: `p${i}`,
      background: '#fff',
      elements: [],
      ...(h ? { height: h } : {}),
    })),
  })

  it("sizes every PDF page to that page's own height, at the document's px to the inch", async () => {
    expect(await pageSizes(blank('site', 1440, 900, [3000, 0]))).toEqual([
      [1080, 2250],
      [1080, 675],
    ])
  })

  it('an A4 design exports at A4: 595.28 × 841.89 pt', async () => {
    const [[w, h]] = (await pageSizes(blank('design', 794, 1123))) as [[number, number]]
    expect(Math.abs(w - 595.28)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(h - 841.89)).toBeLessThanOrEqual(0.5)
    // a document saved before kinds is a design
    expect(await pageSizes(blank(undefined, 794, 1123))).toEqual([[595.5, 842.25]])
  })

  it('a US Letter design exports at 612 × 792 pt', async () => {
    expect(await pageSizes(blank('design', 816, 1056))).toEqual([[612, 792]])
    // the other paper presets at their real size, within half a point
    for (const [w, h, wPt, hPt] of [
      [1123, 1587, 841.89, 1190.55], // A3
      [559, 794, 419.53, 595.28], // A5
      [397, 559, 297.64, 419.53], // A6
      [816, 1344, 612, 1008], // US Legal
      [1056, 1632, 792, 1224], // Tabloid
    ] as const) {
      const [[pw, ph]] = (await pageSizes(blank('design', w, h))) as [[number, number]]
      expect([Math.abs(pw - wPt) <= 0.5, Math.abs(ph - hPt) <= 0.5]).toEqual([true, true])
    }
  })

  it("a deck's PDF page is its PowerPoint slide size", async () => {
    // 1920 × 1080 px at 6350 EMU a px: PowerPoint's 16:9, 13.333 × 7.5 in
    expect(await pageSizes(blank('deck', 1920, 1080))).toEqual([[960, 540]])
    // an imported 4:3 deck (9144000 × 6858000 EMU): 10 × 7.5 in
    expect(await pageSizes(blank('deck', 1440, 1080))).toEqual([[720, 540]])
  })

  it('no PDF page side passes 200 in', async () => {
    const [[w, h]] = (await pageSizes(blank('site', 1440, 900, [40000]))) as [[number, number]]
    expect(h).toBeCloseTo(14400, 1)
    expect(w).toBeCloseTo((1440 / 40000) * 14400, 1)
    for (const kind of ['design', 'site', 'app', 'video', 'deck'] as const)
      for (const [pw, ph] of await pageSizes(blank(kind, 2560, 1080, [0, 19200, 30000])))
        expect(Math.max(pw!, ph!)).toBeLessThanOrEqual(14400)
  })

  it('the page picture is never coarser than 288 dpi at 2×', async () => {
    // dots per PDF inch of the page picture: its pixels over the page's points × 72
    const doc = (kind: DocKind) => ({ kind, width: 1, height: 1, pages: [] })
    const dpi = (kind: DocKind, w: number, h: number, scale?: number) => {
      const g = pdfPageGeometry(doc(kind), w, h, scale)
      return (g.pictureScale * w) / ((g.ptPerPx * w) / 72)
    }
    for (const kind of ['design', 'site', 'app', 'video', 'deck'] as const) {
      expect(dpi(kind, 794, 1123)).toBeCloseTo(288, 6)
      expect(dpi(kind, 1920, 1080, 1)).toBeCloseTo(144, 6)
      expect(dpi(kind, 1920, 1080, 3)).toBeCloseTo(432, 6)
    }
    // before: 2 picture px a page px on every kind; now never fewer (a deck keeps 2, the
    // others draw 3 so the bigger page keeps its density)
    expect(pdfPageGeometry(doc('deck'), 1920, 1080).pictureScale).toBe(2)
    expect(pdfPageGeometry(doc('design'), 794, 1123).pictureScale).toBe(3)
    // a long page stays within the canvas limits, and never below what it had before
    // with print marks the paper beside the page counts towards the PDF's longest side
    expect(pdfPageGeometry(doc('design'), 19200, 1000, 2, 57).ptPerPx * 19200).toBeCloseTo(14343, 6)
    const long = pdfPageGeometry(doc('site'), 1440, 15000)
    expect(15000 * long.pictureScale).toBeLessThanOrEqual(32767)
    expect(long.pictureScale).toBeGreaterThanOrEqual(2)
    const big = pdfPageGeometry(doc('design'), 8000, 8000)
    expect(8000 * 8000 * big.pictureScale ** 2).toBeLessThanOrEqual(268_435_456)
    expect(big.pictureScale).toBeGreaterThanOrEqual(2)
  })

  it('draws the page picture at the dpi scale', async () => {
    vi.mocked(withRenderedPage).mockImplementationOnce(async (_page, _w, _h, draw) =>
      draw(document.createElement('div')),
    )
    await exportPdf(blank('design', 794, 1123))
    expect(vi.mocked(pagePicture).mock.calls[0]![2]).toBe(3)
  })

  it('PDF links preserve Unicode paths and unmatched parentheses', async () => {
    // jsdom has no layout: each element's box is its own style box, the page's is the page
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const leaf = this.closest<HTMLElement>('[data-el-id]')
      return leaf
        ? new DOMRect(
            parseFloat(leaf.style.left),
            parseFloat(leaf.style.top),
            parseFloat(leaf.style.width),
            parseFloat(leaf.style.height),
          )
        : new DOMRect(0, 0, 400, 300)
    })
    Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
    // jsdom has no CSS.escape; the ids here need no escaping
    vi.stubGlobal('CSS', { escape: (id: string) => id })
    vi.mocked(withRenderedPage).mockImplementationOnce(async (page, w, h, capture) => {
      const host = document.body.appendChild(document.createElement('div'))
      const app = mount(PageRenderer, { target: host, props: { page, width: w, height: h } })
      flushSync()
      try {
        return await capture(host.firstElementChild as HTMLElement)
      } finally {
        await unmount(app)
      }
    })
    const linked = (x: number, y: number, link: { url: string } | { page: string }) =>
      Object.assign(createShape({ x, y, width: 100, height: 50 }), { link })
    const doc = { ...createDocument({ width: 400, height: 300 }), kind: 'deck' as const }
    doc.pages[0]!.elements = [
      linked(20, 30, { url: 'https://example.com/東京' }),
      linked(200, 100, { url: 'mailto:team@example.com' }),
      linked(250, 200, { url: 'javascript:alert(1)' }),
      linked(20, 200, { page: 'gone' }),
      createText({ x: -900, text: 'Off the page', link: { url: 'https://example.com/off' } }),
      createText({
        ...{ x: 0, y: 0, width: 100, height: 50, opacity: 0 },
        text: 'Confidential draft',
        link: { url: 'https://example.com/area' },
      }),
      {
        id: 'group',
        type: 'group',
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        rotation: 0,
        opacity: 1,
        children: [linked(140, 220, { url: 'http://example.com/search?q=1)' })],
      },
    ]
    const pdf = await PDFDocument.load(new Uint8Array(await (await exportPdf(doc)).arrayBuffer()))
    const page = pdf.getPage(0)
    // a deck is 144 px to the inch: half a point a px, and PDF's y runs up from the bottom
    expect(page.getMediaBox()).toMatchObject({ width: 200, height: 150 })
    const annots = page.node
      .Annots()!
      .asArray()
      .map((ref) => pdf.context.lookup(ref) as PDFDict)
    const links = annots.map((annot) => ({
      subtype: annot.get(PDFName.of('Subtype'))!.toString(),
      rect: (annot.get(PDFName.of('Rect')) as PDFArray)
        .asArray()
        .map((n) => (n as PDFNumber).asNumber()),
      url: (
        (annot.get(PDFName.of('A')) as PDFDict).get(PDFName.of('URI')) as PDFHexString
      ).decodeText(),
    }))
    // a transparent text is not told
    expect((annots.at(-2)!.get(PDFName.of('Contents')) as PDFHexString).decodeText()).toBe(
      'https://example.com/area',
    )
    expect(links).toEqual([
      { subtype: '/Link', rect: [10, 110, 60, 135], url: 'https://example.com/%E6%9D%B1%E4%BA%AC' },
      { subtype: '/Link', rect: [100, 75, 150, 100], url: 'mailto:team@example.com' },
      { subtype: '/Link', rect: [0, 125, 50, 150], url: 'https://example.com/area' },
      { subtype: '/Link', rect: [70, 15, 120, 40], url: 'http://example.com/search?q=1)' },
    ])
    vi.unstubAllGlobals()
  })

  it('links to slides, and links of single words on each of their lines, work in the PDF', async () => {
    const doc = { ...createDocument({ width: 400, height: 300 }), kind: 'deck' as const }
    doc.pages = ['one', 'two'].map((id) => ({ ...structuredClone(doc.pages[0]!), id }))
    const box = (x: number, y: number) => new DOMRect(x, y, 100, 20)
    doc.pages[0]!.elements = [createText({ id: 'b' }), createText({ id: 'c', opacity: 0 })]
    Range.prototype.getClientRects = () => [box(200, 100)] as unknown as DOMRectList
    const whole = new DOMRect(0, 0, 400, 300)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(whole)
    vi.mocked(withRenderedPage).mockImplementation(async (page, _w, _h, capture) => {
      // a style is computed only in the document
      const node = document.body.appendChild(document.createElement('div'))
      if (page.id === 'one')
        node.innerHTML =
          '<div data-el-id="a" data-link-page="two"></div><div data-el-id="b"><span data-link-url="tel:+31104653995">two lines</span></div><div data-el-id="c" style="opacity:0"><span data-link-url="https://example.com/">unseen</span></div>'
      const [slide, words, unseen] = node.querySelectorAll('[data-link-page],[data-link-url]')
      if (unseen) unseen.getClientRects = () => [box(0, 0)] as unknown as DOMRectList
      if (slide) slide.getBoundingClientRect = () => box(20, 40)
      if (words)
        words.getClientRects = () => [box(200, 100), box(20, 120)] as unknown as DOMRectList
      return await capture(node)
    })
    const pdf = await PDFDocument.load(new Uint8Array(await (await exportPdf(doc)).arrayBuffer()))
    const links = pdf
      .getPage(0)
      .node.Annots()!
      .asArray()
      .map((ref) => pdf.context.lookup(ref) as PDFDict)
    expect(links.map((l) => l.get(PDFName.of('Rect'))!.toString())).toEqual([
      '[ 10 120 60 130 ]',
      '[ 100 90 150 100 ]',
      '[ 10 80 60 90 ]',
    ])
    expect((links[0]!.get(PDFName.of('Dest')) as PDFArray).get(0)).toBe(pdf.getPage(1).ref)
    expect(links[1]!.get(PDFName.of('A'))).toBeDefined()
  })

  it("each PDF page's progress paints before the next page is drawn", async () => {
    vi.mocked(withRenderedPage).mockImplementation(async () => {
      steps.push('draw')
      return EMPTY
    })
    steps.length = 0
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages = [0, 1].map((i) => ({ ...structuredClone(doc.pages[0]!), id: `p${i}` }))
    await exportPdf(doc, { onProgress: (done, total) => steps.push(`${done}/${total}`) })
    expect(steps).toEqual(['draw', '1/2', 'paint', 'draw', '2/2', 'paint'])
  })
})
