// SPDX-License-Identifier: Apache-2.0
// Vertical text, stroke and shadow (docs/spec/picture-editor.md, Full picture editor → Text),
// drawn when a text with them is committed; loaded by src/text/commit.ts only then.
// Vertical text follows `writing-mode: vertical-rl` with `text-orientation: mixed`: the lines
// are columns from the right, the characters of East Asian scripts stand upright one under
// the other, other runs (Latin letters, digits) lie on their side, turned a quarter clockwise.
import type { TextSpec } from './commit'
import type { TextExtra } from './extra'

/** the line height of the text box (its CSS `line-height`) */
const LINE = 1.25

/** characters set upright in vertical text (a short form of Unicode's Vertical_Orientation U) */
const UPRIGHT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Extended_Pictographic}\u3000-\u303f\u3200-\u33ff\ufe30-\ufe4f\uff00-\uffef]/u

/** a vertical line in runs: each upright character alone, the rest in sideways runs */
function runs(line: string): { text: string; upright: boolean }[] {
  const out: { text: string; upright: boolean }[] = []
  for (const ch of line) {
    const upright = UPRIGHT.test(ch)
    const last = out.at(-1)
    if (!upright && last && !last.upright) last.text += ch
    else out.push({ text: ch, upright })
  }
  return out
}

type Paint = (text: string, x: number, y: number) => void

/** lays the text out and paints each piece where it goes */
function layout(c: CanvasRenderingContext2D, spec: TextSpec, vertical: boolean, paint: Paint): void {
  const lines = spec.value.split('\n')
  const step = spec.size * LINE
  if (!vertical) {
    c.textAlign = 'left'
    c.textBaseline = 'top'
    lines.forEach((line, i) => paint(line, spec.x, spec.y + i * step))
    return
  }
  c.textBaseline = 'middle'
  lines.forEach((line, i) => {
    const cx = spec.x - (i + 0.5) * step
    let y = spec.y
    for (const run of runs(line)) {
      if (run.upright) {
        c.textAlign = 'center'
        paint(run.text, cx, y + spec.size / 2)
        y += spec.size
      } else {
        c.save()
        c.translate(cx, y)
        c.rotate(Math.PI / 2)
        c.textAlign = 'left'
        paint(run.text, 0, 0)
        c.restore()
        y += c.measureText(run.text).width
      }
    }
  })
}

/** `#rrggbb` and an opacity in percent as an rgba() colour */
function rgba(hex: string, opacity: number): string {
  const n = parseInt(hex.slice(1, 7), 16) || 0
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${opacity / 100})`
}

/** draws the text with its orientation, stroke and shadow onto `out` (the layer's canvas) */
export function drawText(out: CanvasRenderingContext2D, spec: TextSpec, extra: TextExtra, font: string): void {
  const sheet = document.createElement('canvas')
  sheet.width = out.canvas.width
  sheet.height = out.canvas.height
  const c = sheet.getContext('2d')!
  c.font = font
  if (extra.strokeWidth > 0) {
    // twice the width, centred on the outline: the fill covers the inner half
    c.strokeStyle = extra.strokeColor
    c.lineWidth = extra.strokeWidth * 2
    c.lineJoin = 'round'
    layout(c, spec, extra.vertical, (text, x, y) => c.strokeText(text, x, y))
  }
  c.fillStyle = spec.color
  layout(c, spec, extra.vertical, (text, x, y) => c.fillText(text, x, y))
  if (extra.shadow) {
    out.shadowColor = rgba(extra.shadowColor, extra.shadowOpacity)
    out.shadowBlur = extra.shadowBlur
    out.shadowOffsetX = extra.shadowX
    out.shadowOffsetY = extra.shadowY
  }
  out.drawImage(sheet, 0, 0)
}
