// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { ArtboardDocument } from '../types'
import { rasterizePageToDataUrl } from './rasterize'
import { pageHeight } from '../utils/pages'

/**
 * Export document pages as a multi-page PDF. Pages are rasterized at
 * `scale`× and embedded as JPEG (smaller files, print-friendly).
 */
export async function exportPdf(
  doc: ArtboardDocument,
  opts: {
    /** page indexes to include, default all */
    pageIndexes?: number[]
    /** raster scale, default 2 */
    scale?: number
    onProgress?: (done: number, total: number) => void
  } = {},
): Promise<Blob> {
  // jspdf loads lazily — only users who export PDFs pay for it
  const { jsPDF } = await import('jspdf')
  const indexes = (opts.pageIndexes ?? doc.pages.map((_, i) => i)).filter(
    (i) => i >= 0 && i < doc.pages.length,
  )
  // every page keeps its own height (long web pages)
  const sizeOf = (i: number) => [doc.width, pageHeight(doc, doc.pages[i])] as [number, number]
  const orientationOf = ([w, h]: [number, number]) => (w >= h ? 'landscape' : 'portrait')
  const first = sizeOf(indexes[0] ?? 0)
  const pdf = new jsPDF({
    orientation: orientationOf(first),
    unit: 'px',
    format: first,
    hotfixes: ['px_scaling'],
  })

  const total = indexes.length
  let done = 0

  for (const i of indexes) {
    const [w, h] = sizeOf(i)
    const dataUrl = await rasterizePageToDataUrl(doc.pages[i], w, h, {
      scale: opts.scale ?? 2,
      format: 'jpeg',
      number: i + 1,
    })
    if (done > 0) pdf.addPage([w, h], orientationOf([w, h]))
    pdf.addImage(dataUrl, 'JPEG', 0, 0, w, h)
    done++
    opts.onProgress?.(done, total)
  }

  return pdf.output('blob')
}
