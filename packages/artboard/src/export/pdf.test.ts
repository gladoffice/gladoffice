// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withRenderedPage } from './rasterize'
import { createDocument, createShape, createText } from '../utils/factory'
import PageRenderer from '../components/canvas/PageRenderer.svelte'

// a 1 × 1 JPEG: the page picture (rendering needs a browser)
const JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  ),
  (c) => c.charCodeAt(0),
)
vi.mock('./rasterize', () => ({
  withRenderedPage: vi.fn(async () => ({ layers: [{ words: [], image: JPEG }], links: [] })),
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
vi.mock('@gladoffice/pdf-text', async (original) => ({
  ...(await original<typeof import('@gladoffice/pdf-text')>()),
  pagePicture: async () => JPEG,
  fetchSubsetWasm: async () =>
    readFileSync(
      resolve(import.meta.dirname, '../../../../node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm'),
    ),
}))
vi.mock('modern-screenshot', () => ({
  domToForeignObjectSvg: async () => document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
  domToCanvas: async () => ({
    toDataURL: () =>
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
  }),
}))

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

const { exportPdf } = await import('./pdf')

describe('exportPdf', () => {
  it('earlier shape text renders before later shapes in PDF', async () => {
    // jsdom has no layout or canvas. Only measurement, font IO and raster capture are
    // supplied here; word extraction, font embedding and PDF drawing run for real.
    const rect = () => new DOMRect(0, 0, 400, 300)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(rect)
    Range.prototype.getBoundingClientRect = function () {
      if (!this.startContainer.textContent?.trim()) return new DOMRect()
      return new DOMRect(10 + this.startOffset * 8, 10, (this.endOffset - this.startOffset) * 8, 16)
    }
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
        ).toEqual(['group', 'shape', 'text', 'shape'])
        // jsdom does not inherit font-size into the run spans.
        for (const el of node.querySelectorAll<HTMLElement>('*')) el.style.fontSize = '16px'
        return await capture(node)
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
        width: 200,
        height: 100,
        rotation: 0,
        opacity: 1,
        children: [createShape(), createText({ text: 'Earlier', fontSize: 16, autoHeight: false })],
      },
      createShape({ opacity: 0.6 }),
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
    expect(ops).toMatch(/ Do\b[\s\S]*\bBT\b[\s\S]*\bET\b[\s\S]* Do\b/)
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
})
