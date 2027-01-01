// SPDX-License-Identifier: Apache-2.0
import { fontWidth, type FontRun } from '../keep/fit'
import { breakLines } from '../text/line-breaker'
import { CJK_RE } from './critic-base'
import type { TextLayouter } from './critic-types'

// ───────────────────────────── the estimate layouter (no canvas: the CLI)

const ARABIC = /[؀-ۿ]/

/** A character's advance in px in a CSS font, where the caller knows it (else the estimate). */
type Advance = (ch: string, font: string, size: number) => number | undefined

/**
 * Lines from each character's advance, broken as `estimateMeasurer` breaks them
 * (text/line-breaker.ts). Advances come from `measure` where it knows them (the CLI: the
 * GladOffice font files), else from per-script averages (CJK full width, Arabic half, others
 * 0.6 em at the font's width).
 */
export function advanceLayouter(measure?: Advance): TextLayouter {
  const advanceOf = (r: FontRun) => {
    const size = Number(/([\d.]+)px/.exec(r.font)?.[1] ?? 16)
    const other = (0.6 * fontWidth(r.font)) / 100
    return (ch: string) =>
      (measure?.(ch, r.font, size) ??
        (CJK_RE.test(ch) || /[\u3000-\u303f]/.test(ch) ? 1 : ARABIC.test(ch) ? 0.5 : other) *
          size) + r.letterSpacing
  }
  return {
    layout: (runs, maxWidth) => breakLines(runs, maxWidth, advanceOf, true),
  }
}

/** Per-script average advances only (no canvas, no font files). */
export const estimateLayouter: TextLayouter = advanceLayouter()
