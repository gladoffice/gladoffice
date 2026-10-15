// SPDX-License-Identifier: Apache-2.0
/**
 * The words as real PDF text over a page picture. Each face is embedded once per
 * document, cut by hb-subset to the characters the document draws (`subset.ts`). Each
 * word is stretched or squeezed to the width the browser gave it, so the text sits where
 * the page picture had it.
 */
import type { PDFDocument, PDFFont, PDFName, PDFPage } from 'pdf-lib'
import type { Subsetter } from './subset'
import type { FaceLoader, Word } from './words'
import { embedShapedFont, glyphCode, type EncodedShape } from './shaped-font'

/** An embedded face: the PDF font and where its baseline sits in a line box. */
export interface EmbeddedFace {
  font: PDFFont
  baseline: number
  shapes?: Map<Word, EncodedShape>
}

/**
 * One glyph per character, as the pages lay text out (`font-variant-ligatures: none`):
 * fontkit's default shaping would join "ti" or "fi" into a ligature glyph whose text
 * pdf.js and search tools cannot read back.
 */
const NO_LIGATURES = { liga: false, clig: false, dlig: false, hlig: false, calt: false }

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
    const bytes = await subsetter.subset(face.bytes, [...new Set(text)].join(''))
    const font = await pdf.embedFont(bytes, { subset: false, features: NO_LIGATURES })
    const uses = words.filter((word) => word.face.url === url)
    faces.set(url, {
      font,
      baseline: face.baseline,
      shapes: uses.some((word) => word.direction === 'rtl')
        ? await embedShapedFont(pdf, font, bytes, uses)
        : undefined,
    })
  }
  return faces
}

/** Draws the words on `page` (the PDF page is `pxToPt` points per page px). */
export async function drawWords(
  page: PDFPage,
  words: Word[],
  pxToPt: number,
  faces: Map<string, EmbeddedFace>,
): Promise<void> {
  const ops = await import('pdf-lib')
  const height = page.getHeight()
  // one resource name per font and per opacity on the page
  const fontKeys = new Map<PDFFont, PDFName>()
  const alphaKeys = new Map<number, PDFName>()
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
    const natural = shape
      ? (shape.advance * sizePt) / shape.unitsPerEm
      : font.widthOfTextAtSize(word.text, sizePt)
    const squeeze = natural > 0 ? (word.width * pxToPt * 100) / natural : 100
    const baseline = (word.top + word.height * face.baseline) * pxToPt
    const [r, g, b, a] = word.color
    const draw = [ops.pushGraphicsState()]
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
    if (a < 1) {
      let alphaKey = alphaKeys.get(a)
      if (!alphaKey) {
        const state = page.doc.context.obj({ Type: 'ExtGState', ca: a, CA: a })
        alphaKey = page.node.newExtGState('GS', state)
        alphaKeys.set(a, alphaKey)
      }
      draw.push(ops.setGraphicsState(alphaKey))
    }
    draw.push(
      ops.setFillingRgbColor(r, g, b),
      ops.beginText(),
      ops.setFontAndSize(fontKey, sizePt),
      ops.setCharacterSqueeze(Math.min(200, Math.max(50, squeeze))),
    )
    if (word.fakeBold)
      draw.push(
        ops.setTextRenderingMode(ops.TextRenderingMode.FillAndOutline),
        ops.setLineWidth(sizePt / 30),
        ops.setStrokingRgbColor(r, g, b),
      )
    if (shape) {
      const horizontal = (word.width * pxToPt) / (shape.advance || 1)
      const vertical = sizePt / shape.unitsPerEm
      // Positions are visual, but content order is logical for extraction, including
      // ligatures and marks. No Unicode presentation forms are written to ToUnicode.
      const indices = shape.glyphs.map((_, i) => i)
      if (word.direction === 'rtl') indices.reverse()
      for (const index of indices) {
        if (shape.outlines.has(index)) continue
        const glyph = shape.glyphs[index]!
        for (let part = 0; part < shape.codes[index]!.length; part++) {
          draw.push(
            ops.setTextRenderingMode(
              part
                ? ops.TextRenderingMode.Invisible
                : word.fakeBold
                  ? ops.TextRenderingMode.FillAndOutline
                  : ops.TextRenderingMode.Fill,
            ),
            ops.beginMarkedContent('Span'),
            ops.setTextMatrix(
              1,
              0,
              word.fakeItalic ? 0.25 : 0,
              1,
              word.x * pxToPt + glyph.x * horizontal,
              height - baseline + glyph.y * vertical,
            ),
            ops.showText(glyphCode(shape, index, part)),
            ops.endMarkedContent(),
          )
        }
      }
    } else
      draw.push(
        // Chromium's synthetic oblique: x shifts by a quarter of the height above the baseline
        ops.setTextMatrix(1, 0, word.fakeItalic ? 0.25 : 0, 1, word.x * pxToPt, height - baseline),
        ops.showText(font.encodeText(word.text)),
      )
    draw.push(ops.endText())
    if (shape) {
      const horizontal = (word.width * pxToPt) / (shape.advance || 1)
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
            color: ops.rgb(r, g, b),
            borderColor: word.fakeBold ? ops.rgb(r, g, b) : undefined,
            borderWidth: word.fakeBold ? shape.unitsPerEm / 30 : 0,
          }),
          ops.popGraphicsState(),
        )
      }
    }
    draw.push(ops.popGraphicsState())
    page.pushOperators(...draw)
  }
}
