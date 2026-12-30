// SPDX-License-Identifier: Apache-2.0
// Indents in characters and spacing in lines: read into the twips the layout uses, and kept or
// cancelled when the paragraph is written (docs/spec/docs-format-dialogs-ui.md, Indents in
// characters, spacing in lines).
import { attrsOf, type XNode } from '../xml-utils'
import type { CharIndents, DocGrid, ParaFormat } from '../types'

export interface SpacingLines {
  before?: number
  after?: number
}

/** twips of one "line" for w:beforeLines / w:afterLines (docs-format-dialogs-ui.md, Indents in characters, spacing in lines) */
export function lineUnitTwips(grid: DocGrid | undefined): number {
  const lineGrid = grid?.type === 'lines' || grid?.type === 'linesAndChars'
  return lineGrid && grid.linePitch && grid.linePitch > 0 ? grid.linePitch : 240
}

/** the line-unit spacing of a w:spacing node, zeros kept (Word's "not in lines" marker) */
export function spacingLinesOf(spacing: XNode | undefined): SpacingLines | undefined {
  const a = attrsOf(spacing ?? {})
  const before = parseInt(a['w:beforeLines'] ?? '', 10)
  const after = parseInt(a['w:afterLines'] ?? '', 10)
  if (!(before >= 0 || after >= 0)) return undefined
  return { ...(before >= 0 ? { before } : {}), ...(after >= 0 ? { after } : {}) }
}

/**
 * Fold w:beforeLines / w:afterLines into the twips spacing. ECMA-376 Part 1,
 * 17.3.1.33: a line-unit value overrides its twips twin; a zero is Word's
 * marker for "not in lines" and leaves the twips value in force. Auto spacing
 * still wins over both.
 */
export function resolveLineSpacing(
  format: ParaFormat,
  lines: SpacingLines | undefined,
  grid: DocGrid | undefined,
): ParaFormat {
  if (!lines?.before && !lines?.after) return format
  const twips = (hundredths: number) => Math.round((hundredths / 100) * lineUnitTwips(grid))
  return {
    ...format,
    ...(lines.before ? { spaceBefore: twips(lines.before) } : {}),
    ...(lines.after ? { spaceAfter: twips(lines.after) } : {}),
    // the save path keeps or cancels these when it rebuilds w:spacing
    linesInForce: {
      ...(lines.before ? { before: lines.before } : {}),
      ...(lines.after ? { after: lines.after } : {}),
    },
  }
}

/** the character units an edit set, as attributes of a rebuilt w:ind */
export function charIndentAttrs(chars: CharIndents | undefined): string[] {
  const out: string[] = []
  const attr = (name: string, value: number | undefined) => {
    if (value) out.push(`w:${name}="${Math.round(value)}"`)
  }
  attr('leftChars', chars?.left)
  attr('rightChars', chars?.right)
  if (chars?.hanging) attr('hangingChars', chars.hanging)
  else attr('firstLineChars', chars?.firstLine)
  return out
}

export function sameSpacing(a: ParaFormat, b: ParaFormat): boolean {
  const keys = [
    'spaceBefore',
    'spaceAfter',
    'spaceBeforeAuto',
    'spaceAfterAuto',
    'lineSpacing',
    'lineRule',
    'lineRawTwips',
  ] as const
  return keys.every((k) => a[k] === b[k])
}

/**
 * The line and character units of the parsed paragraph that an edit left
 * alone: a side whose twips value is unchanged keeps its beforeLines, an
 * indent component whose twips are unchanged keeps its *Chars, so a format
 * edit elsewhere in the paragraph does not turn them into points.
 */
export function withKeptUnits(format: ParaFormat, original: ParaFormat | undefined): ParaFormat {
  if (!original) return format
  // an edit spreads the parsed format, whose charIndents are what the file had
  const f: ParaFormat = { ...format, charIndents: undefined }
  const force = original.linesInForce
  if (force) {
    // a changed side is cancelled with a zero, or a style's line value would win on reload
    const lines: NonNullable<ParaFormat['spacingLines']> = { ...f.spacingLines }
    const side = (k: 'before' | 'after', twips: 'spaceBefore' | 'spaceAfter') => {
      if (lines[k] || !force[k]) return
      lines[k] = f[twips] === original[twips] ? force[k] : 0
    }
    side('before', 'spaceBefore')
    side('after', 'spaceAfter')
    if (lines.before !== undefined || lines.after !== undefined) f.spacingLines = lines
  }
  const oc = original.charIndents
  if (oc) {
    // side by side: a side the edit set keeps its own value, the others keep the file's
    const chars: CharIndents = { ...f.indentChars }
    const firstSame = f.indentFirstLine === original.indentFirstLine
    const leftSame = f.indentLeft === original.indentLeft
    const special = chars.firstLine !== undefined || chars.hanging !== undefined
    // in Word's character mode the left edge counts the hanging indent: a new hanging
    // indent moves the twips left, not the character one
    const hangingNow = !!chars.hanging || (f.indentFirstLine ?? 0) < 0
    const leftHeld = leftSame && (firstSame || (!oc.hanging && !hangingNow))
    if (chars.right === undefined && oc.right && f.indentRight === original.indentRight)
      chars.right = oc.right
    if (chars.left === undefined && oc.left && (leftHeld || (special && hangingNow)))
      chars.left = oc.left
    if (!special && oc.hanging && firstSame && leftSame) chars.hanging = oc.hanging
    else if (!special && oc.firstLine && firstSame) chars.firstLine = oc.firstLine
    if (Object.keys(chars).length > 0) f.indentChars = chars
  }
  return f
}
