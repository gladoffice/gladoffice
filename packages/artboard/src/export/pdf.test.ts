// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it, vi } from 'vitest'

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

const { exportPdf } = await import('./pdf')

describe('exportPdf', () => {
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
