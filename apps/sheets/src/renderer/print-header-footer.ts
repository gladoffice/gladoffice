// SPDX-License-Identifier: Apache-2.0
/// Excel headers and footers as Chromium print templates, for print-html.ts.

import { escapeMarkup } from '@gladoffice/platform/escape'
import { writtenDate } from '@gladoffice/platform/region'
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

/// Field codes → template HTML: &P/&N become Chromium's live pageNumber/
/// totalPages spans, static codes (&D &T &F &A, && literal) resolve now,
/// &G becomes the section's picture (nothing when the slot has none, like
/// Excel), &Z (the folder) prints nothing, as a web page is never told it,
/// everything else is HTML-escaped verbatim.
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
  const flush = (): void => {
    html += escapeMarkup(literal)
    literal = ''
  }
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? ''
    if (character !== '&') {
      literal += character
      continue
    }
    const code = text[index + 1]
    if (code === undefined) {
      literal += '&'
      break
    }
    index += 1
    switch (code) {
      case '&':
        literal += '&'
        break
      case 'P':
        flush()
        html += '<span class="pageNumber"></span>'
        break
      case 'N':
        flush()
        html += '<span class="totalPages"></span>'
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
        literal += `&${code}`
    }
  }
  flush()
  return html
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
