// SPDX-License-Identifier: Apache-2.0
import { fontWidth, WORD_PIECES } from '../keep/fit'
import { CJK_RE, NO_LINE_END, NO_LINE_START } from './critic-base'
import type { TextLayouter } from './critic-types'

// ───────────────────────────── the estimate layouter (no canvas: the CLI)

const PIECES =
  /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\uff00-\uffef\u3000-\u303f]|[^\s\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\uff00-\uffef\u3000-\u303f]+\s*|\s+/g
const ARABIC = /[؀-ۿ]/

/** A character's advance in px in a CSS font, where the caller knows it (else the estimate). */
type Advance = (ch: string, font: string, size: number) => number | undefined

/**
 * Lines from each character's advance, as `estimateMeasurer` breaks them (keep/fit.ts),
 * keeping CJK punctuation with its neighbour as browsers do. Advances come from `measure`
 * where it knows them (the CLI: the GladOffice font files), else from per-script averages
 * (CJK full width, Arabic half, others 0.6 em at the font's width).
 */
export function advanceLayouter(measure?: Advance): TextLayouter {
  return {
    layout(runs, maxWidth) {
      const lines: string[] = []
      const widths: number[] = []
      let line = ''
      let x = 0
      let inkEnd = 0
      let widest = 0
      for (const r of runs) {
        const size = Number(/([\d.]+)px/.exec(r.font)?.[1] ?? 16)
        const other = (0.6 * fontWidth(r.font)) / 100
        const advance = (ch: string) =>
          (measure?.(ch, r.font, size) ??
            (CJK_RE.test(ch) || /[\u3000-\u303f]/.test(ch) ? 1 : ARABIC.test(ch) ? 0.5 : other) *
              size) + r.letterSpacing
        for (const piece of r.text.match(r.keepWords ? WORD_PIECES : PIECES) ?? []) {
          let width = 0
          for (const ch of piece) width += advance(ch)
          const ink = width - (piece.length - piece.trimEnd().length) * advance(' ')
          const glued =
            NO_LINE_START.has([...piece][0]!) || (line && NO_LINE_END.has([...line].at(-1)!))
          if (x > 0 && x + ink > maxWidth + 0.01 && !glued) {
            lines.push(line)
            widths.push(inkEnd)
            widest = Math.max(widest, x)
            line = ''
            x = 0
          }
          line += piece
          if (piece.trim()) inkEnd = x + ink
          else if (!line.trim()) inkEnd = 0
          x += width
        }
      }
      lines.push(line)
      widths.push(line.trim() ? inkEnd : 0)
      return { lines, width: Math.max(widest, x), widths }
    },
  }
}

/** Per-script average advances only (no canvas, no font files). */
export const estimateLayouter: TextLayouter = advanceLayouter()
