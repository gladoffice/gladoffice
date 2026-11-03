// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { withRenderedPage } from './rasterize'
import { pageHeight } from '../utils/pages'
import { pdfFonts } from '../fonts/pdf-faces'
import { pictureFonts } from '@gladoffice/fonts/picture'

/** PDF points per page px: 144 px to the inch, as PowerPoint's slides (pptx-artboard). */
const PX_TO_PT = 0.5

/**
 * Export document pages as a multi-page PDF (docs/spec/parity/slides-replacement.md, row
 * 36). Pictures and real PDF text alternate in paint order, including inside groups.
 * Text uses its own faces, subset (`@gladoffice/pdf-text`): selectable, searchable,
 * sharp. The faces are the GladOffice fonts and granted device fonts (`sfntBytes`), the
 * metric-compatible faces of Office families and the Noto CJK fallback (fonts/pdf-faces.ts).
 * Text in a font with no bytes stays in the picture; `onMissingFonts` hears those families
 * (docs/spec/fonts.md, Exports). Links on elements stay clickable.
 */
export async function exportPdf(
  doc: ArtboardDocument,
  opts: {
    /** page indexes to include, default all */
    pageIndexes?: number[]
    /** picture scale, default 2 */
    scale?: number
    onProgress?: (done: number, total: number) => void
    /** the families whose text stays in the page picture, for the export notice */
    onMissingFonts?: (families: string[]) => void
  } = {},
): Promise<Blob> {
  // loaded only when someone exports
  const [{ PDFDocument, PDFString }, text, { domToForeignObjectSvg, domToCanvas }] =
    await Promise.all([
      import('pdf-lib'),
      import('@gladoffice/pdf-text'),
      import('modern-screenshot'),
    ])
  const indexes = (opts.pageIndexes ?? doc.pages.map((_, i) => i)).filter(
    (i) => i >= 0 && i < doc.pages.length,
  )
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(await text.loadFontkit())
  const fonts = await pdfFonts(indexes.map((i) => doc.pages[i]!))
  opts.onMissingFonts?.(fonts.missing)
  const load = text.faceLoader(async (url) => fonts.bytes.get(url) ?? (await fetchFace(url)))
  // the font slices each picture draws, each file fetched once (docs/spec/fonts.md, Exports)
  const pictureFont = pictureFonts()
  const drawn = []
  let done = 0
  for (const i of indexes) {
    const page = doc.pages[i]!
    const [w, h] = [doc.width, pageHeight(doc, page)]
    const { layers, links } = await withRenderedPage(
      page,
      w,
      h,
      async (node) => {
        const links = linkBoxes(page, node)
        // The same DOM order as the canvas/PNG. Keep ancestor transforms and opacity
        // while capturing runs of leaves, splitting before a shape that follows text.
        const leaves = [
          ...node.querySelectorAll<HTMLElement>('[data-el-type]:not([data-el-type="group"])'),
        ]
        for (const leaf of leaves) leaf.style.visibility = 'hidden'
        const layers: {
          image: Uint8Array | string
          words: import('@gladoffice/pdf-text').Word[]
        }[] = []
        let run: HTMLElement[] = []
        let hasText = false
        const capture = async () => {
          for (const leaf of run) leaf.style.removeProperty('visibility')
          const words = await text.readWords(node, fonts.choose, load)
          const font = await pictureFont(node)
          const image = layers.length
            ? (await domToCanvas(node, { font, scale: opts.scale ?? 2 })).toDataURL('image/png')
            : await text.pagePicture(
                node,
                await domToForeignObjectSvg(node, { font }),
                opts.scale ?? 2,
              )
          layers.push({ image, words })
          for (const leaf of run) leaf.style.visibility = 'hidden'
          // Only the first picture carries the page background; later pictures must
          // retain transparency so a foreground shape can cover text partially.
          node.style.background = 'transparent'
          const background = node.querySelector<HTMLElement>('[data-bg-image]')
          if (background) background.style.visibility = 'hidden'
          run = []
          hasText = false
        }
        for (const leaf of leaves) {
          if (hasText && leaf.dataset.elType !== 'text') await capture()
          run.push(leaf)
          hasText ||= !!leaf.textContent?.trim()
        }
        if (run.length || !layers.length) await capture()
        return { layers, links }
      },
      i + 1,
    )
    const out = pdf.addPage([w * PX_TO_PT, h * PX_TO_PT])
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
    drawn.push({ out, layers, w, h })
    opts.onProgress?.(++done, indexes.length)
  }
  // each face embedded once, cut to the characters of the whole document
  const faces = await text.embedFaces(
    pdf,
    drawn.flatMap((d) => d.layers.flatMap((layer) => layer.words)),
    load,
    text.subsetter(text.fetchSubsetWasm),
  )
  for (const { out, layers, w, h } of drawn)
    for (const [index, layer] of layers.entries()) {
      const picture = await (index ? pdf.embedPng(layer.image) : pdf.embedJpg(layer.image))
      out.drawImage(picture, { x: 0, y: 0, width: w * PX_TO_PT, height: h * PX_TO_PT })
      await text.drawWords(out, layer.words, PX_TO_PT, faces)
    }
  const bytes = await pdf.save()
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}

/** A face file of our own origin (the metric-compatible Office faces). */
async function fetchFace(url: string): Promise<Uint8Array | null> {
  const response = await fetch(new URL(url, document.baseURI))
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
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
