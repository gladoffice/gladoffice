// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The edit journal's style bridge: Univer styles to and from neutral cell styles (edit-journal.ts).
import type { WorkbookStyleEdit } from '../shared/desktop-api'
import {
  fillDisplayColor,
  isGradientFill,
  resolveStyleColor,
} from '@gladoffice/xlsx-gateway/domain/style-color'
import { gradientBackground, gradientOf } from './cell-gradient'
import { INDENT_STEP_PX } from './selection-format'
import { ooxmlTextRotationToUniver } from './edit-journal'

/// CSS <family-name>s can't start with a digit unless quoted or escaped, and
/// Univer's font-string builder only quotes names containing spaces — an
/// unescaped "12롯데마트행복Medium" invalidates the whole ctx.font assignment
/// and the text paints at the canvas default (10px serif). The renderer
/// escapes the leading digit before handing a family to Univer; the escape
/// must never leak back into the file model.
export function escapeCssLeadingDigit(family: string): string {
  return /^[0-9]/.test(family) ? `\\3${family[0]} ${family.slice(1)}` : family
}

export function unescapeCssLeadingDigit(family: string): string {
  return family.replace(/^\\3([0-9]) /, '$1')
}

/// Univer BorderStyleTypes numeric values ↔ OOXML border style names.
const UNIVER_BORDER_TO_XLSX: Record<number, string> = {
  1: 'thin',
  2: 'hair',
  3: 'dotted',
  4: 'dashed',
  5: 'dashDot',
  6: 'dashDotDot',
  7: 'double',
  8: 'medium',
  9: 'mediumDashed',
  10: 'mediumDashDot',
  11: 'mediumDashDotDot',
  12: 'slantDashDot',
  13: 'thick',
}
const XLSX_BORDER_TO_UNIVER: Record<string, number> = Object.fromEntries(
  Object.entries(UNIVER_BORDER_TO_XLSX).map(([value, name]) => [name, Number(value)]),
)
const BORDER_EDGE_KEYS: readonly (readonly [
  't' | 'b' | 'l' | 'r',
  'borderTop' | 'borderBottom' | 'borderLeft' | 'borderRight',
])[] = [
  ['t', 'borderTop'],
  ['b', 'borderBottom'],
  ['l', 'borderLeft'],
  ['r', 'borderRight'],
]

type NeutralBorderEdge = NonNullable<WorkbookStyleEdit['borderTop']>

function univerBorderEdgeToNeutral(edge: unknown): NeutralBorderEdge | undefined {
  if (typeof edge !== 'object' || edge === null) return undefined
  const { s, cl } = edge as { s?: unknown; cl?: unknown }
  const style = typeof s === 'number' ? UNIVER_BORDER_TO_XLSX[s] : undefined
  if (style === undefined) return undefined
  const color = extractRgb(cl)
  return {
    style: style as NonNullable<NeutralBorderEdge>['style'],
    ...(color === undefined ? {} : { color }),
  }
}

const UNIVER_HORIZONTAL: Record<number, WorkbookStyleEdit['horizontalAlignment']> = {
  1: 'left',
  2: 'center',
  3: 'right',
  4: 'justify',
  6: 'distributed',
  // GladOffice's ht for distributed with justifyLastLine (distributed-align.ts)
  7: 'distributed',
}
const UNIVER_VERTICAL: Record<number, WorkbookStyleEdit['verticalAlignment']> = {
  1: 'top',
  2: 'center',
  3: 'bottom',
  4: 'distributed',
}

/// "No fill" as a Univer bg value. Univer composes cell/row/column styles by
/// key, so a MISSING bg lets a <col style=> fill bleed through the cell —
/// and set-range-values strips `bg: null` (Tools.removeNull), so null cannot
/// pin it. An empty rgb is defined (blocks the compose fallthrough) yet falsy
/// for every painter that checks bg.rgb. Shared by the file installer, the
/// journal overlay replay, and the ribbon's No Fill.
export const NO_FILL_STYLE: { readonly rgb: '' } = { rgb: '' }

/// What a cell only shows and what is its own beneath: a table's stripes, a pivot's bands and a
/// shrunken text are drawn as the cell's style, which a fill or a paste then carries on. Univer
/// drops the style keys it does not know, so this rides as the colour of a line that is off.
type Paint = Record<string, readonly [shown: unknown, own: unknown]>
const PAINT = 'bbl'

export function painted(shown: object, own: object | null | undefined): object {
  const was = (own ?? {}) as Record<string, unknown>
  const paint = Object.entries(shown).filter(
    ([key, value]) => JSON.stringify(value) !== JSON.stringify(was[key]),
  )
  return paint.length === 0
    ? shown
    : {
        ...shown,
        [PAINT]: {
          s: 0,
          cl: {
            rgb: JSON.stringify({
              ...paintOf(was),
              ...Object.fromEntries(paint.map(([key, now]) => [key, [now, was[key] ?? null]])),
            }),
          },
        },
      }
}

function paintOf(style: Record<string, unknown>): Paint {
  const { cl } = (style[PAINT] ?? {}) as { cl?: { rgb?: string } }
  return cl?.rgb?.startsWith('{') ? (JSON.parse(cl.rgb) as Paint) : {}
}

function unpainted(shown: Record<string, unknown>): Record<string, unknown> {
  const style = { ...shown }
  for (const [key, [drawn, own]] of Object.entries(paintOf(shown)))
    if (JSON.stringify(style[key]) === JSON.stringify(drawn)) style[key] = own
  return style
}

/// The style without what a table draws; a shrunken text stays small.
export function withoutBands(shown: Record<string, unknown>): object {
  const { [PAINT]: _, ...style } = unpainted(shown)
  const own = Object.fromEntries(Object.entries(style).filter(([, value]) => value !== null))
  const others = Object.entries(shown).filter(([key]) => !['bg', 'cl', 'bl', 'bd'].includes(key))
  const { [PAINT]: _paint, ...still } = Object.fromEntries(others)
  return painted({ ...own, ...still }, own)
}

/// Converts a Univer IStyleData delta (from a set-range-values mutation) to
/// the renderer-neutral wire format. Unknown keys are ignored; `null` values
/// mean "remove the attribute" and map to explicit `false`.
export function toNeutralStyle(shown: Record<string, unknown>): WorkbookStyleEdit | undefined {
  const s = unpainted(shown)
  const style: Record<string, unknown> = {}
  if ('bl' in s) style.bold = s.bl === 1
  if ('it' in s) style.italic = s.it === 1
  if ('ul' in s) {
    style.underline = isLineOn(s.ul)
    // Univer TextDecoration.DOUBLE = 10; anything else saves as single.
    if (style.underline) {
      style.underlineStyle = (s.ul as Record<string, unknown>).t === 10 ? 'double' : 'single'
    }
  }
  if ('st' in s) style.strikethrough = isLineOn(s.st)
  if (typeof s.ff === 'string' && s.ff.length > 0) {
    style.fontFamily = unescapeCssLeadingDigit(s.ff)
  }
  if (typeof s.fs === 'number' && Number.isFinite(s.fs) && s.fs > 0) style.fontSize = s.fs
  if ('cl' in s) {
    if (isColorClear(s.cl)) style.fontColor = null
    else {
      const fontColor = extractRgb(s.cl)
      if (fontColor) style.fontColor = fontColor
    }
  }
  if ('bg' in s) {
    const gradient = gradientOf(s.bg)
    // `fill` wins over `fillColor`, so a color after a gradient takes it away
    style.fill = gradient && { gradient }
    if (isColorClear(s.bg)) style.fillColor = null
    else {
      const fillColor = extractRgb(s.bg)
      if (fillColor) style.fillColor = fillColor
    }
  }
  if (typeof s.ht === 'number' && UNIVER_HORIZONTAL[s.ht]) {
    style.horizontalAlignment = UNIVER_HORIZONTAL[s.ht]
    if (style.horizontalAlignment === 'distributed') style.justifyLastLine = s.ht === 7
  } else if (s.ht === null) {
    style.horizontalAlignment = null
    style.justifyLastLine = false
  }
  if (typeof s.vt === 'number' && UNIVER_VERTICAL[s.vt]) {
    style.verticalAlignment = UNIVER_VERTICAL[s.vt]
  } else if (s.vt === null) style.verticalAlignment = null
  if ('tb' in s && typeof s.tb === 'number') style.wrapText = s.tb === 3
  if ('tr' in s) {
    // Univer angles are counterclockwise-positive; OOXML stores 0-90 up,
    // 91-180 down (value-90), 255 stacked.
    const tr = s.tr as { a?: unknown; v?: unknown } | null
    if (tr === null) style.textRotation = 0
    else if (tr.v === 1) style.textRotation = 255
    else if (typeof tr.a === 'number' && Number.isFinite(tr.a)) {
      const angle = Math.max(-90, Math.min(90, Math.round(tr.a)))
      style.textRotation = angle >= 0 ? angle : 90 - angle
    }
  }
  if ('pd' in s) {
    // Indent renders as left padding (INDENT_STEP_PX per step); the journal
    // stores the OOXML step count. pd: null clears the indent.
    if (s.pd === null) style.indent = 0
    else if (typeof s.pd === 'object') {
      const left = (s.pd as Record<string, unknown>).l
      if (typeof left === 'number' && Number.isFinite(left)) {
        style.indent = Math.min(250, Math.max(0, Math.round(left / INDENT_STEP_PX)))
      }
    }
  }
  const pattern =
    typeof s.n === 'object' && s.n !== null ? (s.n as Record<string, unknown>).pattern : undefined
  if (typeof pattern === 'string' && pattern.length > 0 && pattern.length <= 255) {
    style.numberFormat = pattern
  }
  if ('bd' in s && typeof s.bd === 'object' && s.bd !== null) {
    const bd = s.bd as Record<string, unknown>
    for (const [univerKey, neutralKey] of BORDER_EDGE_KEYS) {
      if (!(univerKey in bd)) continue
      if (bd[univerKey] === null) {
        style[neutralKey] = null
        continue
      }
      const edge = univerBorderEdgeToNeutral(bd[univerKey])
      if (edge) style[neutralKey] = edge
    }
  }
  return Object.keys(style).length === 0 ? undefined : (style as WorkbookStyleEdit)
}

function isLineOn(value: unknown): boolean {
  return typeof value === 'object' && value !== null && (value as Record<string, unknown>).s === 1
}

function extractRgb(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const rgb = (value as Record<string, unknown>).rgb
  if (typeof rgb !== 'string') return undefined
  const match = /^#?([0-9a-fA-F]{6})$/.exec(rgb)
  return match?.[1] ? `#${match[1].toUpperCase()}` : undefined
}

/// The three shapes Univer uses for "no color": a bare `null` (Clear
/// Formats / setFontColor(null)), `{ rgb: null }` (the facade's
/// setBackground(null) and the reset-*-color commands — SetStyleCommand
/// always wraps the value in `{ rgb }`), and the empty-rgb sentinel the
/// installer writes for fill-less xfs (see toUniverStyle). Missing any of
/// them left "No Fill" out of the journal: the ribbon showed the fill gone,
/// Save stayed disabled, and the file kept the fill.
function isColorClear(value: unknown): boolean {
  if (value === null) return true
  if (typeof value !== 'object') return false
  const rgb = (value as Record<string, unknown>).rgb
  return rgb === null || rgb === ''
}

const XLSX_HORIZONTAL_TO_UNIVER: Record<string, number> = {
  left: 1,
  center: 2,
  right: 3,
  justify: 4,
  distributed: 6,
}
const XLSX_VERTICAL_TO_UNIVER: Record<string, number> = {
  top: 1,
  center: 2,
  bottom: 3,
  distributed: 4,
}

/// Converts a neutral style delta back to a Univer IStyleData patch, used to
/// re-apply journaled style edits after a streamed viewport re-install.
export function fromNeutralStyle(style: WorkbookStyleEdit): Record<string, unknown> {
  const s: Record<string, unknown> = {}
  if (style.bold !== undefined) s.bl = style.bold ? 1 : null
  if (style.italic !== undefined) s.it = style.italic ? 1 : null
  if (style.underline !== undefined) {
    s.ul = style.underline
      ? { s: 1, ...(style.underlineStyle === 'double' ? { t: 10 } : {}) }
      : null
  }
  if (style.strikethrough !== undefined) s.st = style.strikethrough ? { s: 1 } : null
  if (style.fontFamily !== undefined) s.ff = escapeCssLeadingDigit(style.fontFamily)
  if (style.fontSize !== undefined) s.fs = style.fontSize
  if (style.fontColor !== undefined) {
    s.cl = style.fontColor === null ? null : { rgb: resolveStyleColor(style.fontColor) }
  }
  // Univer paints one rgb per cell: theme slots resolve through the default
  // palette, patterns show their foreground.
  const fill =
    style.fill !== undefined
      ? style.fill === null
        ? null
        : fillDisplayColor(style.fill)
      : style.fillColor
  if (style.fill && isGradientFill(style.fill)) {
    s.bg = gradientBackground(style.fill.gradient, extractRgb({ rgb: style.fillColor }))
  } else if (fill !== undefined) {
    // Same empty-rgb sentinel as toUniverStyle: a bare bg: null is stripped
    // by the mutation's removeNull, after which a <col style=> fill composes
    // straight back through the cell the user just cleared.
    s.bg =
      fill === null || fill === undefined ? { ...NO_FILL_STYLE } : { rgb: resolveStyleColor(fill) }
  }
  if (style.horizontalAlignment !== undefined) {
    s.ht =
      style.horizontalAlignment === 'distributed' && style.justifyLastLine
        ? 7
        : style.horizontalAlignment && XLSX_HORIZONTAL_TO_UNIVER[style.horizontalAlignment]
  }
  if (style.verticalAlignment !== undefined) {
    s.vt = style.verticalAlignment && XLSX_VERTICAL_TO_UNIVER[style.verticalAlignment]
  }
  if (style.wrapText !== undefined) s.tb = style.wrapText ? 3 : null
  if (style.textRotation !== undefined) {
    s.tr = ooxmlTextRotationToUniver(style.textRotation)
  }
  if (style.numberFormat !== undefined) s.n = { pattern: style.numberFormat }
  if (style.indent !== undefined) {
    s.pd = style.indent === 0 ? null : { l: style.indent * INDENT_STEP_PX }
  }
  const bd: Record<string, unknown> = {}
  for (const [univerKey, neutralKey] of BORDER_EDGE_KEYS) {
    const edge = style[neutralKey]
    if (edge === undefined) continue
    bd[univerKey] =
      edge === null
        ? null
        : {
            s: XLSX_BORDER_TO_UNIVER[edge.style] ?? 1,
            cl: { rgb: edge.color ?? '#000000' },
          }
  }
  if (Object.keys(bd).length > 0) s.bd = bd
  return s
}
