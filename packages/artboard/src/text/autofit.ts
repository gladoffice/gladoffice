// SPDX-License-Identifier: Apache-2.0
import type { TextElement } from '../types'

/**
 * PowerPoint's Shrink text on overflow (docs/spec/editors.md, Text box options). A
 * shrinking box keeps its nominal sizes and caches the scale it draws at, as PowerPoint
 * does in `<a:normAutofit fontScale lnSpcReduction>`.
 */

/** PowerPoint's shrink steps, [fontScale, lnSpcReduction], as pptx-render observed them */
export const SHRINK_STEPS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0.925, 0],
  [0.85, 0.1],
  [0.775, 0.1],
  [0.7, 0.2],
  [0.625, 0.2],
  [0.55, 0.2],
  [0.475, 0.2],
  [0.4, 0.2],
  [0.325, 0.2],
  [0.25, 0.2],
]

const round2 = (v: number) => Math.round(v * 100) / 100

/** the box's cached scale: 1 and 0 unless it shrinks */
function textScale(el: TextElement): { font: number; reduction: number } {
  if (el.autofit !== 'shrink') return { font: 1, reduction: 0 }
  return { font: el.fontScale ?? 1, reduction: el.lnSpcReduction ?? 0 }
}

/**
 * The box as it draws: font sizes and point spacing times `fontScale`, the line height
 * less `lnSpcReduction`. The result has no cached scale, so fitting it again changes
 * nothing.
 */
export function fitted(el: TextElement): TextElement {
  const { font, reduction } = textScale(el)
  if (font === 1 && !reduction) return el
  const s = (v: number) => round2(v * font)
  const { fontScale: _scale, lnSpcReduction: _reduction, ...rest } = el
  return {
    ...rest,
    fontSize: s(el.fontSize),
    lineHeight: Math.round(el.lineHeight * (1 - reduction) * 1000) / 1000,
    ...(el.paragraphs
      ? {
          paragraphs: el.paragraphs.map((p) => ({
            ...p,
            ...(p.spaceBefore ? { spaceBefore: s(p.spaceBefore) } : {}),
            ...(p.spaceAfter ? { spaceAfter: s(p.spaceAfter) } : {}),
            runs: p.runs.map((r) =>
              r.fontSize === undefined ? r : { ...r, fontSize: s(r.fontSize) },
            ),
          })),
        }
      : {}),
  }
}

/** the step a box with this scale is on (the nearest one) */
function stepOf(el: TextElement): number {
  const { font } = textScale(el)
  let best = 0
  SHRINK_STEPS.forEach(([f], i) => {
    if (Math.abs(f - font) < Math.abs(SHRINK_STEPS[best]![0] - font)) best = i
  })
  return best
}

/**
 * The next scale for a shrinking box whose text, drawn at its current scale, is
 * `content` px tall in `room` px: one step down when it overflows, one step up when the
 * larger step is expected to fit with a margin, else null (it stays). `shrunk`: this fitting
 * already stepped down, so the larger step is known not to fit: a smaller size can take whole
 * lines away, which the expected height does not see.
 */
export function nextShrinkStep(
  el: TextElement,
  content: number,
  room: number,
  shrunk = false,
): { fontScale: number; lnSpcReduction: number } | null {
  if (el.autofit !== 'shrink' || room <= 0) return null
  const at = stepOf(el)
  const [font, reduction] = SHRINK_STEPS[at]!
  if (content > room + 0.5) {
    const down = SHRINK_STEPS[at + 1]
    return down ? { fontScale: down[0], lnSpcReduction: down[1] } : null
  }
  const up = SHRINK_STEPS[at - 1]
  if (!up || shrunk) return null
  // text height follows the font size and the line height, roughly in proportion
  const expected = (content * (up[0] / font) * (1 - up[1])) / (1 - reduction)
  return expected < room * 0.95 ? { fontScale: up[0], lnSpcReduction: up[1] } : null
}
