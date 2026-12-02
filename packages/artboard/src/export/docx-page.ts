// SPDX-License-Identifier: Apache-2.0
/**
 * The pure half of the Word export (docs/spec/design-docx-export.md): page px → PDF
 * points, document elements → pdf2docx's raw paths, measured graphemes → its characters.
 * `docx.ts` measures the rendered page and calls these.
 */
import type { PdfChar, RawPath, Rect } from '@gladoffice/pdf2docx/convert-pages'
import { scriptOf } from '@gladoffice/pdf2docx/script'
import type { LineElement, ShapeElement, TextElement } from '../types'
import { isGradient } from '../utils/fills'
import { parseColor } from '../utils/color'

/** PDF points per page px: the page is CSS px at 96 dpi (Letter = 816 × 1056 px). */
export const PX_TO_PT = 0.75

/** A box in page px from the page's top left (a client rect minus the page's origin). */
export interface PxBox {
  left: number
  top: number
  right: number
  bottom: number
}

/** Page px (y down) → PDF points (y up, origin bottom left). */
export function boxToPt(b: PxBox, pageHeightPx: number): Rect {
  return {
    x0: b.left * PX_TO_PT,
    x1: b.right * PX_TO_PT,
    y0: (pageHeightPx - b.bottom) * PX_TO_PT,
    y1: (pageHeightPx - b.top) * PX_TO_PT,
  }
}

const hex2 = (v: number) =>
  Math.round(Math.max(0, Math.min(255, v)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()

/**
 * A CSS colour as pdf2docx's RRGGBB, drawn at `opacity` over `under` (an opaque colour):
 * Word has no translucent paint for runs, borders or shading. Null for a colour that does
 * not parse or does not show.
 */
export function flatHex(color: string, opacity = 1, under = '#ffffff'): string | null {
  const c = parseColor(color)
  if (!c) return null
  const a = c.a * opacity
  if (a <= 0) return null
  const u = parseColor(under) ?? { r: 255, g: 255, b: 255, a: 1 }
  return (
    hex2(c.r * a + u.r * (1 - a)) + hex2(c.g * a + u.g * (1 - a)) + hex2(c.b * a + u.b * (1 - a))
  )
}

/** The first family of a CSS `font-family` list, unquoted: the design's own family. */
export function firstFamily(fontFamily: string): string {
  const first = fontFamily.split(',')[0] ?? ''
  return first.trim().replace(/^(['"])(.*)\1$/, '$2')
}

/** A filled and/or stroked axis-aligned rectangle (PDF points). */
export function rectPath(
  box: Rect,
  paint: { fill?: string; stroke?: string; strokeWidthPt?: number; z: number },
): RawPath {
  return {
    subpaths: [
      {
        points: [
          { x: box.x0, y: box.y0 },
          { x: box.x1, y: box.y0 },
          { x: box.x1, y: box.y1 },
          { x: box.x0, y: box.y1 },
        ],
        closed: true,
        hasCurves: false,
        lineTo: [false, true, true, true],
      },
    ],
    filled: paint.fill !== undefined,
    stroked: paint.stroke !== undefined && (paint.strokeWidthPt ?? 0) > 0,
    fillColor: paint.fill ?? '000000',
    strokeColor: paint.stroke ?? '000000',
    strokeWidth: paint.stroke ? (paint.strokeWidthPt ?? 0) : 0,
    z: paint.z,
  }
}

/** A stroked straight segment (PDF points). */
export function segmentPath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  stroke: string,
  widthPt: number,
  z: number,
): RawPath {
  return {
    subpaths: [{ points: [from, to], closed: false, hasCurves: false, lineTo: [false, true] }],
    filled: false,
    stroked: true,
    fillColor: '000000',
    strokeColor: stroke,
    strokeWidth: widthPt,
    z,
  }
}

const NO_FILL = /^(transparent|none)$/i

/**
 * A shape Word can draw as a plain rectangle (shading, a panel, a card): the rect preset
 * with a solid fill (and an even outline or none), upright, without effects. Anything
 * else is captured as a picture, outline-only frames and check boxes too: pdf2docx keeps
 * only a frame's horizontal edges, as paragraph rules away from where they were.
 */
export function isPlainRect(el: ShapeElement): boolean {
  return (
    el.shapeId === 'rect' &&
    !el.path &&
    !el.adjust &&
    !isGradient(el.fill) &&
    !el.fillImage &&
    !el.fillPattern &&
    !el.fillSketch &&
    !el.bevel &&
    !el.shadow &&
    !el.glow &&
    !el.softEdge &&
    !el.reflection &&
    !el.strokeGradient &&
    !el.strokeCompound &&
    !(el.strokeKind && el.strokeWidth > 0) &&
    (el.strokeWidth <= 0 || !el.strokeStyle || el.strokeStyle === 'solid') &&
    el.rotation % 180 === 0 &&
    solidFill(el) !== null
  )
}

/** A shape fill that paints: a solid colour (gradients never reach here). */
export function solidFill(el: ShapeElement): string | null {
  return typeof el.fill === 'string' && !NO_FILL.test(el.fill) ? el.fill : null
}

/**
 * The direction of a line Word can draw as a rule: straight, solid, without arrowheads,
 * horizontal or vertical. Null: capture it as a picture.
 */
export function plainLineAxis(el: LineElement): 'h' | 'v' | null {
  if (el.connector || el.strokeStyle !== 'solid' || el.strokeKind || el.strokeCompound) return null
  if (el.startCap !== 'none' || el.endCap !== 'none') return null
  const turn = ((el.rotation % 180) + 180) % 180
  return turn === 0 ? 'h' : turn === 90 ? 'v' : null
}

/** a box this thin (page px) across is a rule, filled bar or line alike */
const RULE_MAX_PX = 4
/** a horizontal rule this close (page px) above or below text belongs to it */
const RULE_TEXT_GAP_PX = 32
/** …when that text spans at least this share of the rule */
const RULE_TEXT_SPAN = 0.5
/** a vertical rule with text this close (page px) on both sides separates columns */
const RULE_COLUMN_GAP_PX = 32

export function isRuleBox(b: PxBox): boolean {
  return Math.min(b.right - b.left, b.bottom - b.top) <= RULE_MAX_PX
}

const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  Math.max(0, Math.min(a1, b1) - Math.max(a0, b0))

/**
 * Whether a rule goes to pdf2docx as a path: a horizontal rule right above or below
 * text it spans (a paragraph or table border that travels with the text), or a vertical
 * rule between two columns of text. Rules away from text (page frames, writing lines,
 * spines) are pictures pinned where the design put them: pdf2docx would hang them on
 * the nearest paragraph, or drop them.
 */
export function ruleKeepsWithText(rule: PxBox, texts: readonly PxBox[]): boolean {
  const horizontal = rule.right - rule.left >= rule.bottom - rule.top
  if (horizontal) {
    const length = rule.right - rule.left
    const spanned = (side: 'above' | 'below') => {
      const near = texts.filter((t) => {
        const gap = side === 'above' ? rule.top - t.bottom : t.top - rule.bottom
        return gap >= -RULE_MAX_PX && gap <= RULE_TEXT_GAP_PX
      })
      return covered(rule.left, rule.right, near) >= RULE_TEXT_SPAN * length
    }
    return spanned('above') || spanned('below')
  }
  const beside = (side: 'left' | 'right') =>
    texts.some((t) => {
      if (overlap(rule.top, rule.bottom, t.top, t.bottom) <= 0) return false
      const gap = side === 'left' ? rule.left - t.right : t.left - rule.right
      return gap >= 0 && gap <= RULE_COLUMN_GAP_PX
    })
  return beside('left') && beside('right')
}

/** how much of [from, to] the boxes cover horizontally */
function covered(from: number, to: number, boxes: readonly PxBox[]): number {
  const spans = boxes
    .map((b) => [Math.max(from, b.left), Math.min(to, b.right)] as const)
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0])
  let total = 0
  let end = from
  for (const [a, b] of spans) {
    if (b <= end) continue
    total += b - Math.max(a, end)
    end = b
  }
  return total
}

/** Text Word can carry as upright runs (rotated, vertical and warped text cannot). */
export function isUprightText(el: TextElement): boolean {
  return el.rotation % 360 === 0 && !el.vertical && !el.warp
}

/** The style a run of characters is drawn in, as the page measured it. */
export interface CharStyle {
  family: string
  weight: number
  italic: boolean
  /** font size in page px */
  sizePx: number
  /** RRGGBB */
  color: string
  /** CSS letter spacing in page px (the browser adds it after every grapheme) */
  letterSpacingPx: number
  /** the font's ascent and descent in page px (the text box's split at the baseline) */
  ascent: number
  descent: number
  underline?: boolean
  strike?: boolean
  /** RRGGBB */
  highlight?: string
  href?: string
  /** the element the text belongs to (one draw) */
  objectId?: number
}

/** A grapheme as laid out: its text box in page px, and its ink relative to the baseline. */
export interface MeasuredGrapheme extends PxBox {
  text: string
  /** ink extent from the pen position (canvas measureText actualBoundingBox*), px */
  ink?: { ascent: number; descent: number; left: number; right: number }
}

const WHITESPACE = /^\s+$/u

/**
 * pdf2docx's character for one laid-out grapheme. The text box is the font's ascent plus
 * descent (the loose box); the baseline divides it at ascent / (ascent + descent). The
 * loose box leaves out the letter spacing, which pdf2docx then reads back as spacing.
 */
export function buildChar(
  g: MeasuredGrapheme,
  s: CharStyle,
  pageHeightPx: number,
  /** the design paragraph the grapheme belongs to (pdf2docx never joins two) */
  sourceParagraph?: number,
): PdfChar {
  const height = g.bottom - g.top
  const split = s.ascent + s.descent > 0 ? s.ascent / (s.ascent + s.descent) : 0.8
  const baseline = g.top + height * split
  const looseRight = Math.max(g.left, g.right - Math.max(0, s.letterSpacingPx))
  const loose = boxToPt(
    { left: g.left, right: looseRight, top: g.top, bottom: g.bottom },
    pageHeightPx,
  )
  const ink = g.ink
  const inked = ink && ink.left + ink.right > 0 && ink.ascent + ink.descent > 0
  const box =
    inked && !WHITESPACE.test(g.text)
      ? boxToPt(
          {
            left: g.left - ink.left,
            right: g.left + ink.right,
            top: baseline - ink.ascent,
            bottom: baseline + ink.descent,
          },
          pageHeightPx,
        )
      : WHITESPACE.test(g.text)
        ? { x0: loose.x0, x1: loose.x1, y0: loose.y0, y1: loose.y0 }
        : loose
  const code = g.text.codePointAt(0) ?? 0
  const char: PdfChar = {
    code,
    text: g.text,
    box,
    looseBox: loose,
    originX: loose.x0,
    originY: (pageHeightPx - baseline) * PX_TO_PT,
    angle: 0,
    fontSize: s.sizePx * PX_TO_PT,
    fontWeight: s.weight,
    fontFamily: s.family,
    italic: s.italic,
    color: s.color,
    isGenerated: false,
    isHyphen: false,
    script: scriptOf(code),
  }
  if (s.underline) char.underline = true
  if (s.strike) char.strike = true
  if (s.highlight) char.highlight = s.highlight
  if (s.href) char.href = s.href
  if (s.objectId !== undefined) char.textObjId = s.objectId
  if (sourceParagraph !== undefined) char.sourceParagraph = sourceParagraph
  return char
}

/** An explicit line break after `prev`: a real newline glyph at the end of its line. */
export function newlineChar(prev: PdfChar): PdfChar {
  const x = prev.looseBox.x1
  const at = { x0: x, x1: x, y0: prev.looseBox.y0, y1: prev.looseBox.y1 }
  const char: PdfChar = {
    code: 0x0a,
    text: '\n',
    box: at,
    looseBox: at,
    originX: x,
    originY: prev.originY,
    angle: 0,
    fontSize: prev.fontSize,
    fontWeight: prev.fontWeight,
    fontFamily: prev.fontFamily,
    italic: prev.italic,
    color: prev.color,
    isGenerated: false,
    isHyphen: false,
    script: 'common',
  }
  if (prev.textObjId !== undefined) char.textObjId = prev.textObjId
  if (prev.sourceParagraph !== undefined) char.sourceParagraph = prev.sourceParagraph
  return char
}
