// SPDX-License-Identifier: Apache-2.0
import { FONT_SIZES, stepFontSizePt } from '@gladoffice/pptx-ops/font-size'
import { parseUnitValue, unitOf } from '@gladoffice/ui/units'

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

/**
 * The unit of a text length field (font size, paragraph spacing, column gap, margins): points
 * in a deck, px elsewhere (docs/spec/editors/design-slides-more.md, Units in the fields).
 */
export const textUnit = (deck: boolean): 'pt' | 'px' => (deck ? 'pt' : 'px')

/** A stored text length (px) as its field shows it: points in a deck (2 px each), px elsewhere. */
export const textLengthShown = (px: number, deck: boolean): number => (deck ? px / 2 : px)

/** A text length in its field's unit as stored px. */
export const textLengthPx = (value: number, deck: boolean): number => (deck ? value * 2 : value)

/**
 * A typed text length in its field's unit, or null. A deck stores px and shows points of
 * 2 px each, so a typed px there is a deck px (`24px` = 12 pt); other lengths convert by
 * their size (`1in` = 72 pt). A design's field is in px (`12pt` = 16 px).
 */
export function parseTextLength(text: string, deck: boolean): number | null {
  const word = unitWord(text)
  if (deck && word && unitOf(word) === 'px') {
    const px = parseUnitValue(text, 'px')
    return px === null ? null : px / 2
  }
  return parseUnitValue(text, textUnit(deck))
}

const unitWord = (text: string): string => /^\s*[+-]?[\d.,]+\s*(.*?)\s*$/.exec(text)?.[1] ?? ''

/**
 * A typed X, Y, W or H as page px, or null. A bare number or px is a page px; other lengths
 * convert at the page's inch: a deck's 144 px (2 a point, as its PPTX), the CSS 96 elsewhere.
 */
export function parseBoxLength(text: string, deck: boolean): number | null {
  const word = unitWord(text)
  if (!deck || !word || unitOf(word) === 'px') return parseUnitValue(text, 'px')
  const pt = parseUnitValue(text, 'pt')
  return pt === null ? null : pt * 2
}

/** What the size field shows: points in a deck (2 px each), px in a design. */
export const fontSizeShown = textLengthShown

/** A typed size as px: a deck's points to the nearest half point (docs/spec/editors.md). */
export function fontSizeTyped(value: number, deck: boolean): number {
  return clamp(deck ? Math.round(value * 2) : value)
}
