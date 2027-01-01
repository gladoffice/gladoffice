// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { parseTwips } from '../lengths'
import { loadedCharLine } from '../more-op-catalog'
import type { Op } from '../ops'
export { validateShape } from './shape'

// ---- validation ----

const BASELINES = ['superscript', 'subscript', 'none'] as const
const ALIGNS = ['left', 'center', 'right', 'justify'] as const
export const FONT_KEYS = [
  'bold',
  'italic',
  'underline',
  'strike',
  'color',
  'highlight',
  'fontSize',
  'fontFamily',
  'baseline',
  'link',
  'doubleStrike',
  'caps',
  'hidden',
  'scale',
  'spacing',
  'position',
  'kerning',
] as const
export const PARA_KEYS = [
  'align',
  'lineSpacing',
  'indentLeft',
  'indentRight',
  'indentFirstLine',
  'spaceBefore',
  'spaceAfter',
  'pageBreakBefore',
  'shadingFill',
  'borders',
  'dropCap',
  'direction',
  'lineExact',
  'lineAtLeast',
  'keepNext',
  'keepLines',
  'widowControl',
  'suppressLineNumbers',
  'outlineLevel',
] as const
/** the Paragraph dialog's Line and Page Breaks checkboxes: null = the style's value */
export const PARA_FLAG_KEYS = [
  'keepNext',
  'keepLines',
  'widowControl',
  'suppressLineNumbers',
] as const
/** Word's line-height bounds for exact and at-least spacing, in twips (1 pt to 1584 pt) */
export const LINE_TWIPS_MIN = 20
export const LINE_TWIPS_MAX = 31680
/** paragraph lengths: twips, or a string with a unit (docs-core lengths.ts) */
export const PARA_LENGTH_KEYS = [
  'indentLeft',
  'indentRight',
  'indentFirstLine',
  'spaceBefore',
  'spaceAfter',
] as const
export const IMAGE_KEYS = [
  'widthPx',
  'heightPx',
  'align',
  'rotation',
  'flipH',
  'flipV',
  'wrap',
  'position',
] as const
/** insert_picture's float.wrap names plus inline, as the Picture tab's Wrap Text menu stores them */
export const PICTURE_WRAPS: Record<string, string | null> = {
  inline: null,
  square: 'square-left',
  tight: 'tight-left',
  topAndBottom: 'topBottom',
  behind: 'behind',
  inFront: 'front',
}

export const present = (op: Op, keys: readonly string[]): string[] =>
  keys.filter((k) => op[k] !== undefined)

const HEX = /^#?([0-9a-f]{6})$/i

/** "#RRGGBB" or "RRGGBB" -> "RRGGBB"; null passes through */
export function normalizeHex(value: unknown, where: string, field: string): string | null {
  if (value === null) return null
  const m = typeof value === 'string' ? HEX.exec(value.trim()) : null
  if (!m)
    throw new Error(
      `${where}: ${field} must be a 6-digit hex color like "#1A73E8" (or null to clear)`,
    )
  return m[1].toUpperCase()
}

export function checkHex(value: unknown, where: string, field: string): string | null {
  try {
    normalizeHex(value, where, field)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

/** a present number must be positive; null (= clear) passes */
export const isPositiveOrNull = (v: unknown) =>
  v === null || (typeof v === 'number' && Number.isFinite(v) && v > 0)
/** Word's w:sz range is 2..3276 half-points. */
export const MIN_FONT_SIZE_PT = 1
export const MAX_FONT_SIZE_PT = 1638
const isFontSizeOrNull = (v: unknown) =>
  v === null ||
  (typeof v === 'number' && Number.isFinite(v) && v >= MIN_FONT_SIZE_PT && v <= MAX_FONT_SIZE_PT)
const isStringOrNull = (v: unknown) => v === null || typeof v === 'string'

export function validateFontFields(op: Op, where: string): string | null {
  for (const k of ['bold', 'italic', 'underline', 'strike'] as const) {
    if (op[k] !== undefined && typeof op[k] !== 'boolean') return `${where}: ${k} must be a boolean`
  }
  if (op.color !== undefined) {
    const error = checkHex(op.color, where, 'color')
    if (error) return error
  }
  if (op.highlight !== undefined && !isStringOrNull(op.highlight)) {
    return `${where}: highlight must be a color name / hex string or null`
  }
  if (op.fontSize !== undefined && !isFontSizeOrNull(op.fontSize)) {
    return `${where}: fontSize must be ${MIN_FONT_SIZE_PT}-${MAX_FONT_SIZE_PT}pt (or null to clear)`
  }
  if (op.fontFamily !== undefined && !isStringOrNull(op.fontFamily)) {
    return `${where}: fontFamily must be a string or null`
  }
  if (
    op.baseline !== undefined &&
    op.baseline !== null &&
    !(BASELINES as readonly string[]).includes(String(op.baseline))
  ) {
    return `${where}: baseline must be superscript / subscript / none (or null)`
  }
  if (op.link !== undefined && op.link !== null) {
    const link = op.link as { url?: unknown }
    if (!link || typeof link !== 'object' || typeof link.url !== 'string') {
      return `${where}: link must be { url } or null`
    }
  }
  for (const k of ['doubleStrike', 'hidden'] as const) {
    if (op[k] != null && typeof op[k] !== 'boolean') return `${where}: ${k} must be a boolean`
  }
  if (op.caps != null && !['all', 'small', 'none'].includes(String(op.caps))) {
    return `${where}: caps must be all / small / none (or null)`
  }
  // the Font dialog's ranges (Word's: scale 1-600%, spacing and position 1584pt, kerning 1638pt)
  const ranges = {
    scale: [1, 600],
    spacing: [-1584, 1584],
    position: [-1584, 1584],
    kerning: [0, 1638],
  }
  for (const [k, [min, max]] of Object.entries(ranges)) {
    const v = op[k]
    if (v != null && !(typeof v === 'number' && v >= min! && v <= max!))
      return `${where}: ${k} must be a number ${min}-${max} (or null)`
  }
  if (present(op, FONT_KEYS).length === 0) {
    return `${where}: give at least one font field (${FONT_KEYS.join(', ')})`
  }
  return null
}

export function validateParagraphFields(op: Op, where: string): string | null {
  if (
    op.align !== undefined &&
    op.align !== null &&
    !(ALIGNS as readonly string[]).includes(String(op.align))
  ) {
    return `${where}: align must be left / center / right / justify (or null)`
  }
  if (op.lineSpacing !== undefined && !isPositiveOrNull(op.lineSpacing))
    return `${where}: lineSpacing must be a multiple of single spacing above 0, or null`
  const lineFields = (['lineSpacing', 'lineExact', 'lineAtLeast'] as const).filter(
    (k) => op[k] !== undefined,
  )
  if (lineFields.length > 1)
    return `${where}: give one of lineSpacing, lineExact and lineAtLeast, not ${lineFields.join(' and ')}`
  for (const k of ['lineExact', 'lineAtLeast'] as const) {
    if (op[k] === undefined) continue
    const twips = parseTwips(op[k])
    if (twips === undefined || twips < LINE_TWIPS_MIN || twips > LINE_TWIPS_MAX)
      return `${where}: ${k} must be a line height from 1pt to 1584pt: twips (a number) or a length such as "18pt" (lineSpacing null goes back to single)`
  }
  if (op.direction !== undefined && op.direction !== 'ltr' && op.direction !== 'rtl')
    return `${where}: direction must be "ltr" or "rtl"`
  for (const k of PARA_FLAG_KEYS)
    if (op[k] !== undefined && op[k] !== null && typeof op[k] !== 'boolean')
      return `${where}: ${k} must be a boolean, or null for the style's value`
  if (
    op.outlineLevel !== undefined &&
    !(
      Number.isInteger(op.outlineLevel) &&
      Number(op.outlineLevel) >= 0 &&
      Number(op.outlineLevel) <= 9
    )
  )
    return `${where}: outlineLevel must be an integer from 0 (body text) to 9`
  for (const k of PARA_LENGTH_KEYS) {
    if (op[k] === undefined || op[k] === null) continue
    const unit = loadedCharLine(op[k])
    if (unit) {
      if (k.startsWith('indent') ? 'chars' in unit : 'lines' in unit && unit.lines >= 0) continue
      return `${where}: ${k} takes ${k.startsWith('indent') ? 'characters ("2ch")' : 'lines ("1line", 0 or more)'}, not ${k.startsWith('indent') ? 'lines' : 'characters'}`
    }
    const twips = parseTwips(op[k])
    if (twips === undefined)
      return `${where}: ${k} must be twips (a number) or a length such as "12pt", "0.5cm", "0.25in", "16px", ${k.startsWith('indent') ? '"2ch" (characters, up to 100)' : '"1line" (lines, up to 100)'}, or null`
    if (k.startsWith('space') && twips < 0) return `${where}: ${k} must be 0 or more`
  }
  if (op.pageBreakBefore !== undefined && typeof op.pageBreakBefore !== 'boolean') {
    return `${where}: pageBreakBefore must be a boolean`
  }
  if (op.shadingFill !== undefined) {
    const error = checkHex(op.shadingFill, where, 'shadingFill')
    if (error) return error
  }
  if (op.borders !== undefined && op.borders !== null) {
    if (typeof op.borders !== 'string' || !/^[tblr]*$/.test(op.borders)) {
      return `${where}: borders must be a subset of "tblr" (or null)`
    }
  }
  if (op.dropCap !== undefined && op.dropCap !== null) {
    const d = op.dropCap as { type?: unknown; lines?: unknown }
    if (
      !d ||
      typeof d !== 'object' ||
      (d.type !== 'drop' && d.type !== 'margin') ||
      (d.lines !== undefined &&
        !(Number.isInteger(d.lines) && Number(d.lines) >= 1 && Number(d.lines) <= 10))
    )
      return `${where}: dropCap must be { type: "drop"|"margin", lines?: 1-10 } or null`
  }
  if (present(op, PARA_KEYS).length === 0) {
    return `${where}: give at least one paragraph field (${PARA_KEYS.join(', ')})`
  }
  return null
}

export function validateAfterBlockIndex(op: Op, where: string): string | null {
  if (!Number.isInteger(op.afterBlockIndex) || Number(op.afterBlockIndex) < -1) {
    return `${where}: afterBlockIndex must be an integer ≥ -1 (-1 = start of document)`
  }
  return null
}
