// SPDX-License-Identifier: Apache-2.0
// Text heights for the layout engine in the editor (docs/spec/auto-layout.md, MeasureText).
// The canvas measures every text box it draws; these are the answers before it has.
import { hostedWidth } from '@gladoffice/fonts/hosted'
import type { TextElement } from '../../types'
import type { MeasureText } from '../../layout/resolve'

let ctx: CanvasRenderingContext2D | null | undefined

function textWidth(s: string, el: TextElement, fontSize: number): number {
  if (ctx === undefined) {
    try {
      ctx =
        typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
    } catch {
      ctx = null
    }
  }
  const stretch = hostedWidth(el.fontFamily, el.fontStretch) / 100
  if (!ctx) return s.length * fontSize * 0.55 * stretch
  ctx.font = `${el.fontWeight ?? 400} ${fontSize}px "${el.fontFamily}", sans-serif`
  return ctx.measureText(s).width * stretch + Math.max(0, s.length - 1) * (el.letterSpacing ?? 0)
}

/** a text box's height at a width: its words wrapped greedily, line by line */
export function estimateTextHeight(el: TextElement, width: number, fontSize: number): number {
  const avail = Math.max(1, width)
  let lines = 0
  for (const para of (el.text ?? '').split('\n')) {
    let line = ''
    lines++
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (line && textWidth(next, el, fontSize) > avail) {
        lines++
        line = word
      } else line = next
    }
  }
  return Math.ceil(Math.max(1, lines) * fontSize * (el.lineHeight || 1.2))
}

/**
 * The stored design's measure: at its own width and size a text keeps the height the canvas
 * measured and stored; anywhere else it is estimated.
 */
export const storedMeasure: MeasureText = (el, width, fontSize) =>
  Math.abs(width - el.width) < 0.5 && fontSize === el.fontSize
    ? el.height
    : estimateTextHeight(el, width, fontSize)
