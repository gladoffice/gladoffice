// SPDX-License-Identifier: Apache-2.0
/**
 * The preview's sheets as one PDF (docs/spec/docs-pdf-export.md, Pages): one PDF page
 * per sheet at that sheet's paper size, a 192 dpi picture of everything but the text,
 * the text over it as real PDF text in subset embedded faces (`@gladoffice/pdf-text`),
 * link annotations over web and mail links, and bookmarks from the headings. Loaded only
 * when the user exports.
 */
import { PDFDocument, PDFHexString, type PDFPage } from 'pdf-lib'
import {
  drawWords,
  embedFaces,
  faceLoader,
  fetchFace,
  fetchSubsetWasm,
  loadFontkit,
  pagePicture,
  notInTextLayer,
  pictureTexts,
  readWords,
  subsetter,
  type Word,
} from '@gladoffice/pdf-text'
import { exportFonts } from './export-fonts'
import { faceChooser, type ExportFace } from './faces'
import { ownOriginDataUrl, pagePictures } from '@gladoffice/pdf-text/page-svg'
import { pictureFontCss } from './picture-fonts'
import { copySheet, createHolder, sheetPoints } from './sheets'
import {
  addOutline,
  sheetHeadings,
  sheetLinks,
  type OutlineHeading,
  type SheetLink,
} from './outline'

/** The export no longer belongs to a live document or preview. */
class PdfExportCancelled extends Error {
  constructor() {
    super('PDF export canceled')
    this.name = 'PdfExportCancelled'
  }
}

/**
 * A rendered PDF, the document families drawn in another face for want of bytes, and the
 * texts that are in the page pictures only.
 */
interface RenderedPdf {
  bytes: Uint8Array
  substituted: string[]
  pictureTexts: string[]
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
  /** bookmarks: the headings as the PDF's outline (docs-pdf-export.md, Bookmarks; default on) */
  { bookmarks = true }: { bookmarks?: boolean } = {},
): Promise<RenderedPdf> {
  const preview = sheets[0]?.closest<HTMLElement>('.pagination-preview')
  if (!preview) throw new PdfExportCancelled()
  const check = () => {
    if (!isCurrent()) throw new PdfExportCancelled()
  }
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.registerFontkit(await loadFontkit())
  const { prepared, load, subset, fontCss } = await pictureFonts(sheets, documentFamilies)
  check()
  const chooseFaces = faceChooser(prepared.fonts)
  const drawn: { page: PDFPage; words: Word[]; pxToPt: number }[] = []
  const headings: OutlineHeading[] = []
  const inPicture: string[] = []
  const holder = createHolder(preview)
  const late = new Set<FontFace>()
  const pictures = pagePictures(holder, fontCss, ownOriginDataUrl)
  // a page's picture decodes and encodes while the next pages are copied and read
  const inFlight: Promise<void>[] = []
  try {
    for (const sheet of sheets) {
      check()
      const size = sheetPoints(sheet)
      const copy = await copySheet(sheet, holder, late)
      check()
      const box = copy.getBoundingClientRect()
      const pxToPt = size.width / box.width
      const links = sheetLinks(copy)
      const marks = bookmarks ? sheetHeadings(copy) : []
      let hidden: Text[] = []
      const words = await readWords(copy, chooseFaces, load, (nodes) => (hidden = nodes))
      inPicture.push(...pictureTexts(copy, new Set(hidden)))
      const svg = await pictures.svg(copy, hidden)
      const page = pdf.addPage([size.width, size.height])
      addLinks(page, links, pxToPt)
      for (const mark of marks) headings.push({ ...mark, page, top: mark.top * pxToPt })
      drawn.push({ page, words, pxToPt })
      const previous = inFlight.at(-1)
      const done = pagePicture({ width: box.width, height: box.height }, svg).then(
        async (bytes) => {
          const jpeg = await pdf.embedJpg(bytes)
          page.drawImage(jpeg, { x: 0, y: 0, width: size.width, height: size.height })
          await previous
          onPage?.(inFlight.indexOf(done) + 1, sheets.length)
        },
      )
      done.catch(() => undefined) // awaited below; a failure surfaces there
      inFlight.push(done)
      if (inFlight.length > PICTURES_IN_FLIGHT)
        await inFlight[inFlight.length - 1 - PICTURES_IN_FLIGHT]
    }
    await Promise.all(inFlight)
  } finally {
    await Promise.allSettled(inFlight)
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
  addOutline(pdf, headings)
  return {
    bytes: await pdf.save(),
    substituted: [...substituted],
    pictureTexts: notInTextLayer(inPicture, all),
  }
}

/** Page pictures drawn at once, each behind the page being copied and read. */
const PICTURES_IN_FLIGHT = 4

/** The faces the sheets use and one font stylesheet for every page picture. */
async function pictureFonts(sheets: readonly HTMLElement[], documentFamilies: readonly string[]) {
  // the document's own faces and the CJK fallback, from sfntBytes
  const prepared = await exportFonts(sheets, documentFamilies)
  const load = faceLoader(async (url) => prepared.bytes.get(url) ?? (await fetchFace(url)))
  const subset = subsetter(fetchSubsetWasm)
  // cut to the document's characters; its CJK stand-ins share the subsets cut for the text
  const fontCss = await pictureFontCss(sheets, load, subset, prepared.cjk)
  return { prepared, load, subset, fontCss }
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
  const { fontCss } = await pictureFonts(sheets, documentFamilies)
  check()
  onPage?.(0, sheets.length)
  const pictures: Uint8Array[] = []
  const holder = createHolder(preview)
  const late = new Set<FontFace>()
  const svgs = pagePictures(holder, fontCss, ownOriginDataUrl)
  try {
    for (const sheet of sheets) {
      check()
      const copy = await copySheet(sheet, holder, late)
      check()
      const { width, height } = copy.getBoundingClientRect()
      pictures.push(await pagePicture(copy, await svgs.svg(copy), ratio(width, height)))
      onPage?.(pictures.length, sheets.length)
    }
  } finally {
    holder.remove()
  }
  check()
  return pictures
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
