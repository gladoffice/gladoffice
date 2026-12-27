// SPDX-License-Identifier: Apache-2.0
/**
 * A small text PDF writer for the viewers' Save As PDF (an email, a notebook): blocks of
 * text laid out on A4 pages with pdf-lib, in the GladOffice fonts (Noto Sans, JetBrains
 * Mono and the script fallbacks, subset by `@gladoffice/fonts`), with pictures. Where the
 * fonts cannot be read it falls back to the standard PDF faces, which draw Latin text
 * only. Loaded only on Save As PDF.
 */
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

/** every character's font, per style; a character no face draws is left out */
type Faces = Record<Style, Map<string, PDFFont>>

async function embedFaces(
  pdf: PDFDocument,
  texts: Record<Style, string>,
  standard: boolean,
): Promise<Faces> {
  const { StandardFonts } = await import('pdf-lib')
  const faces: Faces = { sans: new Map(), bold: new Map(), mono: new Map() }
  if (!standard) {
    const [{ sfntBytes, fallbackRuns }, { loadFontkit, NO_LIGATURES }] = await Promise.all([
      import('@gladoffice/fonts'),
      import('@gladoffice/pdf-text'),
    ])
    pdf.registerFontkit(await loadFontkit())
    for (const style of Object.keys(faces) as Style[]) {
      const [family, weight] = FAMILY[style]
      const unique = [...new Set(texts[style].replace(/\s/g, ''))].join('')
      if (!unique) continue
      const byFamily = new Map<string, string>()
      for (const run of fallbackRuns(family, unique))
        byFamily.set(run.family, (byFamily.get(run.family) ?? '') + run.text)
      for (const [name, text] of byFamily) {
        const result = await sfntBytes(name, weight, text)
        if (!result.ok) continue
        for (const face of result.faces) {
          const font = await pdf.embedFont(face.bytes, { features: NO_LIGATURES })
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
    const missing = [...new Set(texts[style])].filter((c) => !faces[style].has(c))
    if (!missing.length) continue
    const font = await pdf.embedFont(standardFaces[style])
    const charset = new Set(font.getCharacterSet())
    for (const char of missing) if (charset.has(char.codePointAt(0)!)) faces[style].set(char, font)
  }
  return faces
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
  const faces = await embedFaces(pdf, texts, Boolean(options.standardFonts))

  let page: PDFPage = pdf.addPage(PAGE)
  let y = PAGE[1] - MARGIN
  const room = (height: number) => {
    if (y - height < MARGIN) {
      page = pdf.addPage(PAGE)
      y = PAGE[1] - MARGIN
    }
  }
  const charWidth = (map: Map<string, PDFFont>, char: string, size: number) => {
    const font = map.get(char)
    try {
      return font ? font.widthOfTextAtSize(char, size) : 0
    } catch {
      return 0
    }
  }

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
    const color = grey ? rgb(0.4, 0.4, 0.4) : rgb(0, 0, 0)
    for (const paragraph of block.text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
      const units =
        block.kind === 'mono'
          ? [...paragraph]
          : (paragraph.match(
              new RegExp(`\\s+|${WIDE.source}|[^\\s${WIDE.source.slice(1, -1)}]+`, 'gu'),
            ) ?? [])
      const lines = wrapUnits(
        units,
        (char) => charWidth(map, char, size),
        WIDTH,
        block.kind !== 'mono',
      )
      for (const text of lines) {
        room(lineHeight)
        y -= lineHeight
        let x = MARGIN
        let run = ''
        let runFont: PDFFont | undefined
        const flush = () => {
          if (run && runFont) {
            page.drawText(run, { x, y: y + size * 0.25, size, font: runFont, color })
            x += runFont.widthOfTextAtSize(run, size)
          }
          run = ''
        }
        for (const char of text) {
          const font = map.get(char)
          if (!font) continue
          if (font !== runFont) {
            flush()
            runFont = font
          }
          run += char
        }
        flush()
      }
    }
    y -= gap
  }
  return pdf.save()
}
