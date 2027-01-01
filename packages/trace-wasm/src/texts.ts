// SPDX-License-Identifier: Apache-2.0
// Lines kept as text over a trace (docs/spec/svg-editor.md, Trace image › Keep text as text).
import { parseHexColor } from '@gladoffice/ui/color'
import type { TraceSettings } from './settings'
import { hex } from './svg'
import type { Rgb, TraceResult, TracedText } from './types'

/**
 * `result` with `texts`, measured in a picture `width` wide, at the size it was traced at. In
 * Black & white and with a strict palette a text takes the nearest colour the trace may use.
 */
export function withTexts(
  result: TraceResult,
  texts: readonly TracedText[],
  width: number,
  settings: Pick<TraceSettings, 'mode' | 'palette'>,
): TraceResult {
  const k = result.width / width
  const only: Rgb[] | null = settings.palette?.strict
    ? settings.palette.colors
    : settings.mode === 'bw'
      ? [
          [0, 0, 0],
          [255, 255, 255],
        ]
      : null
  return {
    ...result,
    texts: texts.map((t) => ({
      ...t,
      x: t.x * k,
      y: t.y * k,
      size: t.size * k,
      color: only ? hex(nearest(only, t.color)) : t.color,
    })),
  }
}

function nearest(colors: readonly Rgb[], color: string): Rgb {
  const { r, g, b } = parseHexColor(color)!
  const far = (c: Rgb) => (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2
  return colors.reduce((best, c) => (far(c) < far(best) ? c : best))
}
