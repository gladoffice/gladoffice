// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { ArtboardDocument } from '../types'
import { withRenderedPage } from './rasterize'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { pageHeight, pxPerInch } from '../utils/pages'
import { pdfFonts } from '../fonts/pdf-faces'
import { pictureFonts } from '@gladoffice/fonts/picture'
import { pageShot } from '../fly-through/shot'
import { documentText } from '../layout/direction'
import { documentLanguage } from '../template-rules/detect-lang.mjs'
import { safeLinkUrl } from '../utils/links'
import { shownPages } from './print'
import { foldLayout } from '../fold/fold'
import { addPrintMarks, MARGIN_PT } from './pdf-marks'

/** the longest PDF page side, in points: 200 in, the PDF limit */
const MAX_PAGE_PT = 14400
/** the page picture's dots per PDF inch at scale 1 (the Export dialog's 1×, 2×, 3×) */
const DPI_PER_SCALE = 144
/** the largest canvas the browsers draw: a side, and an area (Chromium's) */
const MAX_CANVAS_SIDE = 32767
const MAX_CANVAS_AREA = 268_435_456

/**
 * A page's PDF geometry (docs/spec/editors/design.md, PDF and print page size): points per
 * page px at the document's px to the inch, scaled down whole so no side passes 200 in;
 * and the page picture's pixels per page px, `scale` × 144 dots per PDF inch whatever the
 * page size, within the browser's canvas limits.
 */
export function pdfPageGeometry(
  doc: Parameters<typeof pxPerInch>[0],
  width: number,
  height: number,
  scale = 2,
  /** points of paper beside the page, the print marks' */
  beside = 0,
): { ptPerPx: number; pictureScale: number } {
  const ptPerPx = Math.min(72 / pxPerInch(doc), (MAX_PAGE_PT - beside) / Math.max(width, height))
  const pictureScale = Math.min(
    ((scale * DPI_PER_SCALE) / 72) * ptPerPx,
    MAX_CANVAS_SIDE / Math.max(width, height),
    Math.sqrt(MAX_CANVAS_AREA / (width * height)),
  )
  return { ptPerPx, pictureScale }
}

/**
 * Export document pages as a multi-page PDF (docs/spec/parity/slides-replacement.md, row
 * 36). Covered text stays in the single page picture; uncovered text is drawn over it as
 * real PDF text in the faces it uses, subset (`@gladoffice/pdf-text`): selectable, searchable,
 * sharp. The faces are the GladOffice fonts and granted device fonts (`sfntBytes`), the
 * metric-compatible faces of Office families and the Noto CJK fallback (fonts/pdf-faces.ts).
 * Text in a font with no bytes stays in the picture; `onMissingFonts` hears those families
 * (docs/spec/fonts.md, Exports). Links on elements stay clickable.
 */
export async function exportPdf(
  doc: ArtboardDocument,
  opts: {
    /** page indexes to include, default `shownPages` */
    pageIndexes?: number[]
    /** picture density: `scale` × 144 dots per PDF inch, default 2 (288 dpi) */
    scale?: number
    /** bleed, crop marks and fold marks around each page (docs/spec/leaflets.md, Print PDF) */
    marks?: boolean
    onProgress?: (done: number, total: number) => void
    /** the families whose text stays in the page picture, for the export notice */
    onMissingFonts?: (families: string[]) => void
    onTextLayer?: (selectable: boolean) => void
    /** the texts that are in the page pictures only: a chart's, a turned one, covered ones */
    onPictureTexts?: (texts: string[]) => void
  } = {},
): Promise<Blob> {
  // loaded only when someone exports
  const [{ PDFDocument, PDFHexString, PDFName }, text, { domToForeignObjectSvg }] =
    await Promise.all([
      import('pdf-lib'),
      import('@gladoffice/pdf-text'),
      import('modern-screenshot'),
    ])
  const indexes = (opts.pageIndexes ?? shownPages(doc)).filter(
    (i) => i >= 0 && i < doc.pages.length,
  )
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.registerFontkit(await text.loadFontkit())
  const fonts = await pdfFonts(indexes.map((i) => doc.pages[i]!))
  opts.onMissingFonts?.(fonts.missing)
  const load = text.faceLoader(async (url) => fonts.bytes.get(url) ?? (await text.fetchFace(url)))
  // the font slices each picture draws, each file fetched once (docs/spec/fonts.md, Exports)
  const pictureFont = pictureFonts()
  const drawn = []
  const inPicture: string[] = []
  let done = 0
  for (const i of indexes) {
    const page = doc.pages[i]!
    const [w, h] = [doc.width, pageHeight(doc, page)]
    const { ptPerPx, pictureScale } = pdfPageGeometry(
      doc,
      w,
      h,
      opts.scale,
      opts.marks ? 2 * MARGIN_PT : 0,
    )
    const { words, jpeg, links } = await withRenderedPage(
      page,
      w,
      h,
      async (node) => {
        const links = linkBoxes(node)
        const leaves = Array.from(
          node.querySelectorAll<HTMLElement>('[data-el-type]:not([data-el-type="group"])'),
          (leaf) => ({
            leaf,
            rect: leaf.getBoundingClientRect(),
            lines: textLines(leaf),
            text: !!leaf.textContent?.trim(),
          }),
        )
        const covered = coveredLeaves(leaves)
        for (const { leaf } of covered) leaf.setAttribute('data-pdf-picture-text', '')
        try {
          const words = await text.readWords(node, fonts.choose, load, (read) => {
            if (opts.onPictureTexts) inPicture.push(...text.pictureTexts(node, new Set(read)))
            text.hideText(read)
          })
          const svg = await domToForeignObjectSvg(node, { font: await pictureFont(node) })
          return { words, jpeg: await text.pagePicture(node, svg, pictureScale), links }
        } finally {
          for (const { leaf } of covered) leaf.removeAttribute('data-pdf-picture-text')
        }
      },
      i + 1,
      pageShot(doc, page, 'still'),
    )
    const out = pdf.addPage([w * ptPerPx, h * ptPerPx])
    const picture = await pdf.embedJpg(jpeg)
    out.drawImage(picture, { x: 0, y: 0, width: w * ptPerPx, height: h * ptPerPx })
    const linked = links.map((link) => ({
      ...link,
      rect: [
        link.x * ptPerPx,
        (h - link.y - link.height) * ptPerPx,
        (link.x + link.width) * ptPerPx,
        (h - link.y) * ptPerPx,
      ],
    }))
    drawn.push({ id: page.id, out, words, ptPerPx, linked, picture, page })
    // each page's progress paints before the next page is drawn
    if (opts.onProgress) {
      opts.onProgress(++done, indexes.length)
      await nextPaint()
    }
  }
  // a slide a link names may come after it, or not be exported
  const pageOf = new Map(drawn.map((d) => [d.id, d.out]))
  for (const { out, linked } of drawn)
    for (const { url, page: to, rect } of linked) {
      const page = pageOf.get(to!)
      const target = url ?? (page && { page })
      if (target) text.addPdfLink(out, target, rect)
    }
  // each face embedded once, cut to the characters of the whole document
  const all = drawn.flatMap((d) => d.words)
  opts.onPictureTexts?.(text.notInTextLayer(inPicture, all))
  const faces = await text.embedFaces(pdf, all, load, text.subsetter(text.fetchSubsetWasm))
  for (const { out, words, ptPerPx } of drawn) await text.drawWords(out, words, ptPerPx, faces)
  opts.onTextLayer?.(faces.size > 0)
  if (opts.marks)
    for (const { out, picture, ptPerPx, page } of drawn)
      await addPrintMarks(out, picture, foldLayout(doc, page)?.lines ?? [], ptPerPx)
  // a screen reader's voice, and the name it says for the window
  const lang = doc.site?.lang ?? documentLanguage(documentText(doc), '').lang
  if (lang) pdf.catalog.set(PDFName.of('Lang'), PDFHexString.fromText(lang))
  if (doc.name) pdf.setTitle(doc.name, { showInWindowTitleBar: true })
  const bytes = await pdf.save()
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}

/** The elements and words that link to a web address or a page, with their boxes on the rendered
 * page (page px). The words' come after their element's: in a PDF the later link is on top. */
function linkBoxes(node: HTMLElement) {
  const origin = node.getBoundingClientRect()
  const linked = node.querySelectorAll<HTMLElement>('[data-link-url],[data-link-page]')
  return [...linked].flatMap((el) => {
    const { linkUrl: url, linkPage: page } = el.dataset
    if (!page && !safeLinkUrl(url)) return []
    // words may run over several lines
    const boxes = el.dataset.elId ? [el.getBoundingClientRect()] : [...el.getClientRects()]
    return boxes.map((box) => ({
      page,
      url: page ? undefined : url,
      x: box.left - origin.left,
      y: box.top - origin.top,
      width: box.width,
      height: box.height,
    }))
  })
}

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

/** The boxes of a text element's lines, as laid out; none where the browser cannot say. */
function textLines(leaf: HTMLElement): DOMRect[] {
  if (!leaf.textContent?.trim()) return []
  const range = leaf.ownerDocument.createRange()
  range.selectNodeContents(leaf)
  const rects = typeof range.getClientRects === 'function' ? [...range.getClientRects()] : []
  return rects.filter((rect) => rect.width > 0 && rect.height > 0)
}

/**
 * The text elements a later element covers: their text stays in the page picture. What
 * counts is the text's own lines, not its box: a slide title placeholder often reaches
 * into the content below it, while its line of text ends well above (text with no
 * measured lines falls back to its box).
 */
export function coveredLeaves<T extends { rect: Box; lines: readonly Box[]; text: boolean }>(
  leaves: readonly T[],
): T[] {
  return leaves.filter(
    ({ rect, lines, text }, index) =>
      text &&
      leaves.some(
        ({ rect: later }, i) =>
          i > index &&
          (lines.length ? lines.some((line) => overlaps(line, later)) : overlaps(rect, later)),
      ),
  )
}
