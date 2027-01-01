// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// A printed cell's markup: its styles, its alignment and its text (print-html.ts).

import { BorderStyleTypes } from '@univerjs/core'
import type { Lang } from '@gladoffice/i18n'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { gradientCss } from './cell-gradient'
import { getLang } from './i18n/locale'
import { round } from './print-header-footer'
import { finitePt } from './print-lines'
import { resolveBidiDirection } from './rtl-text-fix'

/**
 * UI-language CJK fallback for the print stack (mirrors the :lang() variables in styles.css),
 * then the subsets the grid appends to its canvas fonts (lazy-fonts.ts), which the print
 * frame carries (print-pages.ts, scriptFallbackRules)
 */
export function printCjkFonts(lang: Lang): string {
  const scripts = "'Noto Sans CJK GO', 'Noto Sans Arabic'"
  switch (lang) {
    case 'ja':
      return `'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Yu Gothic', 'Meiryo', ${scripts}`
    case 'ko':
      return `'Apple SD Gothic Neo', 'Malgun Gothic', ${scripts}`
    case 'zh-TW':
      return `'PingFang TC', 'Microsoft JhengHei', ${scripts}`
    default:
      return `'PingFang SC', ${scripts}`
  }
}

/// The text style of a rich-text run (Univer ITextStyle fields the layout reads).
export interface PrintTextStyle {
  readonly bl?: number
  readonly it?: number
  readonly ul?: { s?: number; t?: number } | null
  readonly st?: { s?: number } | null
  readonly fs?: number
  readonly ff?: string | null
  readonly cl?: { rgb?: string | null } | null
  /// BaselineOffset: 2 subscript, 3 superscript
  readonly va?: number
}

/// The ICellData fields the layout reads: a rich-text cell's document.
export interface PrintCellData {
  readonly custom?: Record<string, unknown> | null
  readonly p?: {
    readonly body?: {
      readonly dataStream?: string
      readonly textRuns?: readonly { st: number; ed: number; ts?: PrintTextStyle | null }[]
    }
  } | null
}

/// The IStyleData fields the layout reads (all optional in Univer).
export interface PrintCellStyle {
  readonly bl?: number
  readonly it?: number
  readonly ul?: { s?: number; t?: number } | null
  readonly st?: { s?: number } | null
  readonly fs?: number
  readonly ff?: string | null
  readonly cl?: { rgb?: string | null } | null
  readonly bg?: { rgb?: string | null } | null
  readonly ht?: number
  readonly vt?: number
  readonly tb?: number
  /// Indent: Univer keeps it as left padding in px (INDENT_STEP_PX a step).
  readonly pd?: { l?: number } | null
  readonly tr?: { a?: number; v?: number } | null
  readonly bd?: Partial<
    Record<'t' | 'b' | 'l' | 'r', { s?: number; cl?: { rgb?: string | null } | null } | null>
  > | null
}

/// Print weight of a cell border by Univer BorderStyleTypes value: Excel
/// prints thin at 0.75pt (1px @ 96dpi), medium at 1.5pt and thick at
/// 2.25pt — the same 1 : 2 : 3 ladder the grid draws. Dash patterns keep
/// printing solid (unchanged); only the weight is mapped here.
export function printBorderWidthPt(style: number | undefined): number {
  switch (style) {
    case BorderStyleTypes.MEDIUM:
    case BorderStyleTypes.MEDIUM_DASHED:
    case BorderStyleTypes.MEDIUM_DASH_DOT:
    case BorderStyleTypes.MEDIUM_DASH_DOT_DOT:
      return 1.5
    case BorderStyleTypes.THICK:
      return 2.25
    default:
      return 0.75
  }
}

export type Align = 'left' | 'center' | 'right'

/// Univer WrapStrategy.WRAP
export const WRAP = 3

/// The cell's horizontal alignment; general aligns numbers right, booleans centre, and text to
/// the side its first letter reads from, as the grid does (rtl-text-fix.ts).
export function horizontalAlign(
  style: PrintCellStyle | null,
  rawValue: unknown,
  text: string,
): Align {
  if (style?.ht === 1) return 'left'
  if (style?.ht === 2) return 'center'
  if (style?.ht === 3) return 'right'
  if (typeof rawValue === 'number') return 'right'
  if (typeof rawValue === 'boolean') return 'center'
  return resolveBidiDirection(text) === 'rtl' ? 'right' : 'left'
}

/// The cell padding in pt: 1pt 3pt, plus the indent on the side the text is aligned to.
function paddingCss(style: PrintCellStyle | null, align: Align): string {
  const indentPt = Math.max(0, finitePt(style?.pd?.l ?? 0, 0) * 0.75)
  const left = align === 'left' ? 3 + indentPt : 3
  const right = align === 'right' ? 3 + indentPt : 3
  return `padding:1pt ${round(right)}pt 1pt ${round(left)}pt`
}

export function textCss(style: PrintTextStyle | PrintCellStyle | null | undefined): string[] {
  const rules: string[] = []
  if (style?.bl === 1) rules.push('font-weight:700')
  if (style?.it === 1) rules.push('font-style:italic')
  const decorations = [
    style?.ul?.s === 1 ? 'underline' : '',
    style?.st?.s === 1 ? 'line-through' : '',
  ].filter(Boolean)
  if (decorations.length > 0) rules.push(`text-decoration:${decorations.join(' ')}`)
  if (style?.ul?.s === 1 && style.ul.t === 10) rules.push('text-decoration-style:double')
  if (style?.fs) rules.push(`font-size:${round(style.fs)}pt`)
  // a font name comes straight from styles.xml; anything outside the whitelist could
  // close the style attribute and inject markup into the exported page
  const family = style?.ff?.replace(/[^\p{L}\p{N} \-_.]/gu, '')
  // fallbacks mirror the body stack: an uninstalled family (e.g. Aptos)
  // must not drop to the browser's serif default in the exported page
  if (family)
    rules.push(
      `font-family:'${family}',Calibri,'Helvetica Neue',Arial,${printCjkFonts(getLang())},sans-serif`,
    )
  if (style?.cl?.rgb) rules.push(`color:${cssColor(style.cl.rgb)}`)
  return rules
}

/// The cell's text: its rich-text runs when it has them, else the display string.
export function cellContentHtml(text: string, data: PrintCellData | null): string {
  const body = data?.p?.body
  const runs = body?.textRuns
  if (!runs?.length || body?.dataStream === undefined) return escapeMarkup(text)
  // the document's text: \r is a paragraph break, the stream ends with \r\n
  const stream = body.dataStream.replace(/\r?\n$/, '').replace(/\r$/, '')
  if (stream.replace(/\r/g, '\n') !== text.replace(/\r\n?/g, '\n')) return escapeMarkup(text)
  const piece = (from: number, to: number) =>
    escapeMarkup(stream.slice(from, to).replace(/\r/g, '\n'))
  let out = ''
  let cursor = 0
  for (const run of [...runs].sort((a, b) => a.st - b.st)) {
    const start = Math.max(cursor, run.st)
    const end = Math.min(stream.length, run.ed)
    if (end <= start) continue
    out += piece(cursor, start)
    const rules = textCss(run.ts)
    if (run.ts?.va === 2 || run.ts?.va === 3) {
      rules.push(`vertical-align:${run.ts.va === 2 ? 'sub' : 'super'}`)
      rules.push(`font-size:${run.ts.fs ? `${round(run.ts.fs * 0.75)}pt` : '0.75em'}`)
    }
    out += rules.length
      ? `<span style="${rules.join(';')}">${piece(start, end)}</span>`
      : piece(start, end)
    cursor = end
  }
  return out + piece(cursor, stream.length)
}

/// The text's block on its line: text too long even for its neighbours is cut where
/// Excel cuts it (a right-aligned text loses its start, a centred one both ends).
const ALIGN_ITEMS: Record<Align, string> = {
  left: 'flex-start',
  center: 'center',
  right: 'flex-end',
}

/// Text that runs on into `leftPt` / `rightPt` of empty neighbours: a box over the
/// cell and those neighbours, clipped there (left-aligned text has no left run-on,
/// right-aligned none on the right). Centred text stays centred on its cell: the inner
/// box is as wide on both sides. The text is one block, so rich-text runs stay inline.
export function runOnHtml(
  content: string,
  style: PrintCellStyle | null,
  align: Align,
  leftPt: number,
  rightPt: number,
  text: string,
): string {
  const justify = style?.vt === 1 ? 'flex-start' : style?.vt === 2 ? 'center' : 'flex-end'
  // the boxes read left to right, so that their sides are those of `align`
  const dir = resolveBidiDirection(text) === 'rtl' ? ' dir="rtl"' : ''
  const wing = align === 'center' ? Math.max(leftPt, rightPt) : 0
  const inner =
    `left:${round(leftPt - wing)}pt;right:${round(rightPt - wing)}pt;` +
    `justify-content:${justify};align-items:${ALIGN_ITEMS[align]};` +
    (align === 'center' ? 'padding:1pt 3pt' : paddingCss(style, align))
  return (
    `<div class="ov" style="left:${round(-leftPt)}pt;right:${round(-rightPt)}pt">` +
    `<div style="${inner}"><span${dir}>${content}</span></div></div>`
  )
}

export function cellCss(
  style: PrintCellStyle | null,
  align: Align,
  gridlines: boolean,
  text: string,
  rtlSheet: boolean,
): string {
  const rules = textCss(style)
  if (resolveBidiDirection(text) === 'rtl') rules.push('direction:rtl')
  if (style?.bg?.rgb) rules.push(`background:${gradientCss(style.bg) ?? cssColor(style.bg.rgb)}`)
  rules.push(`text-align:${style?.ht === 4 ? 'justify' : align}`)
  rules.push(paddingCss(style, align))
  if (style?.vt === 1) rules.push('vertical-align:top')
  else if (style?.vt === 2) rules.push('vertical-align:middle')
  rules.push(style?.tb === 3 ? 'white-space:pre-wrap;word-break:break-word' : 'white-space:pre')
  const defaultBorder = gridlines ? '0.5pt solid #c0c0c0' : 'none'
  for (const [edge, css] of [
    ['t', 'top'],
    ['b', 'bottom'],
    // Excel's left border of a right-to-left sheet is the one towards column A
    [rtlSheet ? 'r' : 'l', 'left'],
    [rtlSheet ? 'l' : 'r', 'right'],
  ]) {
    const border = style?.bd?.[edge as 't' | 'b' | 'l' | 'r']
    rules.push(
      `border-${css}:${
        border
          ? `${printBorderWidthPt(border.s)}pt solid ${cssColor(border.cl?.rgb ?? '#000000')}`
          : defaultBorder
      }`,
    )
  }
  return rules.join(';')
}

function cssColor(rgb: string): string {
  return /^(#[0-9a-fA-F]{3,8}|rgba?\([\d ,.%]+\))$/.test(rgb) ? rgb : '#000'
}
