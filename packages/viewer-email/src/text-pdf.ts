// SPDX-License-Identifier: Apache-2.0
/**
 * A small text PDF writer for the viewers' Save As PDF (an email, a notebook): blocks of
 * text laid out on A4 pages with pdf-lib, in the GladOffice fonts (Noto Sans, JetBrains
 * Mono and the script fallbacks, subset by `@gladoffice/fonts`), with pictures. Where the
 * fonts cannot be read it falls back to the standard PDF faces, which draw Latin text
 * only. Loaded only on Save As PDF.
 */
import { firstStrongDir } from '@gladoffice/platform/text-direction'
import {
  bidiRuns,
  drawWords,
  embedShapedFont,
  loadFontkit,
  NO_LIGATURES,
  type EmbeddedFace,
  type Word,
} from '@gladoffice/pdf-text'
import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib'

export type PdfBlock =
  | { kind: 'title' | 'heading' | 'text' | 'mono' | 'label'; text: string }
  | { kind: 'picture'; bytes: Uint8Array; mimeType: string }
  | { kind: 'rule' }

export interface TextPdfOptions {
  title?: string
  /** the standard PDF faces only (no font files fetched) */
  standardFonts?: boolean
}

type Style = 'sans' | 'bold' | 'mono'
const FAMILY: Record<Style, [family: string, weight: number]> = {
  sans: ['Noto Sans', 400],
  bold: ['Noto Sans', 700],
  mono: ['JetBrains Mono', 400],
}
const BLOCK: Record<
  'title' | 'heading' | 'text' | 'mono' | 'label',
  { style: Style; size: number; gap: number; grey?: boolean }
> = {
  title: { style: 'bold', size: 16, gap: 10 },
  heading: { style: 'bold', size: 12, gap: 8 },
  text: { style: 'sans', size: 10.5, gap: 8 },
  mono: { style: 'mono', size: 9, gap: 8 },
  label: { style: 'sans', size: 9, gap: 2, grey: true },
}

const PAGE: [number, number] = [595.28, 841.89]
const MARGIN = 56
const WIDTH = PAGE[0] - MARGIN * 2

type Face = EmbeddedFace & { bytes?: Uint8Array; words: Word[] }
type Faces = Record<Style, Map<string, PDFFont>>

async function embedFaces(pdf: PDFDocument, texts: Record<Style, string>, standard: boolean) {
  const { StandardFonts } = await import('pdf-lib')
  const faces: Faces = { sans: new Map(), bold: new Map(), mono: new Map() }
  const embedded = new Map<string, Face>()
  if (!standard) {
    const { sfntBytes, fallbackRuns } = await import('@gladoffice/fonts')
    pdf.registerFontkit(await loadFontkit())
    for (const style of Object.keys(faces) as Style[]) {
      const [family, weight] = FAMILY[style]
      const unique = [...new Set(texts[style].replace(/\s/g, ''))].join('')
      if (!unique) continue
      const byFamily = new Map<string, string>()
      for (const run of fallbackRuns(family, unique))
        byFamily.set(run.family, (byFamily.get(run.family) ?? '') + run.text)
      for (const [name, text] of byFamily) {
        const result = await sfntBytes(name, weight, text + ' ')
        if (!result.ok) continue
        for (const face of result.faces) {
          const font = await pdf.embedFont(face.bytes, { features: NO_LIGATURES })
          embedded.set(font.ref.toString(), { font, bytes: face.bytes, baseline: 1, words: [] })
          for (const char of face.text) if (!faces[style].has(char)) faces[style].set(char, font)
        }
      }
    }
  }
  // the standard faces fill what the fonts left: Latin text where no font could be read
  const standardFaces: Record<Style, string> = {
    sans: StandardFonts.Helvetica,
    bold: StandardFonts.HelveticaBold,
    mono: StandardFonts.Courier,
  }
  for (const style of Object.keys(faces) as Style[]) {
    const map = faces[style]
    const space = map.get(' ')
    const chars = new Set(texts[style])
    // Even when emoji share the missing glyph, each needs its own Unicode mapping.
    if (space)
      for (const char of chars)
        if (!map.has(char) && /[\p{Extended_Pictographic}\p{Emoji_Component}]/u.test(char))
          map.set(char, space)
    const missing = [...chars].filter((c) => !map.has(c))
    if (!missing.length) continue
    const font = await pdf.embedFont(standardFaces[style])
    embedded.set(font.ref.toString(), { font, baseline: 1, words: [] })
    const charset = new Set(font.getCharacterSet())
    for (const char of missing) if (charset.has(char.codePointAt(0)!)) map.set(char, font)
  }
  return { faces, embedded }
}

const WIDE = /[ᄀ-ᇿ⺀-꓏가-힯豈-﫿︰-﹏＀-￯]/u

/** A paragraph's words and spaces in lines no wider than `max`; spaces at a break are dropped. */
export function wrapUnits(
  units: string[],
  charWidth: (char: string) => number,
  max: number,
  dropBreakSpaces: boolean,
): string[] {
  const lines: string[] = []
  let line = ''
  let width = 0
  for (const unit of units) {
    const unitWidth = [...unit].reduce((sum, c) => sum + charWidth(c), 0)
    if (line && width + unitWidth > max) {
      lines.push(line)
      line = ''
      width = 0
      if (dropBreakSpaces && /^\s+$/.test(unit)) continue
    }
    if (unitWidth <= max) {
      line += unit
      width += unitWidth
      continue
    }
    // a word wider than the line breaks between its characters
    for (const char of unit) {
      const w = charWidth(char)
      if (width + w > max && line) {
        lines.push(line)
        line = ''
        width = 0
      }
      line += char
      width += w
    }
  }
  lines.push(line)
  return lines
}

/** the PDF's bytes */
export async function textPdf(
  blocks: PdfBlock[],
  options: TextPdfOptions = {},
): Promise<Uint8Array> {
  const { PDFDocument, rgb } = await import('pdf-lib')
  const pdf = await PDFDocument.create({ updateMetadata: false })
  if (options.title) pdf.setTitle(options.title)
  pdf.setCreator('GladOffice')
  const texts: Record<Style, string> = { sans: ' ', bold: ' ', mono: ' ' }
  for (const block of blocks) if ('text' in block) texts[BLOCK[block.kind].style] += block.text
  const { faces, embedded } = await embedFaces(pdf, texts, Boolean(options.standardFonts))

  let page: PDFPage = pdf.addPage(PAGE)
  let y = PAGE[1] - MARGIN
  const room = (height: number) => {
    if (y - height < MARGIN) {
      page = pdf.addPage(PAGE)
      y = PAGE[1] - MARGIN
    }
  }
  const pages = new Map<PDFPage, Word[]>()
  for (const block of blocks) {
    if (block.kind === 'rule') {
      room(12)
      page.drawLine({
        start: { x: MARGIN, y: y - 4 },
        end: { x: PAGE[0] - MARGIN, y: y - 4 },
        thickness: 0.5,
        color: rgb(0.7, 0.7, 0.7),
      })
      y -= 12
      continue
    }
    if (block.kind === 'picture') {
      try {
        const image =
          block.mimeType === 'image/png'
            ? await pdf.embedPng(block.bytes)
            : await pdf.embedJpg(block.bytes)
        const scale = Math.min(1, WIDTH / image.width, (PAGE[1] * 0.6) / image.height)
        const [w, h] = [image.width * scale, image.height * scale]
        room(h + 8)
        page.drawImage(image, { x: MARGIN, y: y - h, width: w, height: h })
        y -= h + 8
      } catch {
        // a picture pdf-lib cannot read is left out
      }
      continue
    }
    const { style, size, gap, grey } = BLOCK[block.kind]
    const map = faces[style]
    const lineHeight = size * 1.35
    const color: Word['color'] = grey ? [0.4, 0.4, 0.4, 1] : [0, 0, 0, 1]
    for (const paragraph of block.text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
      const base = firstStrongDir(paragraph) ?? 'ltr'
      const units =
        block.kind === 'mono'
          ? [...paragraph]
          : (paragraph.match(
              new RegExp(`\\s+|${WIDE.source}|[^\\s${WIDE.source.slice(1, -1)}]+`, 'gu'),
            ) ?? [])
      const lines = wrapUnits(
        units,
        (char) => map.get(char)?.widthOfTextAtSize(char, size) ?? 0,
        WIDTH,
        block.kind !== 'mono',
      )
      for (const text of lines) {
        room(lineHeight)
        y -= lineHeight
        const line: { start: number; runs: Word[] }[] = []
        let x = 0
        for (const { start, end, direction } of bidiRuns(text, base)) {
          const runs: Word[] = []
          for (const char of text.slice(start, end)) {
            const last = runs.at(-1)
            const font = map.get(char)
            if (!font) continue
            const url = font.ref.toString()
            if (last && (last.face.url === url || char === ' ')) last.text += char
            else
              runs.push({
                text: char,
                direction,
                x: 0,
                top: PAGE[1] - y - size * 0.25,
                height: 0,
                width: 0,
                size,
                color,
                face: { url, bold: style === 'bold', italic: false },
                fakeBold: false,
                clip: null,
              })
          }
          for (const word of direction === 'rtl' ? runs.slice().reverse() : runs) {
            const face = embedded.get(word.face.url)!
            face.words.push(word)
            word.width = face.font.widthOfTextAtSize(word.text, size)
            word.x = x
            x += word.width
          }
          // Place runs visually but emit them in source order for copying.
          line.push({ start, runs })
        }
        const offset = MARGIN + (base === 'rtl' ? WIDTH - x : 0)
        const words = pages.get(page) ?? []
        for (const { runs } of line.sort((a, b) => a.start - b.start)) {
          for (const word of runs) word.x += offset
          words.push(...runs)
        }
        pages.set(page, words)
      }
    }
    y -= gap
  }
  for (const face of embedded.values())
    if (face.bytes && face.words.length)
      face.shapes = await embedShapedFont(pdf, face.font, face.bytes, face.words)
  for (const [page, words] of pages) await drawWords(page, words, 1, embedded)
  return pdf.save()
}
