// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { HT_DISTRIBUTED_LAST, VT_DISTRIBUTED } from '../distributed-align'
import {
  type IStyleData,
  BooleanNumber,
  WrapStrategy,
  BorderStyleTypes,
  HorizontalAlign,
  VerticalAlign,
} from '@univerjs/core'
import type { WorkbookCellStyle } from '../../shared/desktop-api'
import { gradientBackground } from '../cell-gradient'
import { escapeCssLeadingDigit, NO_FILL_STYLE, ooxmlTextRotationToUniver } from '../edit-journal'
import { INDENT_STEP_PX } from '../selection-format'
import { cellFontTextStyle } from './cell-text'

export function toUniverStyle(style: WorkbookCellStyle): IStyleData {
  const diagonal = style.borderDiagonal ? toUniverBorder(style.borderDiagonal) : undefined
  const borders = {
    ...(style.borderTop ? { t: toUniverBorder(style.borderTop) } : {}),
    ...(style.borderBottom ? { b: toUniverBorder(style.borderBottom) } : {}),
    ...(style.borderLeft ? { l: toUniverBorder(style.borderLeft) } : {}),
    ...(style.borderRight ? { r: toUniverBorder(style.borderRight) } : {}),
    ...(diagonal && style.diagonalDown ? { tl_br: diagonal } : {}),
    ...(diagonal && style.diagonalUp ? { bl_tr: diagonal } : {}),
  }
  return {
    ...(style.fontFamily ? { ff: escapeCssLeadingDigit(style.fontFamily) } : {}),
    ...(style.fontSize ? { fs: style.fontSize } : {}),
    bl: style.bold ? BooleanNumber.TRUE : BooleanNumber.FALSE,
    it: style.italic ? BooleanNumber.TRUE : BooleanNumber.FALSE,
    ...(style.underline ? { ul: cellFontTextStyle(style).ul! } : {}),
    ...(style.strikethrough ? { st: { s: BooleanNumber.TRUE } } : {}),
    // xf alignment is fully resolved in the file: an explicit non-wrap cell
    // must override a WRAP column/row style at compose time.
    // centerContinuous rides on the overflow machinery (center-continuous.ts),
    // so it must not wrap: Excel renders a wrapText+centerContinuous title on
    // one line across the run, not folded inside the anchor cell (prod ref).
    tb:
      style.horizontalAlignment === 'fill'
        ? WrapStrategy.CLIP
        : (style.wrapText ||
              style.horizontalAlignment === 'justify' ||
              // distributed text wraps like justify, without wrapText
              style.horizontalAlignment === 'distributed' ||
              style.verticalAlignment === 'distributed') &&
            style.horizontalAlignment !== 'centerContinuous'
          ? WrapStrategy.WRAP
          : WrapStrategy.OVERFLOW,
    ...(style.fontColor ? { cl: { rgb: style.fontColor } } : {}),
    // Like tb above: an explicit xf without a fill must BLOCK a filled
    // column/row style at compose time — Univer merges styles by key, so a
    // missing bg lets a <col style=> fill bleed through explicitly-styled
    // cells (Excel treats each xf as complete, never a merge). See
    // NO_FILL_STYLE for why the sentinel rather than bg: null.
    bg: style.fillGradient
      ? gradientBackground(style.fillGradient, style.fillColor)
      : style.fillColor
        ? { rgb: style.fillColor }
        : { ...NO_FILL_STYLE },
    ...(style.numberFormat ? { n: { pattern: style.numberFormat } } : {}),
    ...(Object.keys(borders).length > 0 ? { bd: borders } : {}),
    ...(mapHorizontalAlignment(style.horizontalAlignment) === undefined
      ? {}
      : {
          ht:
            style.horizontalAlignment === 'distributed' && style.justifyLastLine
              ? HT_DISTRIBUTED_LAST
              : mapHorizontalAlignment(style.horizontalAlignment),
        }),
    ...(mapVerticalAlignment(style.verticalAlignment) === undefined
      ? {}
      : { vt: mapVerticalAlignment(style.verticalAlignment) }),
    ...(style.indent ? { pd: { l: style.indent * INDENT_STEP_PX } } : {}),
    ...(style.textRotation
      ? { tr: ooxmlTextRotationToUniver(style.textRotation) ?? undefined }
      : {}),
  }
}

export function toUniverBorder(edge: NonNullable<WorkbookCellStyle['borderTop']>): {
  s: BorderStyleTypes
  cl: { rgb: string }
} {
  return {
    s: mapBorderStyle(edge.style),
    cl: { rgb: edge.color ?? '#000000' },
  }
}

export function mapBorderStyle(style: string): BorderStyleTypes {
  switch (style) {
    case 'hair':
      return BorderStyleTypes.HAIR
    case 'dotted':
      return BorderStyleTypes.DOTTED
    case 'dashed':
      return BorderStyleTypes.DASHED
    case 'dashDot':
      return BorderStyleTypes.DASH_DOT
    case 'dashDotDot':
      return BorderStyleTypes.DASH_DOT_DOT
    case 'double':
      return BorderStyleTypes.DOUBLE
    case 'medium':
      return BorderStyleTypes.MEDIUM
    case 'mediumDashed':
      return BorderStyleTypes.MEDIUM_DASHED
    case 'mediumDashDot':
      return BorderStyleTypes.MEDIUM_DASH_DOT
    case 'mediumDashDotDot':
      return BorderStyleTypes.MEDIUM_DASH_DOT_DOT
    case 'slantDashDot':
      return BorderStyleTypes.SLANT_DASH_DOT
    case 'thick':
      return BorderStyleTypes.THICK
    default:
      return BorderStyleTypes.THIN
  }
}

function mapHorizontalAlignment(value: string | undefined): HorizontalAlign | undefined {
  if (value === 'fill') return HorizontalAlign.LEFT
  if (value === 'left') return HorizontalAlign.LEFT
  if (value === 'center') return HorizontalAlign.CENTER
  // The center-across-selection box is widened by center-continuous.ts.
  if (value === 'centerContinuous') return HorizontalAlign.CENTER
  if (value === 'right') return HorizontalAlign.RIGHT
  if (value === 'justify') return HorizontalAlign.JUSTIFIED
  if (value === 'distributed') return HorizontalAlign.DISTRIBUTED
  return undefined
}

function mapVerticalAlignment(value: string | undefined): VerticalAlign | undefined {
  if (value === 'top') return VerticalAlign.TOP
  if (value === 'center') return VerticalAlign.MIDDLE
  if (value === 'bottom') return VerticalAlign.BOTTOM
  // Distributed lines are spread by distributed-align.ts. Excel centres a
  // justify block; Univer has no equivalent and would otherwise fall through
  // to its bottom default.
  if (value === 'distributed') return VT_DISTRIBUTED
  if (value === 'justify') return VerticalAlign.MIDDLE
  return undefined
}
