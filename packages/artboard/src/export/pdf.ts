// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { withRenderedPage } from './rasterize'
import { pageHeight } from '../utils/pages'
import { pdfFaces } from '../fonts/pdf-faces'

/** PDF points per page px: 144 px to the inch, as PowerPoint's slides (pptx-artboard). */
const PX_TO_PT = 0.5

/**
 * Export document pages as a multi-page PDF (docs/spec/parity/slides-replacement.md, row
 * 36). Each page is a picture of everything but its text, with the text drawn over it as
 * real PDF text in the faces it uses, subset (`@gladoffice/pdf-text`): selectable, searchable,
 * sharp. Text in a face the PDF cannot embed (the web fonts the app serves as WOFF2) stays
 * in the picture. Links on elements stay clickable.
 */
export async function exportPdf(
  doc: ArtboardDocument,
  opts: {
    /** page indexes to include, default all */
    pageIndexes?: number[]
    /** picture scale, default 2 */
    scale?: number
    onProgress?: (done: number, total: number) => void
  } = {},
): Promise<Blob> {
  // loaded only when someone exports
  const [{ PDFDocument, PDFString }, text, { domToJpeg }] = await Promise.all([
    import('pdf-lib'),
    import('@gladoffice/pdf-text'),
    import('modern-screenshot'),
  ])
  const indexes = (opts.pageIndexes ?? doc.pages.map((_, i) => i)).filter(
    (i) => i >= 0 && i < doc.pages.length,
  )
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(await text.loadFontkit())
  const load = text.faceLoader()
  const drawn = []
  let done = 0
  for (const i of indexes) {
    const page = doc.pages[i]!
    const [w, h] = [doc.width, pageHeight(doc, page)]
    const { words, jpeg, links } = await withRenderedPage(
      page,
      w,
      h,
      async (node) => {
        const links = linkBoxes(page, node)
        const words = await text.readWords(node, pdfFaces, load)
        const url = await domToJpeg(node, {
          scale: opts.scale ?? 2,
          quality: 0.92,
          backgroundColor: '#ffffff',
        })
        return { words, jpeg: dataUrlBytes(url), links }
      },
      i + 1,
    )
    const out = pdf.addPage([w * PX_TO_PT, h * PX_TO_PT])
    const picture = await pdf.embedJpg(jpeg)
    out.drawImage(picture, { x: 0, y: 0, width: w * PX_TO_PT, height: h * PX_TO_PT })
    for (const link of links) {
      const rect = [
        link.x * PX_TO_PT,
        (h - link.y - link.height) * PX_TO_PT,
        (link.x + link.width) * PX_TO_PT,
        (h - link.y) * PX_TO_PT,
      ]
      const annot = pdf.context.register(
        pdf.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: rect,
          Border: [0, 0, 0],
          A: { Type: 'Action', S: 'URI', URI: PDFString.of(link.url) },
        }),
      )
      out.node.addAnnot(annot)
    }
    drawn.push({ out, words })
    opts.onProgress?.(++done, indexes.length)
  }
  // each face embedded once, cut to the characters of the whole document
  const faces = await text.embedFaces(
    pdf,
    drawn.flatMap((d) => d.words),
    load,
    text.subsetter(text.fetchSubsetWasm),
  )
  for (const { out, words } of drawn) await text.drawWords(out, words, PX_TO_PT, faces)
  const bytes = await pdf.save()
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}

/** Elements that link to a web address, with their boxes on the rendered page (page px). */
function linkBoxes(page: Page, node: HTMLElement) {
  const origin = node.getBoundingClientRect()
  const out: { url: string; x: number; y: number; width: number; height: number }[] = []
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.link && 'url' in el.link && /^(https?:|mailto:)/i.test(el.link.url)) {
        const box = node
          .querySelector(`[data-el-id="${CSS.escape(el.id)}"]`)
          ?.getBoundingClientRect()
        if (box)
          out.push({
            url: el.link.url,
            x: box.left - origin.left,
            y: box.top - origin.top,
            width: box.width,
            height: box.height,
          })
      }
      if (el.type === 'group') visit(el.children)
    }
  }
  visit(page.elements)
  return out
}

/** A data URL's bytes (the app's CSP keeps fetch away from data: URLs). */
function dataUrlBytes(url: string): Uint8Array {
  return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))
}
