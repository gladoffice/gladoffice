// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { HfCellParaProps, HfTableCell, HfTableRow, Run } from '@gladoffice/docx-engine'
import { cssRunFontFamily, runLetterSpacingCss, runsLineFactor } from '../../line-metrics'
import { borderCssStyle, borderDrawnPx, isDrawnBorder } from '../border-metrics'
import { setDkColor } from '../dark-page'
import { hexColor } from '../text-color'
import { TWIPS_PER_PX, hfParaLineHeightCss } from './tabs'

/** w:pBdr line CSS; w:sz is the width of one line of a double or triple border */
export function paraBorderCss(line?: { color?: string; szPt?: number; val?: string }): string {
  const style = line?.val ?? 'single'
  const px = borderDrawnPx({ style, szEighths: line?.szPt && line.szPt * 8 })
  return `${px}px ${borderCssStyle(style)} #${hexColor(line?.color) ?? '000'}`
}

export type ParaBorderPadding = Partial<
  Record<'paddingTop' | 'paddingRight' | 'paddingBottom' | 'paddingLeft', string>
>

/**
 * Padding for the drawn w:pBdr sides only, as longhands so a direct side and a
 * style-level side on different edges layer per side (Word merges pBdr per
 * side). Top/bottom: the line sits w:space pt from the text and the gap is
 * part of the paragraph height; left/right keep the legacy 4px text inset.
 */
export function paraBorderPadding(
  drawn: string,
  lines?: Partial<Record<'t' | 'b' | 'l' | 'r', { spacePt?: number } | null>>,
): ParaBorderPadding {
  const out: ParaBorderPadding = {}
  const v = (ch: 't' | 'b') => {
    const space = lines?.[ch]?.spacePt
    return space ? `${space}pt` : '0'
  }
  if (drawn.includes('t')) out.paddingTop = v('t')
  if (drawn.includes('r')) out.paddingRight = '4px'
  if (drawn.includes('b')) out.paddingBottom = v('b')
  if (drawn.includes('l')) out.paddingLeft = '4px'
  return out
}

const PADDING_PROP = {
  paddingTop: 'padding-top',
  paddingRight: 'padding-right',
  paddingBottom: 'padding-bottom',
  paddingLeft: 'padding-left',
} as const

export function paraBorderPaddingDecls(padding: ParaBorderPadding): string[] {
  return (Object.keys(PADDING_PROP) as Array<keyof typeof PADDING_PROP>)
    .filter((k) => padding[k] !== undefined)
    .map((k) => `${PADDING_PROP[k]}:${padding[k]}`)
}

/** One OOXML border → CSS border value; 'none' means explicitly borderless */
export function borderLineCss(
  b: { style: string; szEighths?: number; color?: string } | undefined | null,
): string | null {
  if (!b) return null
  if (!isDrawnBorder(b)) return 'none'
  const hex = hexColor(b.color)
  const color = hex ? `#${hex}` : '#000'
  return `${borderDrawnPx(b)}px ${borderCssStyle(b.style)} ${color}`
}

const px = (twips: number) => `${(twips / TWIPS_PER_PX).toFixed(1)}px`

/** Word's default cell margins (twips) for sides the table / cell leaves undeclared */
const HF_CELL_MAR = { top: 0, right: 108, bottom: 0, left: 108 } as const

/** cell box declarations (camelCase), its border CSS per side (callers add the
 *  dark-page twins) and the text-area width tabs lay out against */
export interface HfCellGeometry {
  style: Record<string, string>
  borders: Partial<Record<'t' | 'b' | 'l' | 'r', string>>
  textWidthPx?: number
}

/** Layout-table cell box: declared column width (or its share of the row),
 *  cell margins as padding, vertical alignment, resolved borders. */
export function hfCellGeometry(cell: HfTableCell): HfCellGeometry {
  const style: Record<string, string> = {}
  const mar = { ...HF_CELL_MAR, ...cell.marTwips }
  let textWidthPx: number | undefined
  if (cell.widthTwips) {
    style.width = px(cell.widthTwips)
    style.flex = '0 0 auto'
    textWidthPx = Math.max(0, cell.widthTwips - mar.left - mar.right) / TWIPS_PER_PX
  } else if (cell.widthPct) style.width = `${cell.widthPct}%`
  if (cell.marTwips || cell.widthTwips || cell.borders) {
    style.padding = `${px(mar.top)} ${px(mar.right)} ${px(mar.bottom)} ${px(mar.left)}`
  }
  if (cell.vAlign === 'center') style.justifyContent = 'center'
  else if (cell.vAlign === 'bottom') style.justifyContent = 'flex-end'
  if (cell.align) {
    style.textAlign =
      cell.align === 'left' || cell.align === 'center' || cell.align === 'right'
        ? cell.align
        : 'justify'
  }
  const borders: HfCellGeometry['borders'] = {}
  const sides = [
    ['top', 't', 'borderTop'],
    ['right', 'r', 'borderRight'],
    ['bottom', 'b', 'borderBottom'],
    ['left', 'l', 'borderLeft'],
  ] as const
  for (const [side, key, prop] of sides) {
    const css = borderLineCss(cell.borders?.[side])
    if (!css || css === 'none') continue
    style[prop] = css
    borders[key] = css
  }
  return { style, borders, ...(textWidthPx != null ? { textWidthPx } : {}) }
}

/** Layout-table row box: left offset of the table edge and the declared w:trHeight */
export function hfRowStyle(row: HfTableRow | undefined): Record<string, string> {
  const style: Record<string, string> = {}
  if (!row) return style
  // the strip clips at its edge, so a legacy table hanging into the margin
  // (tblInd below the cell margin) starts flush with it instead
  if (row.indentTwips && row.indentTwips > 0) {
    style[row.bidiVisual ? 'marginRight' : 'marginLeft'] = px(row.indentTwips)
  }
  if (row.bidiVisual) style.flexDirection = 'row-reverse'
  if (row.heightTwips) {
    if (row.heightRule === 'exact') {
      style.height = px(row.heightTwips)
      style.overflow = 'hidden'
    } else style.minHeight = px(row.heightTwips)
  }
  return style
}

/** w:ind of a stacked strip paragraph (twips): logical margins (RTL-aware), so a w:pBdr border
 *  keeps its own padding and draws at the indent edge like Word. Tabbed paragraphs
 *  stay full-width: their stops are laid out from the column edge (hfTabSegments). */
export function hfParaIndentStyle(para: {
  indentLeft?: number
  indentRight?: number
  indentFirstLine?: number
  runs?: Array<{ text: string }>
}): Record<string, string> {
  const style: Record<string, string> = {}
  if (para.runs?.some((r) => r.text.includes('\t'))) return style
  if (para.indentLeft) style.marginInlineStart = px(para.indentLeft)
  if (para.indentRight) style.marginInlineEnd = px(para.indentRight)
  if (para.indentFirstLine) style.textIndent = px(para.indentFirstLine)
  return style
}

/** cell paragraph box; a tab-wrapped paragraph spans several line boxes, so
 *  first-line-only (indent, space before) and last-line-only (space after)
 *  props land on the matching line */
export function hfCellParaStyle(
  props: HfCellParaProps | undefined,
  line: { first: boolean; last: boolean } = { first: true, last: true },
  runs?: Run[],
): Record<string, string> {
  const style: Record<string, string> = {}
  // runs declaring a face size the line by Word's factor for that face, not
  // by the browser metrics of whatever substitute renders it
  if (runs?.some((r) => r.fontAscii)) {
    style['--doc-line-factor'] = runsLineFactor(runs, runs.map((r) => r.text).join(''))
    style.lineHeight = 'calc(var(--doc-line-factor, 1.2) * 1)'
  }
  if (!props) return style
  if (props.align) {
    style.textAlign =
      props.align === 'left' || props.align === 'center' || props.align === 'right'
        ? props.align
        : 'justify'
  }
  if (props.indentLeft) style.paddingLeft = px(props.indentLeft)
  if (line.first && props.indentFirstLine) style.textIndent = px(props.indentFirstLine)
  if (line.first && props.spaceBefore) style.marginTop = px(props.spaceBefore)
  if (line.last && props.spaceAfter) style.marginBottom = px(props.spaceAfter)
  const lh = hfParaLineHeightCss(props)
  if (lh) style.lineHeight = lh
  return style
}

/** Object.assign for style records that may carry custom properties */
export function assignStyle(el: HTMLElement, style: Record<string, string>): void {
  for (const [k, v] of Object.entries(style)) {
    if (k.startsWith('--')) el.style.setProperty(k, v)
    else el.style[k as 'lineHeight'] = v
  }
}

export function applyRunStyle(span: HTMLElement, run: Run): void {
  if (run.bold) span.style.fontWeight = '600'
  else if (run.bold === false) span.style.fontWeight = 'normal'
  if (run.italic) span.style.fontStyle = 'italic'
  else if (run.italic === false) span.style.fontStyle = 'normal'
  const deco = [run.underline && 'underline', run.strike && 'line-through'].filter(Boolean)
  if (deco.length > 0) span.style.textDecoration = deco.join(' ')
  if (run.color) {
    span.style.color = `#${run.color}`
    setDkColor(span, run.color) // dark-page twin; the authored color stays the declaration
  }
  if (run.sizeHalfPoints) span.style.fontSize = `${run.sizeHalfPoints / 2}pt`
  const letterSpacing = runLetterSpacingCss(run)
  if (letterSpacing) span.style.letterSpacing = letterSpacing
  if (run.font || run.fontAscii) span.style.fontFamily = cssRunFontFamily(run.fontAscii, run.font)
  if (run.caps === 'all') span.style.textTransform = 'uppercase'
  else if (run.caps === 'small') span.style.fontVariantCaps = 'small-caps'
  else if (run.caps === 'none') {
    span.style.textTransform = 'none'
    span.style.fontVariantCaps = 'normal'
  }
}
