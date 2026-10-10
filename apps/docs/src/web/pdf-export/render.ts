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
  readWords,
  subsetter,
  type Word,
} from '@gladoffice/pdf-text'
import { CJK_FACE_URL, chooseFaces } from './faces'
import { pictureFontCss } from './picture-fonts'
import { copySheet, createHolder, sheetLinks, sheetPoints, type SheetLink } from './sheets'

/** The export no longer belongs to a live document or preview. */
export class PdfExportCancelled extends Error {
  constructor() {
    super('PDF export canceled')
    this.name = 'PdfExportCancelled'
  }
}

/** Picture density: twice the 96 dpi CSS pixel. */
const PICTURE_SCALE = 2

/**
 * Renders `sheets` (laid out in one pagination preview) into PDF bytes. `isCurrent` is
 * checked between pages; once it fails the export stops with `PdfExportCancelled`.
 */
export async function renderSheets(
  sheets: readonly HTMLElement[],
  isCurrent: () => boolean,
): Promise<Uint8Array> {
  const preview = sheets[0]?.closest<HTMLElement>('.pagination-preview')
  if (!preview) throw new PdfExportCancelled()
  const check = () => {
    if (!isCurrent()) throw new PdfExportCancelled()
  }
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(await loadFontkit())
  const load = faceLoader()
  const subset = subsetter(fetchSubsetWasm)
  // one font stylesheet for every page picture, cut to the document's characters
  const fontCss = await pictureFontCss(sheets, load, subset, CJK_FACE_URL)
  check()
  const font = fontCss ? { cssText: fontCss } : (false as const)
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
      const words = onPage(await readWords(copy, chooseFaces, load), copy)
      const svg = await domToForeignObjectSvg(copy, { fetchFn: ownOriginOnly, font })
      const jpeg = await pdf.embedJpg(await pagePicture(copy, svg))
      const page = pdf.addPage([size.width, size.height])
      page.drawImage(jpeg, { x: 0, y: 0, width: size.width, height: size.height })
      addLinks(page, links, pxToPt)
      drawn.push({ page, words, pxToPt })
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
  return pdf.save()
}

/**
 * The words that show on the page: a sheet's clone runs past its window, and clipped
 * words would still be found by search and copy.
 */
function onPage(words: Word[], page: HTMLElement): Word[] {
  const { width, height } = page.getBoundingClientRect()
  return words.filter((word) => {
    const clip = word.clip
    const left = Math.max(clip?.left ?? 0, 0)
    const top = Math.max(clip?.top ?? 0, 0)
    const right = Math.min(clip?.right ?? width, width)
    const bottom = Math.min(clip?.bottom ?? height, height)
    return (
      word.x < right &&
      word.x + word.width > left &&
      word.top < bottom &&
      word.top + word.height > top
    )
  })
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

/**
 * A page (as modern-screenshot's foreignObject SVG) as a JPEG at twice its CSS size, on
 * white paper in either theme. The SVG is decoded in this document (the same helper as
 * Sheets' print-pages.ts).
 */
async function pagePicture(page: HTMLElement, svg: SVGElement): Promise<Uint8Array> {
  const { width, height } = page.getBoundingClientRect()
  const markup = new XMLSerializer()
    .serializeToString(svg)
    // characters XML does not allow (modern-screenshot's own clean-up)
    // eslint-disable-next-line no-control-regex -- matching control characters is the point
    .replace(/[\u0000-\u0008\v\f\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu, '')
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * PICTURE_SCALE)
  canvas.height = Math.ceil(height * PICTURE_SCALE)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The page picture could not be drawn.')
  // document paper, not chrome: the export is the same in both themes
  const draw = () => {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return fingerprint(context.getImageData(0, 0, canvas.width, canvas.height).data)
  }
  // The picture's web fonts load only once it is first drawn, and until then its
  // text lays out in a fallback face (underlines and highlights in the wrong
  // place): draw again until two drawings agree.
  let previous = draw()
  for (const wait of [0, 16, 50, 100, 250, 500]) {
    await new Promise((resolve) => setTimeout(resolve, wait))
    const next = draw()
    if (next === previous) break
    previous = next
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92),
  )
  if (!blob) throw new Error('The page picture could not be encoded.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** A cheap hash of RGBA pixels. */
function fingerprint(pixels: Uint8ClampedArray): number {
  const words = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.byteLength >> 2)
  let hash = 0
  for (let i = 0; i < words.length; i++) hash = (Math.imul(hash, 31) + words[i]!) | 0
  return hash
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
