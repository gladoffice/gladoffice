// SPDX-License-Identifier: Apache-2.0
// Vertical text, stroke and shadow (docs/spec/image-editor.md, Full image editor → Text),
// drawn when a text with them is committed; loaded by src/text/commit.ts only then.
// Vertical text follows `writing-mode: vertical-rl` with `text-orientation: mixed`: the lines
// are columns from the right, the characters of East Asian scripts stand upright one under
// the other, other runs (Latin letters, digits) lie on their side, turned a quarter clockwise.
import type { TextSpec } from './commit'
import { canvasMeasure, cssFont, drawnLines, LINE, splitLines, underline } from './layout'
import { alongPath } from './on-path'
import { baseStyle, type Run, type RunStyle } from './runs'
import type { TextExtra } from './extra'

/** characters set upright in vertical text (a short form of Unicode's Vertical_Orientation U) */
const UPRIGHT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Extended_Pictographic}\u3000-\u303f\u3200-\u33ff\ufe30-\ufe4f\uff00-\uffef]/u

/** a vertical piece in segments: each upright character alone, the rest in sideways runs */
function segments(text: string): { text: string; upright: boolean }[] {
  const out: { text: string; upright: boolean }[] = []
  for (const ch of text) {
    const upright = UPRIGHT.test(ch)
    const last = out.at(-1)
    if (!upright && last && !last.upright) last.text += ch
    else out.push({ text: ch, upright })
  }
  return out
}

/** `word` whole, or in parts no longer than `most` when it is (the live box's `overflow-wrap: anywhere`) */
function fitting(word: string, most: number, measure: (text: string) => number): string[] {
  const solid = word.trimEnd()
  if (measure(solid) <= most + 0.5) return [word]
  const parts = ['']
  for (const ch of solid) {
    const last = parts.length - 1
    if (parts[last] && measure(parts[last] + ch) > most + 0.5) parts.push(ch)
    else parts[last] += ch
  }
  parts[parts.length - 1] += word.slice(solid.length)
  return parts
}

/** how a piece is set: on a horizontal line, upright in a column, or on its side in a column (turned a quarter clockwise) */
type Setting = 'line' | 'upright' | 'sideways'
/** paints a piece in its run's style (font set already) at (x, y) as fillText takes them; `along`: its length */
type Paint = (
  text: string,
  x: number,
  y: number,
  style: RunStyle,
  along: number,
  set: Setting,
) => void

/**
 * lays the runs out and paints each piece where it goes, in its own font. Vertical text: each
 * line is a column as wide as 1.25 times the largest size in it, the columns from the right
 */
function layout(
  c: CanvasRenderingContext2D,
  spec: TextSpec,
  runs: readonly Run[],
  vertical: boolean,
  paint: Paint,
): void {
  const fallback = baseStyle(spec)
  if (spec.path) {
    // one line, a character at a time along the path, turned to it; no underline
    c.textAlign = 'left'
    c.textBaseline = 'alphabetic'
    const chars = splitLines(runs, fallback)
      .flatMap((line) => line.pieces)
      .flatMap((p) =>
        [...p.text].map((text) => ({ text, style: { ...p.style, underline: false } })),
      )
    const advances = chars.map(({ text, style }) => {
      c.font = cssFont(style)
      return c.measureText(text).width
    })
    for (const { index, x, y, angle } of alongPath(spec.path.path, spec.path.offset, advances)) {
      const { text, style } = chars[index]!
      c.save()
      c.translate(x, y)
      c.rotate(angle)
      c.font = cssFont(style)
      paint(text, 0, 0, style, advances[index]!, 'line')
      c.restore()
    }
    return
  }
  if (!vertical) {
    c.textAlign = 'left'
    c.textBaseline = 'alphabetic'
    for (const line of drawnLines(runs, spec.x, spec.y, canvasMeasure(c), fallback, spec.frame))
      for (const p of line.pieces) {
        c.font = cssFont(p.style)
        paint(p.text, p.x, p.baseline, p.style, p.width, 'line')
      }
    return
  }
  c.textBaseline = 'middle'
  // a vertical paragraph text: columns wrap at the frame's height, and the ones past its left
  // edge are not drawn (Tools › Text: Paragraph text)
  const frame = spec.frame
  const bottom = frame ? spec.y + frame.height : Infinity
  const leftmost = frame ? spec.x - frame.width - 0.5 : -Infinity
  let right = spec.x
  let columns = 0
  for (const { pieces, style } of splitLines(runs, fallback)) {
    const width = Math.max(style.size, ...pieces.map((p) => p.style.size)) * LINE
    let cx = 0
    let y = 0
    const column = () => {
      columns++
      cx = right - width / 2
      right -= width
      y = spec.y
    }
    column()
    for (const piece of pieces) {
      c.font = cssFont(piece.style)
      for (const seg of segments(piece.text)) {
        // sideways runs break between words in a frame
        const units =
          seg.upright || !frame
            ? [seg.text]
            : (seg.text.match(/\S+\s*|\s+/g) ?? []).flatMap((word) =>
                fitting(word, frame.height, (text) => c.measureText(text).width),
              )
        for (const unit of units) {
          const along = seg.upright ? piece.style.size : c.measureText(unit).width
          // a space at a column's end hangs, as in the box
          const solid = seg.upright ? along : c.measureText(unit.trimEnd()).width
          if (y + solid > bottom + 0.5 && y > spec.y) column()
          // the first column always: a frame narrower than one still shows its text
          if (right < leftmost && columns > 1) return
          if (seg.upright) {
            c.textAlign = 'center'
            paint(unit, cx, y + piece.style.size / 2, piece.style, along, 'upright')
          } else {
            c.save()
            c.translate(cx, y)
            c.rotate(Math.PI / 2)
            c.textAlign = 'left'
            paint(unit, 0, 0, piece.style, along, 'sideways')
            c.restore()
          }
          y += along
        }
      }
    }
  }
}

/**
 * an underline's rectangle: below the baseline of a line; in a column down its left side
 * (a sideways piece is drawn turned, centred on y = 0, so its left is below it)
 */
function underlineRect(
  x: number,
  y: number,
  style: RunStyle,
  along: number,
  set: Setting,
): [number, number, number, number] {
  const u = underline(style.size)
  if (set === 'upright')
    return [x - style.size / 2 - u.offset - u.thickness, y - style.size / 2, u.thickness, along]
  return [x, y + (set === 'sideways' ? style.size / 2 : 0) + u.offset, along, u.thickness]
}

/** `#rrggbb` and an opacity in percent as an rgba() colour */
function rgba(hex: string, opacity: number): string {
  const n = parseInt(hex.slice(1, 7), 16) || 0
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${opacity / 100})`
}

/** draws the text with its orientation, stroke and shadow onto `out` (the layer's canvas) */
export function drawText(
  out: CanvasRenderingContext2D,
  spec: TextSpec,
  runs: readonly Run[],
  extra: TextExtra,
): void {
  const sheet = document.createElement('canvas')
  sheet.width = out.canvas.width
  sheet.height = out.canvas.height
  const c = sheet.getContext('2d')!
  const { a, b, c: skew, d, e, f } = out.getTransform()
  c.setTransform(a, b, skew, d, e, f)
  if (extra.strokeWidth > 0) {
    // twice the width, centred on the outline: the fill covers the inner half
    c.strokeStyle = extra.strokeColor
    c.lineWidth = extra.strokeWidth * 2
    c.lineJoin = 'round'
    layout(c, spec, runs, extra.vertical, (text, x, y, style, along, set) => {
      c.strokeText(text, x, y)
      if (style.underline) c.strokeRect(...underlineRect(x, y, style, along, set))
    })
  }
  layout(c, spec, runs, extra.vertical, (text, x, y, style, along, set) => {
    c.fillStyle = style.color
    c.fillText(text, x, y)
    if (style.underline) c.fillRect(...underlineRect(x, y, style, along, set))
  })
  if (extra.shadow) {
    // Canvas shadow offsets and blur are measured in picture pixels.
    out.shadowColor = rgba(extra.shadowColor, extra.shadowOpacity)
    out.shadowBlur = extra.shadowBlur * Math.sqrt(Math.abs(a * d - b * skew))
    out.shadowOffsetX = a * extra.shadowX + skew * extra.shadowY
    out.shadowOffsetY = b * extra.shadowX + d * extra.shadowY
  }
  out.setTransform(1, 0, 0, 1, 0, 0)
  out.drawImage(sheet, 0, 0)
}
