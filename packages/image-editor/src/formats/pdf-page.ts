// SPDX-License-Identifier: Apache-2.0
// A page of a PDF as a picture (docs/spec/image-editor.md, Full image editor → Formats):
// drawn by PDFium (@embedpdf/pdfium), the renderer the PDF editor loads, from the same
// package and WebAssembly file, so the browser fetches it once for both. Loaded when a PDF
// first opens here.
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium'
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url'
import { MAX_SIDE } from '../doc'
import type { Pixels } from '../pixels'

/** the resolution a page is drawn at */
export const PAGE_DPI = 150

let module: Promise<WrappedPdfiumModule> | undefined

function pdfium(wasmBinary?: Uint8Array): Promise<WrappedPdfiumModule> {
  module ??= init(
    wasmBinary
      ? { wasmBinary: wasmBinary.slice().buffer }
      : {
          locateFile: (file: string) =>
            file.endsWith('.wasm') ? new URL(wasmUrl, document.baseURI).href : file,
        },
  )
    .then((m) => {
      m.PDFiumExt_Init()
      return m
    })
    .catch((error) => {
      module = undefined // a failed download is tried again at the next PDF
      throw error
    })
  return module
}

export interface PdfPages {
  count: number
  /** page `index` (from 0) at 150 dpi, at most `maxSide` px on its longer side */
  render(index: number, maxSide?: number): Pixels
  close(): void
}

/** a PDF's pages; `wasmBinary` where PDFium's WebAssembly cannot be fetched (tests) */
export async function openPdf(bytes: Uint8Array, wasmBinary?: Uint8Array): Promise<PdfPages> {
  const m = await pdfium(wasmBinary)
  const memory = () =>
    new Uint8Array(
      (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
    )
  const source = m.pdfium.wasmExports.malloc(bytes.length)
  memory().set(bytes, source)
  const doc = m.FPDF_LoadMemDocument64(source, bytes.length, '')
  if (!doc) {
    m.pdfium.wasmExports.free(source)
    throw new Error('This PDF cannot be opened.')
  }
  const size = m.pdfium.wasmExports.malloc(8)
  return {
    count: m.FPDF_GetPageCount(doc),
    render(index, maxSide = MAX_SIDE) {
      m.FPDF_GetPageSizeByIndexF(doc, index, size)
      const view = new DataView(memory().buffer)
      const [w, h] = [view.getFloat32(size, true), view.getFloat32(size + 4, true)]
      const k = Math.min(PAGE_DPI / 72, maxSide / Math.max(w, h, 1))
      const width = Math.max(1, Math.round(w * k))
      const height = Math.max(1, Math.round(h * k))
      const page = m.FPDF_LoadPage(doc, index)
      const bitmap = m.FPDFBitmap_Create(width, height, 1)
      try {
        m.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff)
        // annotations drawn, as printed; RGBA byte order
        m.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 0x01 | 0x10 | 0x800)
        const stride = m.FPDFBitmap_GetStride(bitmap)
        const heap = memory().subarray(m.FPDFBitmap_GetBuffer(bitmap))
        const data = new Uint8ClampedArray(width * height * 4)
        for (let y = 0; y < height; y++)
          data.set(heap.subarray(y * stride, y * stride + width * 4), y * width * 4)
        return { width, height, data }
      } finally {
        m.FPDFBitmap_Destroy(bitmap)
        m.FPDF_ClosePage(page)
      }
    },
    close() {
      m.FPDF_CloseDocument(doc)
      m.pdfium.wasmExports.free(size)
      m.pdfium.wasmExports.free(source)
    },
  }
}
