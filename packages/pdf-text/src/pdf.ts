// SPDX-License-Identifier: Apache-2.0
/**
 * The words as real PDF text over a page picture. Each face is embedded once per
 * document, cut by hb-subset to the characters the document draws (`subset.ts`). Each
 * word is stretched or squeezed to the width the browser gave it, so the text sits where
 * the page picture had it.
 */
import {
  type PDFDocument,
  type PDFFont,
  PDFHexString,
  PDFName,
  type PDFOperator,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib'
import type { Subsetter } from './subset'
import { isQuote, type FaceLoader, type PageLink, type Word } from './words'
import { pdfDestination, type PdfPlace, type PdfTarget } from './outline'
import { loadFontkit } from './faces'
import { embedShapedFont, type EncodedShape } from './shaped-font'

/** An embedded face: the PDF font and where its baseline sits in a line box. */
export interface EmbeddedFace {
  font: PDFFont
  baseline: number
  shapes?: Map<Word, EncodedShape> | undefined
}

/**
 * One glyph per character, as the pages lay text out (`font-variant-ligatures: none`):
 * fontkit's default shaping would join "ti" or "fi" into a ligature glyph whose text
 * pdf.js and search tools cannot read back.
 */
export const NO_LIGATURES = { liga: false, clig: false, dlig: false, hlig: false, calt: false }

/**
 * Scripts whose glyphs the font reorders or stacks (Devanagari to Myanmar, Thai among them,
 * and Khmer): pdf-lib's own text keeps the advances only, so their marks would stand beside
 * their letters and conjuncts read back as nothing.
 */
const STACKED = /[\u0900-\u109f\u1780-\u17ff]/

/**
 * Whether a weight or an axis draws characters with other glyphs (a heavy dollar sign, a dot
 * as a heart): pdf-lib knows only the glyphs of the character map, so those would be as wide
 * as the square and read back as control characters.
 */
const swapsGlyphs = async (bytes: Uint8Array) =>
  (await loadFontkit())
    .create(bytes)
    .availableFeatures.some((tag) => tag === 'rvrn' || tag === 'rclt')

/** Embeds every face `words` use, each subset to the characters drawn in it. */
export async function embedFaces(
  pdf: PDFDocument,
  words: Word[],
  load: FaceLoader,
  subsetter: Subsetter,
): Promise<Map<string, EmbeddedFace>> {
  const texts = new Map<string, string>()
  for (const word of words) texts.set(word.face.url, (texts.get(word.face.url) ?? '') + word.text)
  const faces = new Map<string, EmbeddedFace>()
  for (const [url, text] of texts) {
    const face = await load(words.find((w) => w.face.url === url)!.face)
    if (!face) continue
    const bytes = await subsetter.subset(face.bytes, [...new Set(text + ' ')].join(''))
    const font = await pdf.embedFont(bytes, { subset: false, features: NO_LIGATURES })
    const uses = words.filter((word) => word.face.url === url)
    faces.set(url, {
      font,
      baseline: face.baseline,
      shapes:
        uses.some((word) => word.direction === 'rtl' || STACKED.test(word.text)) ||
        (await swapsGlyphs(bytes))
          ? await embedShapedFont(pdf, font, bytes, uses)
          : undefined,
    })
  }
  return faces
}

/** A word's glyphs and its width at size 1, laid out once per face and text. */
interface LaidOut {
  width: number
  encoded: PDFHexString
}

const laidOutWords = new WeakMap<PDFFont, Map<string, LaidOut>>()

/**
 * `text` laid out in `font`: each layout runs the face's shaping, and a document repeats
 * its words (laying each one out twice per use was most of the text drawing).
 */
function laidOut(font: PDFFont, text: string): LaidOut {
  let words = laidOutWords.get(font)
  if (!words) laidOutWords.set(font, (words = new Map()))
  let laid = words.get(text)
  if (!laid) {
    laid = { width: font.widthOfTextAtSize(text, 1), encoded: font.encodeText(text) }
    words.set(text, laid)
  }
  return laid
}

/** Draws the words on `page` (the PDF page is `pxToPt` points per page px). */
export async function drawWords(
  page: PDFPage,
  words: Word[],
  pxToPt: number,
  faces: Map<string, EmbeddedFace>,
  /** a tagged PDF (tags.ts): opens the marked content of a run */
  openRun?: (run: number | undefined) => PDFOperator,
): Promise<void> {
  const ops = await import('pdf-lib')
  const height = page.getHeight()
  // one resource name per font and per fill and stroke opacity on the page
  const fontKeys = new Map<PDFFont, PDFName>()
  const alphaKeys = new Map<string, PDFName>()
  const endRun = ops.PDFOperator.of(ops.PDFOperatorNames.EndMarkedContent)
  let run: number | undefined | null = null
  for (const word of words) {
    const face = faces.get(word.face.url)
    if (!face) continue
    const { font } = face
    let fontKey = fontKeys.get(font)
    if (!fontKey) {
      fontKey = page.node.newFontDictionary(font.name, font.ref)
      fontKeys.set(font, fontKey)
    }
    const sizePt = word.size * pxToPt
    const shape = face.shapes?.get(word)
    const laid = shape ? null : laidOut(font, word.text)
    // letter spacing is character spacing (Tc), added after every glyph as CSS adds it
    let spacing = shape ? 0 : (word.letterSpacing ?? 0) * pxToPt
    const letters = Array.from(word.text).length
    const natural = shape
      ? (shape.advance * sizePt) / shape.unitsPerEm
      : laid!.width * sizePt + spacing * letters
    const room = word.width * pxToPt - natural
    // letters the browser fitted keep their shape: room goes between them, a blank half away;
    // a Latin quote for a full-width one stands at the side of the square where that has its ink
    const quote = !!word.fit && isQuote(word.text)
    const fitted = word.fit === 'gap' ? room > 0 : !!word.fit && (quote || room < 0)
    if (word.fit === 'gap' && fitted) spacing += room / letters
    // a justified line's gap comes after the square
    const before = quote ? Math.min(room, sizePt - natural) : room
    const x = word.x * pxToPt + (fitted && word.fit === 'start' ? before : 0)
    const squeeze =
      natural > 0 && !word.spread && !fitted ? (word.width * pxToPt * 100) / natural : 100
    const baseline = (word.top + word.height * (word.baseline ?? face.baseline)) * pxToPt
    const [r, g, b, a] = word.color
    const fills = a > 0
    const stroke = word.stroke
    // the outline: the CSS text stroke, or the synthetic bold's in the fill colour
    const [sr, sg, sb, sa] = stroke?.color ?? [r, g, b, a]
    const lineWidth = (stroke ? stroke.width * pxToPt : 0) + (word.fakeBold ? sizePt / 30 : 0)
    if (!fills && !lineWidth) continue
    const fillAlpha = fills ? a : 1
    const draw: PDFOperator[] = []
    if (openRun && word.run !== run) {
      if (run !== null) draw.push(endRun)
      draw.push(openRun((run = word.run)))
    }
    draw.push(ops.pushGraphicsState())
    if (word.clip) {
      const c = word.clip
      draw.push(
        ops.rectangle(
          c.left * pxToPt,
          height - c.bottom * pxToPt,
          (c.right - c.left) * pxToPt,
          (c.bottom - c.top) * pxToPt,
        ),
        ops.clip(),
        ops.endPath(),
      )
    }
    if (fillAlpha < 1 || sa < 1) {
      const alpha = `${fillAlpha} ${sa}`
      let alphaKey = alphaKeys.get(alpha)
      if (!alphaKey) {
        const state = page.doc.context.obj({ Type: 'ExtGState', ca: fillAlpha, CA: sa })
        alphaKey = page.node.newExtGState('GS', state)
        alphaKeys.set(alpha, alphaKey)
      }
      draw.push(ops.setGraphicsState(alphaKey))
    }
    draw.push(
      ops.setFillingRgbColor(r, g, b),
      ops.beginText(),
      ops.setFontAndSize(fontKey, sizePt),
      ops.setCharacterSqueeze(shape ? squeeze : Math.min(200, Math.max(50, squeeze))),
    )
    if (spacing) draw.push(ops.setCharacterSpacing(spacing))
    const { Fill, FillAndOutline, Outline, Invisible } = ops.TextRenderingMode
    const mode = !lineWidth ? Fill : fills ? FillAndOutline : Outline
    if (lineWidth)
      draw.push(
        ops.setTextRenderingMode(mode),
        ops.setLineWidth(lineWidth),
        ops.setStrokingRgbColor(sr, sg, sb),
      )
    if (shape) {
      draw.push(
        ops.setTextMatrix(1, 0, word.fakeItalic ? 0.25 : 0, 1, word.x * pxToPt, height - baseline),
      )
      let now = mode
      let part = ops.PDFArray.withContext(page.doc.context)
      const show = () =>
        part.size() && draw.push(ops.PDFOperator.of(ops.PDFOperatorNames.ShowTextAdjusted, [part]))
      for (const item of shape.text.asArray()) {
        const wanted = shape.unseen.has(item) ? Invisible : mode
        if (item instanceof ops.PDFHexString && wanted !== now) {
          show()
          draw.push(ops.setTextRenderingMode((now = wanted)))
          part = ops.PDFArray.withContext(page.doc.context)
        }
        part.push(item)
      }
      show()
    } else
      draw.push(
        // Chromium's synthetic oblique: x shifts by a quarter of the height above the baseline
        ops.setTextMatrix(1, 0, word.fakeItalic ? 0.25 : 0, 1, x, height - baseline),
        ops.showText(laid!.encoded),
      )
    draw.push(ops.endText())
    if (shape) {
      const horizontal = word.spread
        ? sizePt / shape.unitsPerEm
        : (word.width * pxToPt) / (shape.advance || 1)
      const vertical = sizePt / shape.unitsPerEm
      for (const [index, path] of shape.outlines) {
        const glyph = shape.glyphs[index]!
        draw.push(
          ops.pushGraphicsState(),
          ops.concatTransformationMatrix(
            horizontal,
            0,
            word.fakeItalic ? -0.25 * vertical : 0,
            -vertical,
            word.x * pxToPt + glyph.x * horizontal,
            height - baseline + glyph.y * vertical,
          ),
          ...ops.drawSvgPath(path, {
            x: 0,
            y: 0,
            scale: 1,
            color: fills ? ops.rgb(r, g, b) : undefined,
            borderColor: lineWidth ? ops.rgb(sr, sg, sb) : undefined,
            borderWidth: lineWidth / vertical,
          }),
          ops.popGraphicsState(),
        )
      }
    }
    draw.push(ops.popGraphicsState())
    page.pushOperators(...draw)
  }
  if (run !== null) page.pushOperators(endRun)
}

/** `parts` as one PDF, with the first one's document properties (conversions.md, Which sheets). */
export async function joinPdfs(parts: readonly Uint8Array[]): Promise<Uint8Array> {
  if (parts.length === 1) return parts[0]!
  const { PDFDocument, PDFName } = await import('pdf-lib')
  const out = await PDFDocument.create({ updateMetadata: false })
  for (const [index, bytes] of parts.entries()) {
    const part = await PDFDocument.load(bytes, { updateMetadata: false })
    for (const page of await out.copyPages(part, part.getPageIndices())) out.addPage(page)
    if (index > 0) continue
    const text = (value: string | undefined, set: (value: string) => void) =>
      value !== undefined && set(value)
    text(part.getTitle(), (v) => out.setTitle(v))
    text(part.getAuthor(), (v) => out.setAuthor(v))
    text(part.getSubject(), (v) => out.setSubject(v))
    text(part.getKeywords(), (v) => out.setKeywords([v]))
    text(part.getCreator(), (v) => out.setCreator(v))
    text(part.getProducer(), (v) => out.setProducer(v))
    const created = part.getCreationDate()
    if (created) out.setCreationDate(created)
    const modified = part.getModificationDate()
    if (modified) out.setModificationDate(modified)
    const lang = part.catalog.lookup(PDFName.of('Lang'))
    if (lang) out.catalog.set(PDFName.of('Lang'), lang)
  }
  return out.save()
}

export function addPdfLink(
  page: PDFPage,
  target: string | PdfTarget,
  rect: number[],
): PDFRef | void {
  const context = page.doc.context
  const annotation = context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: rect,
    Border: [0, 0, 0],
  })
  if (typeof target === 'string') {
    let href: string
    try {
      href = new URL(target).href
    } catch {
      return
    }
    // URI actions need ASCII, and unmatched parentheses break PDF literal strings.
    const hex = Array.from(href, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
    annotation.set(
      PDFName.of('A'),
      context.obj({ Type: 'Action', S: 'URI', URI: PDFHexString.of(hex) }),
    )
  } else annotation.set(PDFName.of('Dest'), pdfDestination(target))
  const ref = context.register(annotation)
  page.node.addAnnot(ref)
  return ref
}

export function addLinks(
  page: PDFPage,
  links: readonly PageLink[],
  pxToPt: number,
  resolve: (url: string) => string | PdfPlace | undefined = (url) => url,
  added?: (annotation: PDFRef, link: PageLink) => void,
): void {
  const height = page.getHeight()
  for (const link of links) {
    const target = resolve(link.url)
    if (!target) continue
    const annotation = addPdfLink(page, target, [
      link.left * pxToPt,
      height - link.bottom * pxToPt,
      link.right * pxToPt,
      height - link.top * pxToPt,
    ])
    if (annotation) added?.(annotation, link)
  }
}
