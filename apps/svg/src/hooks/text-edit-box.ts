// SPDX-License-Identifier: Apache-2.0
// The text editing box (docs/spec/svg-editor.md, Text: the editing box draws the text where
// the drawing shows it): an HTML box laid out as CSS lays out one line, placed and turned so
// that its letters fall on the drawn text's letters at any zoom. The drawn text is measured
// when the edit starts (its font as the canvas resolved it, its line's top and height and any
// offset from its anchor); the box's place follows the view live.
import { baselineInLine, fontExtents } from '@gladoffice/ui/css-baseline'
import type { Matrix } from '../model/geometry'
import type { TextNode } from '../model/types'

/** The drawn text's font properties the box copies (CSS names), size and spacing aside. */
const FONT_PROPERTIES = [
  'font-family',
  'font-weight',
  'font-style',
  'font-stretch',
  'font-variant',
  'font-kerning',
  'font-feature-settings',
  'font-variation-settings',
] as const

/** The line height of a box measured from no drawn text (a new text), in em. */
const LINE = 1.25

export interface TextEditBox {
  /** The text's own space onto the artboard: its baseline's anchor point at the origin. */
  matrix: Matrix
  anchor: TextNode['textAnchor']
  /** The text's size, letter and word spacing, in its own units. */
  fontSize: number
  letterSpacing: number
  wordSpacing: number
  /** The drawn text's other font properties (CSS names and values). */
  font: Record<string, string>
  /** The top of the line box above the baseline (≤ 0) and its height, in its own units. */
  lineTop: number
  lineHeight: number
  /** How far the drawn text starts after where its anchor puts it (`dx`), in its own units. */
  shiftX: number
}

/** What the view shows: the zoom, the pan and the artboard's size (artboard units). */
export interface TextEditView {
  zoom: number
  panX: number
  panY: number
  width: number
  height: number
}

/** The box's CSS: `left`/`top` are offsets from the canvas's centre, in CSS px. */
export interface TextEditStyle {
  left: number
  top: number
  transform: string
  fontSize: number
  lineHeight: number
  letterSpacing: number
  wordSpacing: number
}

/** The space after the text kept for the caret, in CSS px (outside the anchor's measure). */
export const CARET_ROOM = 2

const ANCHOR_SHARE = { start: 0, middle: 0.5, end: 1 } as const

const round = (value: number): number => Math.round(value * 1e4) / 1e4

/**
 * The box's place, turn and type size on the screen. The text is set at its size on the
 * screen (its size times the view's scale) and the turn and any skew are a CSS transform,
 * as the canvas draws text; the box's own width (the text and the caret's room) is shifted
 * by the anchor's share, so a centred or end-anchored text grows about its anchor.
 */
export function textEditStyle(box: TextEditBox, view: TextEditView): TextEditStyle {
  const m = box.matrix
  const zoom = view.zoom > 0 ? view.zoom : 1
  const [a, b, c, d] = [m.a * zoom, m.b * zoom, m.c * zoom, m.d * zoom]
  const scale = Math.sqrt(Math.abs(a * d - b * c)) || 1
  const share = ANCHOR_SHARE[box.anchor]
  const shiftX = round(box.shiftX * scale + share * CARET_ROOM)
  const along = share ? `calc(${round(-share * 100)}% + ${shiftX}px)` : `${shiftX}px`
  return {
    left: round(view.panX + (m.e - view.width / 2) * zoom),
    top: round(view.panY + (m.f - view.height / 2) * zoom),
    transform:
      `matrix(${[a, b, c, d].map((v) => round(v / scale)).join(', ')}, 0, 0) ` +
      `translate(${along}, ${round(box.lineTop * scale)}px)`,
    fontSize: round(box.fontSize * scale),
    lineHeight: round(box.lineHeight * scale),
    letterSpacing: round(box.letterSpacing * scale),
    wordSpacing: round(box.wordSpacing * scale),
  }
}

const px = (value: string | undefined): number => {
  const number = parseFloat(value ?? '')
  return Number.isFinite(number) ? number : 0
}

let measureCanvas: CanvasRenderingContext2D | null | undefined

/**
 * A box for a text not drawn yet (or a drawn text the browser cannot measure): its line is
 * the box's own, 1.25 em, its baseline where CSS puts it in that line (half the leading plus
 * the font's ascent, as the canvas measures the font).
 */
export function textEditBoxFor(
  node: Pick<TextNode, 'fontFamily' | 'fontSize' | 'fontWeight' | 'textAnchor'>,
  matrix: Matrix,
): TextEditBox {
  const size = node.fontSize
  const font = { 'font-family': node.fontFamily, 'font-weight': String(node.fontWeight) }
  if (measureCanvas === undefined) {
    try {
      measureCanvas = document.createElement('canvas').getContext('2d')
    } catch {
      measureCanvas = null
    }
  }
  if (measureCanvas) measureCanvas.font = `${node.fontWeight} ${size}px ${node.fontFamily}`
  const extents = measureCanvas
    ? fontExtents(measureCanvas, size)
    : { ascent: size * 0.8, descent: size * 0.2 }
  const lineHeight = size * LINE
  return {
    matrix,
    anchor: node.textAnchor,
    fontSize: size,
    letterSpacing: 0,
    wordSpacing: 0,
    font,
    lineTop: -baselineInLine(lineHeight, extents),
    lineHeight,
    shiftX: 0,
  }
}

/**
 * The box for a drawn text, measured from the canvas's `<text>`: its resolved font and
 * spacing, and its first letter's cell (the font's ascent and descent around the baseline as
 * the text sets it, a `dominant-baseline` or `baseline-shift` included). The box's line is
 * that cell, so CSS puts the baseline where the drawing has it.
 */
export function measureTextEditBox(
  element: SVGTextElement,
  node: Pick<TextNode, 'fontFamily' | 'fontSize' | 'fontWeight' | 'textAnchor'>,
  matrix: Matrix,
): TextEditBox {
  const box = textEditBoxFor(node, matrix)
  const view = element.ownerDocument.defaultView
  if (!view || typeof element.getExtentOfChar !== 'function') return box
  try {
    if (element.getNumberOfChars() < 1) return box
    const style = view.getComputedStyle(element)
    const cell = element.getExtentOfChar(0)
    const length = element.getComputedTextLength()
    const drawn = style.getPropertyValue('text-anchor')
    const anchor = drawn in ANCHOR_SHARE ? (drawn as TextEditBox['anchor']) : node.textAnchor
    const font: Record<string, string> = {}
    for (const name of FONT_PROPERTIES) font[name] = style.getPropertyValue(name)
    if (!(cell.height > 0)) return box
    return {
      ...box,
      anchor,
      fontSize: px(style.fontSize) || node.fontSize,
      letterSpacing: px(style.letterSpacing),
      wordSpacing: px(style.wordSpacing),
      font,
      lineTop: cell.y,
      lineHeight: cell.height,
      shiftX: cell.x + ANCHOR_SHARE[anchor] * length,
    }
  } catch {
    return box
  }
}
