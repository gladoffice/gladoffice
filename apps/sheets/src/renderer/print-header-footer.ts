// SPDX-License-Identifier: Apache-2.0
/// Excel headers and footers as Chromium print templates, for print-html.ts.

import { escapeMarkup } from '@gladoffice/platform/escape'
import { writtenDate } from '@gladoffice/platform/region'
import { HEADER_FOOTER_TOKEN } from '@gladoffice/xlsx-gateway/glad/header-footer'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'

import type { HeaderFooterParts } from './edit-journal'
import type { PrintMargins } from './print-settings'

/// A `&G` picture resolved to bytes for the print templates.
export interface HeaderFooterPictureImage {
  readonly dataUrl: string
  readonly widthPt: number
  readonly heightPt: number
}

/// Pictures keyed by VML slot: L/C/R × H/F plus an EVEN or FIRST suffix for
/// the page variants (`LH`, `CFFIRST`, `RHEVEN`).
export type HeaderFooterPictures = ReadonlyMap<string, HeaderFooterPictureImage>

/// Pictures for the three sections of one header or footer.
interface SectionPictures {
  readonly left?: HeaderFooterPictureImage | undefined
  readonly center?: HeaderFooterPictureImage | undefined
  readonly right?: HeaderFooterPictureImage | undefined
}

export type PageVariant = 'odd' | 'even' | 'first'

/// The `&G` pictures of one header or footer's three sections, for one page
/// variant (VML slot ids: LH/CH/RH, LF/CF/RF, plus EVEN/FIRST).
export function sectionPictures(
  pictures: HeaderFooterPictures,
  kind: 'header' | 'footer',
  variant: PageVariant,
): SectionPictures {
  const suffix = variant === 'odd' ? '' : variant.toUpperCase()
  const slot = (section: 'L' | 'C' | 'R') =>
    pictures.get(`${section}${kind === 'header' ? 'H' : 'F'}${suffix}`)
  const left = slot('L')
  const center = slot('C')
  const right = slot('R')
  return {
    ...(left === undefined ? {} : { left }),
    ...(center === undefined ? {} : { center }),
    ...(right === undefined ? {} : { right }),
  }
}

/// Header/footer text size before scaleWithDoc applies.
const HEADER_FOOTER_FONT_SIZE_PT = 9

/// One left/center/right header or footer as a Chromium print template
/// (rendered in the page's margin box; undefined when the parts are empty).
/// `scale` is the print scale the text and pictures follow (1 when the
/// header/footer keeps its size).
export function buildHeaderFooterTemplate(
  parts: HeaderFooterParts,
  kind: 'header' | 'footer',
  margins: PrintMargins,
  fileName: string,
  sheetName: string,
  now: Date,
  pictures: SectionPictures = {},
  scale = 1,
): string | undefined {
  const sections = [parts.left ?? '', parts.center ?? '', parts.right ?? '']
  if (sections.every((text) => text === '')) return undefined
  const sectionPicture = [pictures.left, pictures.center, pictures.right]
  const rendered = sections.map((text, index) =>
    renderHeaderFooterHtml(text, fileName, sheetName, now, sectionPicture[index], scale),
  )
  const fontSizePt = round(HEADER_FOOTER_FONT_SIZE_PT * scale)
  // Excel offsets the header/footer from the paper edge by its own margin.
  const offset =
    kind === 'header'
      ? `padding-top:${round(margins.header)}in`
      : `padding-bottom:${round(margins.footer)}in`
  // Equal thirds like Excel's sections; an oversized picture or unbreakable
  // text overflows its neighbours instead of squeezing them.
  const spanStyle = 'flex:1;min-width:0;white-space:pre-wrap'
  // Chromium's template document is content-box; without an inline
  // border-box the width:100% + side padding overflows the page and
  // shifts/clips the sections.
  return (
    `<div style="box-sizing:border-box;display:flex;width:100%;font-size:${fontSizePt}pt;color:#000;` +
    `font-family:Calibri,'Helvetica Neue',Arial,sans-serif;` +
    `padding-left:${round(margins.left)}in;padding-right:${round(margins.right)}in;${offset}">` +
    `<span style="${spanStyle}">${rendered[0]}</span>` +
    `<span style="${spanStyle};text-align:center">${rendered[1]}</span>` +
    `<span style="${spanStyle};text-align:right">${rendered[2]}</span></div>`
  )
}

/// The font a section's codes have set so far.
interface HeaderFooterFont {
  family?: string
  bold: boolean
  italic: boolean
  sizePt?: number
  color?: string
  underline?: 'single' | 'double' | undefined
  strike: boolean
  raised?: 'super' | 'sub' | undefined
}

function fontCss(font: HeaderFooterFont, scale: number): string {
  const rules: string[] = []
  if (font.family)
    rules.push(`font-family:'${font.family}',Calibri,'Helvetica Neue',Arial,sans-serif`)
  if (font.bold) rules.push('font-weight:700')
  if (font.italic) rules.push('font-style:italic')
  if (font.sizePt || font.raised) {
    const size = (font.sizePt ?? HEADER_FOOTER_FONT_SIZE_PT) * (font.raised ? 0.65 : 1)
    rules.push(`font-size:${round(size * scale)}pt`)
  }
  if (font.raised) rules.push(`vertical-align:${font.raised}`)
  if (font.color) rules.push(`color:${font.color}`)
  const lines = [font.underline && 'underline', font.strike && 'line-through'].filter(Boolean)
  if (lines.length) rules.push(`text-decoration:${lines.join(' ')}`)
  if (font.underline === 'double') rules.push('text-decoration-style:double')
  return rules.join(';')
}

/// Codes → template HTML: &P/&N become Chromium's live pageNumber/
/// totalPages spans, static codes (&D &T &F &A, && literal) resolve now,
/// &G becomes the section's picture (nothing when the slot has none, like
/// Excel), &Z (the folder) prints nothing, as a web page is never told it,
/// the font codes style what follows them, everything else is HTML-escaped verbatim.
export function renderHeaderFooterHtml(
  text: string,
  fileName: string,
  sheetName: string,
  now: Date,
  picture?: HeaderFooterPictureImage,
  scale = 1,
): string {
  let html = ''
  let literal = ''
  const font: HeaderFooterFont = { bold: false, italic: false, strike: false }
  const put = (content: string): void => {
    const css = fontCss(font, scale)
    html += css && content ? `<span style="${css}">${content}</span>` : content
  }
  const flush = (): void => {
    put(escapeMarkup(literal))
    literal = ''
  }
  for (const [token] of text.matchAll(HEADER_FOOTER_TOKEN)) {
    if (!token.startsWith('&')) {
      literal += token
      continue
    }
    const code = token[1]!.toUpperCase()
    if (/["\dKBIUESXY]/.test(code)) {
      flush()
      applyFontCode(font, code, token)
      continue
    }
    switch (code) {
      case '&':
        literal += '&'
        break
      case 'P':
        flush()
        put('<span class="pageNumber"></span>')
        break
      case 'N':
        flush()
        put('<span class="totalPages"></span>')
        break
      case 'D':
        literal += writtenDate(now, {}, regionFormats().locale)
        break
      case 'T':
        literal += writtenDate(now, { timeStyle: 'medium' }, regionFormats().locale)
        break
      case 'F':
        literal += fileName
        break
      case 'A':
        literal += sheetName
        break
      case 'Z':
        break
      case 'G':
        if (picture) {
          flush()
          html += pictureHtml(picture, scale)
        }
        break
      default:
        literal += token
    }
  }
  flush()
  return html
}

function applyFontCode(font: HeaderFooterFont, code: string, token: string): void {
  if (code === '"') {
    const [family = '', style = ''] = token.replace(/^&"|"$/g, '').split(',')
    // "-" is the sheet's own font; the name comes from the file and goes into a style attribute
    font.family = family === '-' ? '' : family.replace(/[^\p{L}\p{N} \-_.]/gu, '')
    font.bold = /bold/i.test(style)
    font.italic = /italic|oblique/i.test(style)
  } else if (/\d/.test(code)) {
    const size = Number(token.slice(1))
    if (size >= 1 && size <= 409) font.sizePt = size
  } else if (code === 'K') {
    // a theme colour (`01+000`) prints black: its palette is not known here
    const color = token.slice(2)
    font.color = /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : ''
  } else if (code === 'B') font.bold = !font.bold
  else if (code === 'I') font.italic = !font.italic
  else if (code === 'S') font.strike = !font.strike
  else if (code === 'U') font.underline = font.underline === 'single' ? undefined : 'single'
  else if (code === 'E') font.underline = font.underline === 'double' ? undefined : 'double'
  else if (code === 'X') font.raised = font.raised === 'super' ? undefined : 'super'
  else font.raised = font.raised === 'sub' ? undefined : 'sub'
}

/// The picture at its declared size times the print scale (points → CSS px
/// at 96/72). The data URL is built from a validated media type and base64
/// payload; escaping it anyway keeps the attribute closed no matter what.
function pictureHtml(picture: HeaderFooterPictureImage, scale: number): string {
  const width = round((picture.widthPt * scale * 96) / 72)
  const height = round((picture.heightPt * scale * 96) / 72)
  return (
    `<img src="${escapeMarkup(picture.dataUrl)}" ` +
    `style="width:${width}px;height:${height}px;vertical-align:bottom">`
  )
}

export function round(value: number): number {
  return Math.round(value * 100) / 100
}
