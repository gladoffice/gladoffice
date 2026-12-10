// SPDX-License-Identifier: Apache-2.0
// A text's lines laid out as CSS lays out the text box (docs/spec/image-editor.md, Tools ›
// Text: the box and the drawn text line up): each run piece's inline box has half its
// leading plus its font's ascent above the baseline and the rest of its 1.25 em below; a
// line's baseline is its top plus the largest "above" of its pieces, the next line starts at
// that baseline plus the largest "below". Loaded with the commit.
import { baselineInLine } from '@gladoffice/ui/css-baseline'
import type { Run, RunStyle } from './runs'

/** the line height of the text box (its spans' CSS `line-height`) */
export const LINE = 1.25

/** a paragraph frame's least size: a character across its lines, a line (or column) deep */
export const frameMin = (size: number, vertical: boolean) =>
  vertical ? { width: size * LINE, height: size } : { width: size, height: size * LINE }

export interface Metrics {
  width: number
  ascent: number
  descent: number
}
/** a piece's width and its font's ascent and descent */
export type Measure = (text: string, style: RunStyle) => Metrics

interface Piece {
  text: string
  style: RunStyle
  /** where it starts and its baseline, in picture pixels */
  x: number
  baseline: number
  width: number
}
interface Line {
  top: number
  baseline: number
  bottom: number
  /** the line's own pieces (none for an empty line) */
  pieces: Piece[]
  /** the style of an empty line (its newline's); the first piece's otherwise */
  style: RunStyle
}

/** how far below its inline box's top CSS sets the baseline: half the leading plus the ascent */
export const aboveBaseline = (size: number, ascent: number, descent: number): number =>
  baselineInLine(size * LINE, { ascent, descent })

/** the CSS font of a run's style */
export const cssFont = (
  s: Pick<RunStyle, 'font' | 'size' | 'bold'> & { italic?: boolean },
): string => `${s.italic ? 'italic ' : ''}${s.bold ? 'bold ' : ''}${s.size}px "${s.font}"`

/** a canvas's measure: the style's font set, then measured (a missing font metric: 0.8 and 0.2 em) */
export const canvasMeasure =
  (c: CanvasRenderingContext2D): Measure =>
  (text, style) => {
    c.font = cssFont(style)
    const m = (c.measureText(text) ?? {}) as Partial<TextMetrics>
    return {
      width: m.width ?? 0,
      ascent: m.fontBoundingBoxAscent ?? style.size * 0.8,
      descent: m.fontBoundingBoxDescent ?? style.size * 0.2,
    }
  }

/** the runs as lines of pieces; an empty line takes the style of the newline that ends it (or, last, the one before it) */
export function splitLines(
  runs: readonly Run[],
  fallback: RunStyle,
): { pieces: { text: string; style: RunStyle }[]; style: RunStyle }[] {
  const lines: { pieces: { text: string; style: RunStyle }[]; style: RunStyle | null }[] = [
    { pieces: [], style: null },
  ]
  let lastBreak: RunStyle | null = null
  for (const run of runs) {
    run.text.split('\n').forEach((part, i) => {
      if (i > 0) {
        // the newline ends the current line
        const line = lines.at(-1)!
        line.style ??= run.style
        lastBreak = run.style
        lines.push({ pieces: [], style: null })
      }
      if (part) lines.at(-1)!.pieces.push({ text: part, style: run.style })
    })
  }
  return lines.map((l) => ({
    pieces: l.pieces,
    style: l.pieces[0]?.style ?? l.style ?? lastBreak ?? fallback,
  }))
}

type Split = ReturnType<typeof splitLines>[number]

/** where a line may break: after a word and its spaces, around each CJK character */
const CJK =
  '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\u3000-\\u303f\\uff00-\\uffef'
const UNITS = new RegExp(`[${CJK}]\\s*|[^\\s${CJK}]+\\s*|\\s+`, 'gu')

/**
 * a paragraph's line wrapped at `width` as the live box's `overflow-wrap: anywhere` wraps it:
 * greedily at the break points, trailing spaces hanging past the edge, a unit wider than the
 * width broken between characters
 */
function wrap(line: Split, width: number, measure: Measure): Split[] {
  if (!line.pieces.length) return [line]
  const out: Split['pieces'][] = [[]]
  let used = 0
  const put = (text: string, style: RunStyle) => {
    const row = out.at(-1)!
    const last = row.at(-1)
    if (last && last.style === style) last.text += text
    else row.push({ text, style })
  }
  const fits = (text: string, style: RunStyle) =>
    used + measure(text.trimEnd(), style).width <= width
  for (const { text, style } of line.pieces)
    for (const unit of text.match(UNITS) ?? []) {
      if (!fits(unit, style) && used > 0) {
        out.push([])
        used = 0
      }
      if (fits(unit, style)) {
        put(unit, style)
        used += measure(unit, style).width
        continue
      }
      // longer than a whole line: character by character
      for (const ch of unit) {
        if (!fits(ch, style) && used > 0) {
          out.push([])
          used = 0
        }
        put(ch, style)
        used += measure(ch, style).width
      }
    }
  return out.map((pieces) => ({ pieces, style: pieces[0]?.style ?? line.style }))
}

/** the lines laid out from the box's top-left corner (x, y) */
export function layoutLines(
  runs: readonly Run[],
  x: number,
  y: number,
  measure: Measure,
  fallback: RunStyle,
  /** a paragraph text's frame width: lines wrap at it */
  width?: number,
): Line[] {
  let top = y
  const split = splitLines(runs, fallback)
  const lines = width === undefined ? split : split.flatMap((l) => wrap(l, width, measure))
  return lines.map(({ pieces, style }) => {
    const measured = (pieces.length ? pieces : [{ text: '', style }]).map((p) => ({
      ...p,
      m: measure(p.text, p.style),
    }))
    let above = 0
    let below = 0
    for (const { style: s, m } of measured) {
      const a = aboveBaseline(s.size, m.ascent, m.descent)
      above = Math.max(above, a)
      below = Math.max(below, s.size * LINE - a)
    }
    const baseline = top + above
    let left = x
    const placed = pieces.length
      ? measured.map(({ text, style: s, m }) => {
          const piece = { text, style: s, x: left, baseline, width: m.width }
          left += m.width
          return piece
        })
      : []
    const line: Line = { top, baseline, bottom: baseline + below, pieces: placed, style }
    top = line.bottom
    return line
  })
}

/** the lines a text draws: wrapped at its paragraph frame's width, none whose bottom falls below the frame (as Photoshop) */
export function drawnLines(
  runs: readonly Run[],
  x: number,
  y: number,
  measure: Measure,
  fallback: RunStyle,
  frame?: { width: number; height: number },
): Line[] {
  const lines = layoutLines(runs, x, y, measure, fallback, frame?.width)
  return frame ? lines.filter((l) => l.bottom <= y + frame.height + 0.5) : lines
}

/** an underline's thickness and its top below the baseline, as Chromium draws the box's (measured: a tenth of the size thick, its top a twentieth of the size under the baseline) */
export const underline = (size: number): { offset: number; thickness: number } => ({
  offset: size * 0.05,
  thickness: Math.max(1, size / 10),
})
