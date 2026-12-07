// SPDX-License-Identifier: Apache-2.0
import { FONT_SIZES, stepFontSizePt } from '@gladoffice/pptx-ops/font-size'

/** the editor's font size limits, px */
export const FONT_PX_MIN = 4
export const FONT_PX_MAX = 800

const clamp = (px: number) => Math.min(FONT_PX_MAX, Math.max(FONT_PX_MIN, px))

/**
 * Grow or shrink font (docs/spec/editors.md, PowerPoint keys, font sizes and theme
 * colours): a deck steps along PowerPoint's size list (2 px per point), a design by 2 px.
 * `fine` (Ctrl+] and Ctrl+[): 1 pt, the size field's unit (2 px in a deck, 1 px elsewhere).
 */
export function stepFontPx(px: number, dir: 1 | -1, deck: boolean, fine = false): number {
  if (fine) return clamp(px + (deck ? 2 : 1) * dir)
  if (!deck) return clamp(px + 2 * dir)
  return clamp(stepFontSizePt(px / 2, dir) * 2)
}

/** the size list of a deck's size field: PowerPoint's sizes, the ones grow and shrink stop at (pt) */
export const FONT_SIZE_LIST: readonly number[] = FONT_SIZES

/** What the size field shows: points in a deck (2 px each), px in a design. */
export const fontSizeShown = (px: number, deck: boolean): number => (deck ? px / 2 : px)

/** A typed size as px: a deck's points to the nearest half point (docs/spec/editors.md). */
export function fontSizeTyped(value: number, deck: boolean): number {
  return clamp(deck ? Math.round(value * 2) : value)
}
