import type { ArtboardDocument } from '../types'
import { rasterizePageToDataUrl } from './rasterize'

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
  const orientation = doc.width >= doc.height ? 'landscape' : 'portrait'
  const pdf = new jsPDF({
    orientation,
    unit: 'px',
    format: [doc.width, doc.height],
    hotfixes: ['px_scaling'],
  })

  const indexes = (opts.pageIndexes ?? doc.pages.map((_, i) => i)).filter(
    (i) => i >= 0 && i < doc.pages.length,
  )
  const total = indexes.length
  let done = 0

  for (const i of indexes) {
    const dataUrl = await rasterizePageToDataUrl(doc.pages[i], doc.width, doc.height, {
      scale: opts.scale ?? 2,
      format: 'jpeg',
    })
    if (done > 0) pdf.addPage([doc.width, doc.height], orientation)
    pdf.addImage(dataUrl, 'JPEG', 0, 0, doc.width, doc.height)
    done++
    opts.onProgress?.(done, total)
  }

  return pdf.output('blob')
}
