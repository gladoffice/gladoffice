// SPDX-License-Identifier: Apache-2.0
// Fixtures and saved-output readers for the PDF acceptance specs
// (docs/spec/pdf-parity-plan.md, "Acceptance (2026-10-11)").
import type { FrameLocator, Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { encodeRgbaAsPng } from '../../apps/pdf/src/engine/convert'
import { createBlankDocument } from '../../apps/pdf/src/engine/pdfium/create'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import {
  createImageObject,
  generateContent,
  insertObject,
} from '../../apps/pdf/src/engine/pdfium/objects'
import { renderPage } from '../../apps/pdf/src/engine/pdfium/render'
import { readF32, readU32, withAlloc } from '../../apps/pdf/src/engine/pdfium/memory'
import { inspectPdf } from './pdf-helpers'

/** Dark red ink on a white square: a white margin of `margin` pixels around it. */
export function inkOnPaper(size: number, margin: number) {
  const rgba = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const ink = x >= margin && y >= margin && x < size - margin && y < size - margin
      rgba.set(ink ? [150, 0, 0, 255] : [255, 255, 255, 255], (y * size + x) * 4)
    }
  return { rgba, width: size, height: size }
}

export const pngBytes = (image: ReturnType<typeof inkOnPaper>) => encodeRgbaAsPng(image)

/** Where the fixture image sits on the A4 page, in PDF points. */
export const IMAGE_BOX = { x: 150, y: 450, size: 240 }

/** One A4 page with a single 40×40 pixel image object (white paper around red ink). */
export async function writeImagePdf(path: string): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await createBlankDocument(1))
  try {
    const object = createImageObject(
      doc,
      0,
      inkOnPaper(40, 10),
      IMAGE_BOX.x,
      IMAGE_BOX.y,
      IMAGE_BOX.size,
      IMAGE_BOX.size,
    )
    insertObject(doc, 0, object)
    generateContent(doc, 0)
    const bytes = doc.save()
    await writeFile(path, bytes)
    return bytes
  } finally {
    doc.dispose()
  }
}

export interface SavedImage {
  /** Pixel size of the stored image. */
  width: number
  height: number
  /** Placement on the page in PDF points. */
  left: number
  bottom: number
  right: number
  top: number
}

/** Every image object on page one, read back from saved bytes. */
export function savedImages(bytes: Uint8Array): Promise<SavedImage[]> {
  return inspectPdf(bytes, (doc) => {
    const m = doc.m
    const page = doc.page(0)
    const images: SavedImage[] = []
    for (let i = 0; i < m.FPDFPage_CountObjects(page); i++) {
      const object = m.FPDFPage_GetObject(page, i)
      if (m.FPDFPageObj_GetType(object) !== 3) continue
      images.push(
        withAlloc(m, 16, (at) => {
          m.FPDFImageObj_GetImagePixelSize(object, at, at + 4)
          const width = readU32(m, at)
          const height = readU32(m, at + 4)
          m.FPDFPageObj_GetBounds(object, at, at + 4, at + 8, at + 12)
          const [left, bottom, right, top] = [0, 4, 8, 12].map((offset) => readF32(m, at + offset))
          return { width, height, left: left!, bottom: bottom!, right: right!, top: top! }
        }),
      )
    }
    return images
  })
}

/**
 * Page one rendered from saved bytes over an opaque green background, so transparent
 * image pixels show green and partly transparent ones blend with it. Returns a sampler
 * of PDF-point coordinates.
 */
export function renderedOverGreen(bytes: Uint8Array) {
  return inspectPdf(bytes, (doc) => {
    const scale = 1
    const bitmap = renderPage(doc, 0, { scale, background: 0xff00ff00 })
    const height = doc.pageInfo(0).height
    return (x: number, y: number): [number, number, number, number] => {
      const px = Math.round(x * scale)
      const py = Math.round((height - y) * scale)
      const at = (py * bitmap.width + px) * 4
      return Array.from(bitmap.data.subarray(at, at + 4)) as [number, number, number, number]
    }
  })
}

/** Count print requests in the shell and keep the browser's own print dialog closed. */
export async function stubPrint(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const top = window.top as unknown as { gladofficePdfPrinted: number }
    if (window === window.top) top.gladofficePdfPrinted = 0
    window.print = () => {
      top.gladofficePdfPrinted++
    }
  })
}

/** One RGBA pixel of the first printed page image, at PDF-point coordinates on A4. */
export async function printedPixel(frame: FrameLocator, at: { x: number; y: number }) {
  const printed = frame.frameLocator('[data-testid="print-frame"]').locator('img.page').first()
  return printed.evaluate(async (img: HTMLImageElement, point) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(img, 0, 0)
    const x = Math.round((point.x / 595) * img.naturalWidth)
    const y = Math.round(((842 - point.y) / 842) * img.naturalHeight)
    return Array.from(context.getImageData(x, y, 1, 1).data)
  }, at)
}
