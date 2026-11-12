// SPDX-License-Identifier: Apache-2.0
// From the design editor (MIT, same author as GladOffice); see NOTICE.
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withRenderedPage } from './rasterize'
import { createDocument, createShape, createText } from '../utils/factory'
import PageRenderer from '../components/canvas/PageRenderer.svelte'
import { pagePicture, readWords } from '@gladoffice/pdf-text'

// a 1 × 1 JPEG: the page picture (rendering needs a browser)
const JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  ),
  (c) => c.charCodeAt(0),
)
vi.mock('./rasterize', () => ({
  withRenderedPage: vi.fn(async () => ({ words: [], jpeg: JPEG, links: [] })),
}))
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

const { exportPdf, coveredLeaves } = await import('./pdf')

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
    Range.prototype.getBoundingClientRect = function () {
      if (!this.startContainer.textContent?.trim()) return new DOMRect()
      const box = this.startContainer.parentElement!.getBoundingClientRect()
      return new DOMRect(
        box.left + this.startOffset * 8,
        box.top,
        (this.endOffset - this.startOffset) * 8,
        16,
      )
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
    expect(ops.match(/ Do\b/g)).toHaveLength(1)
    expect(ops.match(/\bBT\b/g)).toHaveLength(1)
  })

  it("sizes every PDF page to that page's own height, at 144 px to the inch", async () => {
    const blob = await exportPdf({
      schema: 3,
      id: 'd',
      name: 'd',
      width: 1440,
      height: 900,
      createdAt: 0,
      updatedAt: 0,
      pages: [
        { id: 'a', background: '#fff', elements: [], height: 3000 },
        { id: 'b', background: '#fff', elements: [] },
      ],
    })
    const pdf = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()))
    expect(pdf.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([
      [720, 1500],
      [720, 450],
    ])
  })

  it("each PDF page's progress paints before the next page is drawn", async () => {
    vi.mocked(withRenderedPage).mockImplementation(async () => {
      steps.push('draw')
      return { words: [], jpeg: JPEG, links: [] }
    })
    steps.length = 0
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages = [0, 1].map((i) => ({ ...structuredClone(doc.pages[0]!), id: `p${i}` }))
    await exportPdf(doc, { onProgress: (done, total) => steps.push(`${done}/${total}`) })
    expect(steps).toEqual(['draw', '1/2', 'paint', 'draw', '2/2', 'paint'])
  })
})
