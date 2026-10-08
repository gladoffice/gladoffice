// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it, vi } from 'vitest'

const addPage = vi.fn()
const addImage = vi.fn()
const ctor = vi.fn()
vi.mock('jspdf', () => ({
  jsPDF: class {
    constructor(opts: unknown) {
      ctor(opts)
    }
    addPage = addPage
    addImage = addImage
    output = () => new Blob()
  },
}))
vi.mock('./rasterize', () => ({
  rasterizePageToDataUrl: vi.fn(async () => 'data:image/jpeg;base64,AA'),
}))

const { exportPdf } = await import('./pdf')

describe('exportPdf', () => {
  it('sizes every PDF page to that page’s own height', async () => {
    await exportPdf({
      schema: 2,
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
    expect((ctor.mock.calls[0][0] as { format: number[] }).format).toEqual([1440, 3000])
    expect(addPage).toHaveBeenCalledWith([1440, 900], 'landscape')
    expect(addImage.mock.calls[0].slice(2)).toEqual([0, 0, 1440, 3000])
  })
})
