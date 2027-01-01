// SPDX-License-Identifier: Apache-2.0
/**
 * The preview's sheets as one PDF (docs/spec/docs-pdf-export.md, Pages): one PDF page
 * per sheet at that sheet's paper size, a 192 dpi picture of everything but the text,
 * the text over it as real PDF text in subset embedded faces (`@gladoffice/pdf-text`),
 * link annotations over web and mail links, and bookmarks from the headings. Loaded only
 * when the user exports.
 */
import { PDFDocument, type PDFImage, type PDFOperator, type PDFPage } from 'pdf-lib'
import {
  asArtifact,
  addLinks,
  addOutline,
  type OutlineHeading,
  drawPictureRuns,
  drawWords,
  embedFaces,
  faceLoader,
  fetchFace,
  fetchSubsetWasm,
  loadFontkit,
  pagePicture,
  notInTextLayer,
  type PageRun,
  pictureTexts,
  PdfTags,
  readWords,
  subsetter,
  type Word,
} from '@gladoffice/pdf-text'
import { exportFonts } from './export-fonts'
import { faceChooser, type ExportFace } from './faces'
import { ownOriginDataUrl, pagePictures } from '@gladoffice/pdf-text/page-svg'
import { pictureFontCss } from './picture-fonts'
import { copySheet, createHolder, sheetPoints } from './sheets'
import { sheetHeadings, sheetLinks, shownText } from './outline'
import { SheetTags } from './tags'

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
  {
    bookmarks = true,
    tagged,
  }: {
    /** the headings as the PDF's outline (docs-pdf-export.md, Bookmarks; default on) */
    bookmarks?: boolean
    /** a tagged PDF with the document's language and title (document-accessibility.md, Part B) */
    tagged?: {
      lang?: string | undefined
      title?: string | undefined
      /** the document itself keeps what PDF/UA asks: the file may say so if the sheets do too */
      accessible?: boolean
    }
  } = {},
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
  const drawn: Drawn[] = []
  const tags = tagged && { pdf: new PdfTags(pdf), sheets: new SheetTags(tagged.lang) }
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
      const anchors = new Map<object, HTMLAnchorElement>()
      const links = sheetLinks(copy, (link, anchor) => anchors.set(link, anchor))
      const marks = bookmarks ? sheetHeadings(copy) : []
      let hidden: Text[] = []
      const words = await readWords(copy, chooseFaces, load, (nodes) => (hidden = nodes), !!tags)
      const pictured = new Set<Text>()
      inPicture.push(...pictureTexts(copy, new Set(hidden), (node) => pictured.add(node)))
      const content = tags?.sheets.runs(copy, hidden, pictured)
      for (const word of content ? words : []) word.run = content!.runOf[word.run!]
      const svg = await pictures.svg(copy, hidden)
      const page = pdf.addPage([size.width, size.height])
      const entry: Drawn = { page, words, pxToPt }
      if (content)
        Object.assign(entry, { runs: content.runs, open: tags!.pdf.page(page, content.runs) })
      addLinks(page, links, pxToPt, undefined, (annotation, link) => {
        const anchor = anchors.get(link)!
        const tag = tags?.sheets.link(anchor)
        if (tag) tags!.pdf.link(page, annotation, tag, shownText(anchor).text.trim() || link.url)
      })
      for (const mark of marks) headings.push({ ...mark, page, top: mark.top * pxToPt })
      drawn.push(entry)
      const previous = inFlight.at(-1)
      const done = pagePicture({ width: box.width, height: box.height }, svg).then(
        async (bytes) => {
          const image = (entry.image = await pdf.embedJpg(bytes))
          const draw = () =>
            page.drawImage(image, { x: 0, y: 0, width: size.width, height: size.height })
          if (tags) asArtifact(page, draw)
          else draw()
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
  for (const { page, words, pxToPt, runs, open, image } of drawn) {
    if (runs) drawPictureRuns(page, image!, runs, pxToPt, open!)
    await drawWords(page, words, pxToPt, faces, open)
  }
  check()
  const substituted = new Set<string>()
  for (const word of all) {
    const name = (word.face as ExportFace).substitutes
    if (name) substituted.add(name)
  }
  addOutline(pdf, headings)
  const ownWidths = all.every(
    (word) => faces.get(word.face.url)?.shapes?.get(word)?.ownWidths !== false,
  )
  tags?.pdf.finish({
    ...tagged,
    complete: !!tagged!.accessible && tags.sheets.complete && ownWidths,
  })
  return {
    bytes: await pdf.save(),
    substituted: [...substituted],
    pictureTexts: notInTextLayer(inPicture, all),
  }
}

interface Drawn {
  page: PDFPage
  words: Word[]
  pxToPt: number
  image?: PDFImage
  /** a tagged PDF's */
  runs?: PageRun[]
  open?: (run: number | undefined) => PDFOperator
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
