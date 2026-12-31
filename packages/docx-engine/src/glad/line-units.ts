// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-format-dialogs-ui.md, Indents in characters, spacing in lines
import type { CharIndents, DocGrid, ParaFormat } from '../types'

/** w:spacing w:beforeLines / w:afterLines, in hundredths of a line; a zero is kept */
export interface SpacingLines {
  before?: number
  after?: number
}

/** twips of one line of w:beforeLines / w:afterLines */
export const lineUnitTwips = (grid: DocGrid | undefined): number =>
  (grid?.type === 'lines' || grid?.type === 'linesAndChars') && grid.linePitch
    ? grid.linePitch
    : 240

/** what a w:spacing says in lines; a zero is kept, as it takes away the value of a style */
export function spacingLinesOf(attrs: Record<string, string>): SpacingLines | undefined {
  const before = parseInt(attrs['w:beforeLines'] ?? '', 10)
  const after = parseInt(attrs['w:afterLines'] ?? '', 10)
  const lines = { ...(before >= 0 && { before }), ...(after >= 0 && { after }) }
  return Object.keys(lines).length ? lines : undefined
}

/** one side in twips: a line value stands over the twips beside it, a zero does not */
export const sideTwips = (lines: number | undefined, twips: number, unit = 240): number =>
  lines ? Math.round((lines / 100) * unit) : twips

export const spacingLinesXml = ({ before, after }: SpacingLines = {}): string[] => [
  ...(before === undefined ? [] : [`w:beforeLines="${Math.round(before)}"`]),
  ...(after === undefined ? [] : [`w:afterLines="${Math.round(after)}"`]),
]

/** the attributes of a w:ind in characters, but for the first line's */
export const charIndentsXml = ({ left, right, hanging }: CharIndents = {}): string[] => [
  ...(left ? [`w:leftChars="${Math.round(left)}"`] : []),
  ...(right ? [`w:rightChars="${Math.round(right)}"`] : []),
  ...(hanging ? [`w:hangingChars="${Math.round(hanging)}"`] : []),
]

export const sameChars = (edited: ParaFormat, original: ParaFormat): boolean =>
  !edited.charIndents ||
  (['left', 'right', 'firstLine', 'hanging'] as const).every(
    (side) => (edited.charIndents![side] || 0) === (original.charIndents?.[side] || 0),
  )

/** `xml`, a w:ind or w:spacing written anew, with the zeros of `raw` that take away a style's units */
export function withZeroUnits(xml: string, raw: string | undefined): string {
  const special = /w:(?:firstLine|hanging)Chars=/
  const zeros = (raw?.match(/w:\w+(?:Chars|Lines)="0"/g) ?? []).filter((attr) => {
    const name = attr.slice(0, -2)
    return !xml.includes(name) && !(special.test(name) && special.test(xml))
  })
  return zeros.length ? xml.replace(/\/>$/, () => ` ${zeros.join(' ')}/>`) : xml
}

/** `format` with the units its own w:pPr holds alone, without those of its style */
export function ownUnits(format: ParaFormat | undefined, rawPPr = ''): ParaFormat {
  const own = rawPPr.replace(/<w:pPrChange.*$/s, '')
  const lines = (name: string) => Number(new RegExp(`w:${name}Lines="(\\d+)"`).exec(own)?.[1] ?? 0)
  const [before, after] = [lines('before'), lines('after')]
  return {
    ...format,
    charIndents: format?.directCharIndents,
    linesInForce: before || after ? { before, after } : undefined,
  }
}

const SPACING = [
  'spaceBefore',
  'spaceAfter',
  'spaceBeforeAuto',
  'spaceAfterAuto',
  'lineSpacing',
  'lineRule',
  'lineRawTwips',
] as const

export const sameSpacing = (edited: ParaFormat, original: ParaFormat = {}): boolean =>
  SPACING.every((key) => edited[key] === original[key]) &&
  (['before', 'after'] as const).every(
    (side) => (edited.spacingLines?.[side] || 0) === (original.linesInForce?.[side] || 0),
  )

/**
 * An edited format with the characters and lines of `original` for each side the edit left alone,
 * so that an edit elsewhere does not turn them into points. A line value the edit replaced becomes
 * a zero, or that of the style would win; for characters the writer adds the zeros.
 */
export function withKeptUnits(
  edited: ParaFormat | undefined,
  original: ParaFormat | undefined,
): ParaFormat | undefined {
  const { linesInForce, charIndents } = original ?? {}
  if (!linesInForce && !charIndents && !edited?.indentChars) return edited
  const { indentChars, ...out } = edited ?? {}
  type Side = 'spaceBefore' | 'spaceAfter' | 'indentLeft' | 'indentRight' | 'indentFirstLine'
  const kept = (key: Side) => out[key] === original?.[key]
  if (linesInForce) {
    const { before, after } = linesInForce
    out.spacingLines = {
      ...(before && { before: kept('spaceBefore') ? before : 0 }),
      ...(after && { after: kept('spaceAfter') ? after : 0 }),
      ...out.spacingLines,
    }
  }
  const chars: CharIndents = { ...out.charIndents, ...indentChars }
  if (charIndents) {
    const isFirstKept = kept('indentFirstLine')
    // the left edge in characters leaves the hanging indent out, the one in twips has it in
    const isLeftKept =
      kept('indentLeft') &&
      (isFirstKept || ((out.indentFirstLine ?? 0) >= 0 && (original!.indentFirstLine ?? 0) >= 0))
    if (kept('indentRight')) chars.right ??= charIndents.right
    if (isLeftKept) chars.left ??= charIndents.left
    if (isFirstKept && chars.firstLine === undefined && chars.hanging === undefined) {
      chars.firstLine = charIndents.firstLine
      if (isLeftKept || chars.left) chars.hanging = charIndents.hanging
    }
  }
  out.charIndents = chars
  return out
}
