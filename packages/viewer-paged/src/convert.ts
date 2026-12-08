// SPDX-License-Identifier: Apache-2.0
/**
 * Save As (docs/spec/viewers.md, Fixed-page documents › Save As): a PDF of one picture per
 * page (JPEG for photographs, PNG for two-colour pages) written with pdf-lib, and a PNG of
 * the current page. Loaded on the Save As.
 */
import type { PagedDocument, Raster } from './paged'
import { encodePng } from '@gladoffice/platform/png'

/** whether the page has at most two colours (a scan of text or line art) */
export function twoColours(data: Uint8ClampedArray): boolean {
  const seen: number[] = []
  for (let i = 0; i < data.length; i += 4) {
    const c = ((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!) >>> 0
    if (seen.includes(c)) continue
    if (seen.length === 2) return false
    seen.push(c)
  }
  return true
}

/** the page as JPEG where this browser writes it off-screen; null elsewhere */
async function jpeg(page: Raster): Promise<Uint8Array | null> {
  if (typeof OffscreenCanvas === 'undefined' || typeof ImageData === 'undefined') return null
  const canvas = new OffscreenCanvas(page.width, page.height)
  const context = canvas.getContext('2d')
  if (!context) return null
  context.putImageData(
    new ImageData(new Uint8ClampedArray(page.data), page.width, page.height),
    0,
    0,
  )
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
  return new Uint8Array(await blob.arrayBuffer())
}

/** every page as a picture page of a PDF, at the page's own size */
export async function pagesPdf(
  doc: PagedDocument,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create({ updateMetadata: false })
  for (let i = 0; i < doc.pageCount; i++) {
    const page = await doc.raster(i)
    const photo = twoColours(page.data) ? null : await jpeg(page)
    const image = photo
      ? await pdf.embedJpg(photo)
      : await pdf.embedPng(encodePng(page.width, page.height, page.data))
    const width = (page.width * 72) / page.dpi
    const height = (page.height * 72) / page.dpi
    pdf.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height })
    onProgress?.(i + 1, doc.pageCount)
  }
  return pdf.save()
}

export async function pagePng(doc: PagedDocument, index: number): Promise<Uint8Array> {
  const page = await doc.raster(index)
  return encodePng(page.width, page.height, page.data, page.dpi)
}
