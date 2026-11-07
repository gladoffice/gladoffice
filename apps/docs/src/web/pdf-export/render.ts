// SPDX-License-Identifier: Apache-2.0
/**
 * The preview's sheets as one PDF (docs/spec/docs-pdf-export.md, Pages): one PDF page
 * per sheet at that sheet's paper size, a 192 dpi picture of everything but the text,
 * the text over it as real PDF text in subset embedded faces (`@gladoffice/pdf-text`),
 * and link annotations over web and mail links. Loaded only when the user exports.
 */
import { domToForeignObjectSvg } from 'modern-screenshot'
import { PDFDocument, PDFHexString, type PDFPage } from 'pdf-lib'
import {
  drawWords,
  embedFaces,
  faceLoader,
  fetchSubsetWasm,
  loadFontkit,
  pagePicture,
  readWords,
  subsetter,
  type Word,
} from '@gladoffice/pdf-text'
import { exportFonts } from './export-fonts'
import { faceChooser, type ExportFace } from './faces'
import { pictureFontCss } from './picture-fonts'
import {
  copySheet,
  createHolder,
  pictureStyleProperties,
  sheetLinks,
  sheetPoints,
  type SheetLink,
} from './sheets'

/** The export no longer belongs to a live document or preview. */
class PdfExportCancelled extends Error {
  constructor() {
    super('PDF export canceled')
    this.name = 'PdfExportCancelled'
  }
}

/** A rendered PDF and the document families drawn in another face for want of bytes. */
interface RenderedPdf {
  bytes: Uint8Array
  substituted: string[]
}

/**
 * Renders `sheets` (laid out in one pagination preview) into PDF bytes. `isCurrent` is
 * checked between pages; once it fails the export stops with `PdfExportCancelled`.
 * `documentFamilies` are the font names the document uses: those the sheets draw get
 * their own faces when their bytes are available, else they are reported.
 */
export async function renderSheets(
  sheets: readonly HTMLElement[],
  isCurrent: () => boolean,
  documentFamilies: readonly string[] = [],
  /** each sheet drawn: a long export reports per page, which keeps the workspace control's call alive */
  onPage?: (done: number, total: number) => void,
): Promise<RenderedPdf> {
  const preview = sheets[0]?.closest<HTMLElement>('.pagination-preview')
  if (!preview) throw new PdfExportCancelled()
  const check = () => {
    if (!isCurrent()) throw new PdfExportCancelled()
  }
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(await loadFontkit())
  const { prepared, load, subset, font } = await pictureFonts(sheets, documentFamilies)
  check()
  const chooseFaces = faceChooser(prepared.fonts)
  const drawn: { page: PDFPage; words: Word[]; pxToPt: number }[] = []
  const holder = createHolder(preview)
  try {
    for (const sheet of sheets) {
      check()
      const size = sheetPoints(sheet)
      const copy = await copySheet(sheet, holder)
      check()
      const pxToPt = size.width / copy.getBoundingClientRect().width
      const links = sheetLinks(copy)
      const words = await readWords(copy, chooseFaces, load)
      const svg = await domToForeignObjectSvg(copy, pictureOptions(copy, font))
      const jpeg = await pdf.embedJpg(await pagePicture(copy, svg))
      const page = pdf.addPage([size.width, size.height])
      page.drawImage(jpeg, { x: 0, y: 0, width: size.width, height: size.height })
      addLinks(page, links, pxToPt)
      drawn.push({ page, words, pxToPt })
      onPage?.(drawn.length, sheets.length)
    }
  } finally {
    holder.remove()
  }
  check()
  // each face embedded once, cut to the characters of the whole document
  const all = drawn.flatMap((entry) => entry.words)
  const faces = await embedFaces(pdf, all, load, subset)
  for (const { page, words, pxToPt } of drawn) await drawWords(page, words, pxToPt, faces)
  check()
  const substituted = new Set<string>()
  for (const word of all) {
    const name = (word.face as ExportFace).substitutes
    if (name) substituted.add(name)
  }
  return { bytes: await pdf.save(), substituted: [...substituted] }
}

/** The faces the sheets use and one font stylesheet for every page picture. */
async function pictureFonts(sheets: readonly HTMLElement[], documentFamilies: readonly string[]) {
  // the document's own faces and the CJK fallback, from sfntBytes
  const prepared = await exportFonts(sheets, documentFamilies)
  const load = faceLoader(async (url) => prepared.bytes.get(url) ?? (await fetchFace(url)))
  const subset = subsetter(fetchSubsetWasm)
  // cut to the document's characters; its CJK stand-ins share the subsets cut for the text
  const fontCss = await pictureFontCss(sheets, load, subset, prepared.cjk)
  const font = fontCss ? { cssText: fontCss } : (false as const)
  return { prepared, load, subset, font }
}

/**
 * Pictures of `sheets` with their text (the AI's render tool), drawn as the PDF export
 * draws its page pictures; `ratio` gives the pixels per CSS px of a sheet's size.
 */
export async function sheetPictures(
  sheets: readonly HTMLElement[],
  isCurrent: () => boolean,
  documentFamilies: readonly string[],
  ratio: (width: number, height: number) => number,
  /** each page drawn */
  onPage?: (done: number, total: number) => void,
): Promise<Uint8Array[]> {
  const preview = sheets[0]?.closest<HTMLElement>('.pagination-preview')
  if (!preview) throw new PdfExportCancelled()
  const check = () => {
    if (!isCurrent()) throw new PdfExportCancelled()
  }
  const { font } = await pictureFonts(sheets, documentFamilies)
  check()
  onPage?.(0, sheets.length)
  const pictures: Uint8Array[] = []
  const holder = createHolder(preview)
  try {
    for (const sheet of sheets) {
      check()
      const copy = await copySheet(sheet, holder)
      check()
      const { width, height } = copy.getBoundingClientRect()
      const svg = await domToForeignObjectSvg(copy, pictureOptions(copy, font))
      pictures.push(await pagePicture(copy, svg, ratio(width, height)))
      onPage?.(pictures.length, sheets.length)
    }
  } finally {
    holder.remove()
  }
  check()
  return pictures
}

/** modern-screenshot's options for a page picture: own-origin fetches, our faces, standard properties. */
function pictureOptions(copy: HTMLElement, font: { cssText: string } | false) {
  return {
    fetchFn: ownOriginOnly,
    font,
    includeStyleProperties: pictureStyleProperties(
      copy.ownerDocument.defaultView!.getComputedStyle(copy),
    ),
  }
}

/** A face file of our own origin. */
async function fetchFace(url: string): Promise<Uint8Array | null> {
  const response = await fetch(new URL(url, document.baseURI))
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
}

/** modern-screenshot fetches only our own origin (fonts, blob: and data: pictures). */
async function ownOriginOnly(url: string): Promise<string | false> {
  try {
    const target = new URL(url, document.baseURI)
    if (target.protocol === 'data:' || target.protocol === 'blob:') return false
    if (target.origin === location.origin) return false
  } catch {
    /* unparsable: drop it */
  }
  // anything else is left out of the picture: no third-party requests
  return 'data:,'
}

/** Link annotations (URI actions) over the page's links. */
function addLinks(page: PDFPage, links: readonly SheetLink[], pxToPt: number): void {
  const height = page.getHeight()
  const context = page.doc.context
  for (const link of links) {
    let href: string
    try {
      href = new URL(link.url).href
    } catch {
      continue
    }
    // URI strings are 7-bit ASCII (the URL parser percent-encodes the rest)
    const hex = Array.from(href, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
    const annotation = context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [
        link.left * pxToPt,
        height - link.bottom * pxToPt,
        link.right * pxToPt,
        height - link.top * pxToPt,
      ],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFHexString.of(hex) },
    })
    page.node.addAnnot(context.register(annotation))
  }
}
