// SPDX-License-Identifier: Apache-2.0
// The text editing box (docs/spec/svg-editor.md, Text: the editing box draws the text where
// the drawing shows it): an HTML box laid out as CSS lays out one line, placed and turned so
// that its letters fall on the drawn text's letters at any zoom. Over a drawn text the box is
// measured from the drawing (its font as the canvas resolved it, its direction, and the run's
// drawn extent: its line's top and height, its left edge and width), again whenever the
// drawing changes; its place follows the layer's matrix and the view live. Its caret goes where
// the drawing has the letters.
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
  direction: 'ltr' | 'rtl'
  /** Whether the drawn text keeps its spaces (`xml:space="preserve"`, `white-space: pre`). */
  keepsSpaces: boolean
  /** The text's size, letter and word spacing, in its own units. */
  fontSize: number
  letterSpacing: number
  wordSpacing: number
  /** The drawn text's other font properties (CSS names and values). */
  font: Record<string, string>
  /** The top of the line box above the baseline (≤ 0) and its height, in its own units. */
  lineTop: number
  lineHeight: number
  /**
   * The drawn run's left edge and width in its own units (its anchor, direction, `dx` and
   * `textLength` included); absent for a text not drawn yet, whose box takes its own width
   * and is shifted by its anchor's share of it.
   */
  drawn?: {
    left: number
    width: number
    /** Its length is set (`textLength`): the box's letters are fitted to the run. */
    setLength: boolean
    /** Where the caret goes before each character and after the last, from the left edge. */
    stops?: number[]
  }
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
  /** The box's width, in CSS px, when it is the drawn run's; else the box sizes to its text. */
  width?: number
  /** The drawn run's caret places, in CSS px; absent, the input shows its own caret. */
  stops?: number[]
}

/** The space after the text kept for the caret, in CSS px (outside the anchor's measure). */
export const CARET_ROOM = 2

const ANCHOR_SHARE = { start: 0, middle: 0.5, end: 1 } as const

const round = (value: number): number => Math.round(value * 1e4) / 1e4

/**
 * The box's place, turn and type size on the screen. The text is set at its size on the
 * screen (its size times the view's scale) and the turn and any skew are a CSS transform,
 * as the canvas draws text. Over a drawn text the box spans the drawn run; a new text's box
 * takes its own width (the text and the caret's room), shifted by the anchor's share, so a
 * centred or end-anchored text grows about its anchor.
 */
export function textEditStyle(box: TextEditBox, view: TextEditView): TextEditStyle {
  const m = box.matrix
  const zoom = view.zoom > 0 ? view.zoom : 1
  const [a, b, c, d] = [m.a * zoom, m.b * zoom, m.c * zoom, m.d * zoom]
  const scale = Math.sqrt(Math.abs(a * d - b * c)) || 1
  let along: string
  if (box.drawn) along = `${round(box.drawn.left * scale)}px`
  else {
    const share = ANCHOR_SHARE[box.anchor]
    const shift = round(share * CARET_ROOM)
    along = share ? `calc(${round(-share * 100)}% + ${shift}px)` : '0px'
  }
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
    ...(box.drawn ? { width: round(box.drawn.width * scale) } : {}),
    ...(box.drawn?.stops ? { stops: box.drawn.stops.map((stop) => round(stop * scale)) } : {}),
  }
}

const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/

/**
 * Where the drawing has each letter of `value`: the input lays its text out by itself, so it
 * keeps spaces the drawing makes one, and spaces no letters out to a `textLength`. Absent for
 * right-to-left letters, whose places WebKit gives mirrored: the input's caret stays there.
 */
export function caretStops(
  element: SVGTextElement,
  value: string,
  run: { x: number; width: number },
): number[] | undefined {
  if (typeof element.getNumberOfChars !== 'function' || RIGHT_TO_LEFT.test(value)) return
  const count = element.getNumberOfChars()
  if (count === 0) return
  const places = Array.from({ length: count }, (_, i) => element.getStartPositionOfChar(i).x)
  places.push(element.getEndPositionOfChar(count - 1).x)
  // WebKit gives the places of squeezed or stretched glyphs as if they were not
  const length = places[count]! - run.x
  const fit = element.getAttribute('textLength') !== null && length > 0 ? run.width / length : 1
  // spaces the drawing leaves out have no place of their own
  const kept = count === value.length
  const stops: number[] = []
  let drawn = 0
  let afterSpace = true
  for (let index = 0; index <= value.length; index++) {
    const letter = value[index] ?? ''
    // the input leaves line breaks out of its value
    if (!/[\r\n]/.test(letter)) stops.push((places[Math.min(drawn, count)]! - run.x) * fit)
    // XML's own white space: a no-break space is a letter
    const space = /[ \t\r\n]/.test(letter)
    if (kept || !space || !afterSpace) drawn++
    afterSpace = space
  }
  return stops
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
    direction: 'ltr',
    keepsSpaces: false,
    fontSize: size,
    letterSpacing: 0,
    wordSpacing: 0,
    font,
    lineTop: -baselineInLine(lineHeight, extents),
    lineHeight,
  }
}

/**
 * The drawn run's box from its first letter to its last. Firefox on a Mac gives a text's
 * `getBBox` 2 px more before the first letter and after the last (stretched with a set length),
 * and Chromium gives a short stretched text too wide at a small zoom: its letters then span the
 * set length. No other difference of the two is taken away, as WebKit's places of squeezed
 * letters are wrong.
 */
function runBox(element: SVGTextElement): Pick<DOMRect, 'x' | 'y' | 'width' | 'height'> {
  const { x, y, width, height } = element.getBBox()
  const count = element.getNumberOfChars?.() ?? 0
  if (count === 0) return { x, y, width, height }
  const start = element.getStartPositionOfChar(0).x
  const end = element.getEndPositionOfChar(count - 1).x
  const length = Math.abs(end - start)
  if (
    element.getAttribute('textLength') !== null &&
    Math.abs(length - element.textLength.baseVal.value) < 0.01
  )
    return { x: Math.min(start, end), y, width: length, height }
  const room = Math.min(start, end) - x
  const after = x + width - Math.max(start, end)
  if (room <= 0 || Math.abs(room - after) > 0.01) return { x, y, width, height }
  return { x: x + room, y, width: width - room - after, height }
}

/**
 * The box for a drawn text, measured from the canvas's `<text>`: its resolved font, spacing,
 * direction and white space, and the drawn run's box (its line: the font's ascent and
 * descent around the baseline as the text sets it, a `dominant-baseline` or `baseline-shift`
 * included; its left edge and width, as drawn). The box's line is that line, so CSS puts the
 * baseline where the drawing has it. An empty run keeps `previous`'s line.
 */
export function measureTextEditBox(
  element: SVGTextElement,
  node: Pick<TextNode, 'fontFamily' | 'fontSize' | 'fontWeight' | 'textAnchor' | 'origin'>,
  matrix: Matrix,
  previous?: TextEditBox,
): TextEditBox {
  const box = previous ? { ...previous, matrix } : textEditBoxFor(node, matrix)
  const view = element.ownerDocument.defaultView
  if (!view || typeof element.getBBox !== 'function') return box
  try {
    const style = view.getComputedStyle(element)
    const drawn = style.getPropertyValue('text-anchor')
    const anchor = drawn in ANCHOR_SHARE ? (drawn as TextEditBox['anchor']) : node.textAnchor
    const font: Record<string, string> = {}
    for (const name of FONT_PROPERTIES) font[name] = style.getPropertyValue(name)
    const spaces = style.getPropertyValue('white-space')
    const measured: TextEditBox = {
      ...box,
      anchor,
      direction: style.getPropertyValue('direction') === 'rtl' ? 'rtl' : 'ltr',
      keepsSpaces:
        element.getAttribute('xml:space') === 'preserve' ||
        spaces.startsWith('pre') ||
        spaces === 'break-spaces',
      fontSize: px(style.fontSize) || node.fontSize,
      letterSpacing: px(style.letterSpacing),
      wordSpacing: px(style.wordSpacing),
      font,
    }
    const run = runBox(element)
    if (!(run.height > 0)) return { ...measured, drawn: undefined }
    return {
      ...measured,
      lineTop: run.y - (node.origin?.y ?? 0),
      lineHeight: run.height,
      drawn: {
        left: run.x - (node.origin?.x ?? 0),
        width: run.width,
        setLength: element.getAttribute('textLength') !== null,
        stops:
          measured.direction === 'ltr' ? caretStops(element, element.textContent, run) : undefined,
      },
    }
  } catch {
    return box
  }
}
