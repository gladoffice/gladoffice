// SPDX-License-Identifier: Apache-2.0
import { stepFontSizePt } from '@gladoffice/pptx-ops/font-size'

/** the editor's font size limits, px */
export const FONT_PX_MIN = 4
export const FONT_PX_MAX = 800

const clamp = (px: number) => Math.min(FONT_PX_MAX, Math.max(FONT_PX_MIN, px))

/**
 * Grow or shrink font (docs/spec/editors.md, PowerPoint keys, font sizes and theme
 * colours): a deck steps along PowerPoint's size list (2 px per point), a design by 2 px.
 */
export function stepFontPx(px: number, dir: 1 | -1, deck: boolean): number {
  if (!deck) return clamp(px + 2 * dir)
  return clamp(stepFontSizePt(px / 2, dir) * 2)
}
