// SPDX-License-Identifier: Apache-2.0
import type { Node as PmNode } from '@tiptap/pm/model'
import type { ParaFormat, ParsedDoc } from '@gladoffice/docx-engine'
import { typedNumber } from '@gladoffice/platform/digits'
import { unitOf } from '@gladoffice/ui/units'

// docs/spec/docs-format-dialogs-ui.md, Indents in characters, spacing in lines

type Side = 'left' | 'right' | 'firstLine' | 'hanging' | 'before' | 'after'
/** the `paraUnits` paragraph attr: per side, [hundredths of a character or line, the twips it was set to] */
export type ParaUnits = Partial<Record<Side, [number, number]>>

const SIDES_OF = {
  indentLeft: ['left'],
  indentRight: ['right'],
  indentFirstLine: ['firstLine', 'hanging'],
  spaceBefore: ['before'],
  spaceAfter: ['after'],
} as const
export type LengthKey = keyof typeof SIDES_OF
type CharLine = { chars: number } | { lines: number }

/** the most characters or lines a side takes, as the Paragraph dialog's fields do */
const MOST = 100 * 100

/** "2ch" or the CJK word -> { chars: 200 }, "1line" or the CJK word -> { lines: 100 }; anything else, or more than 100 of them, undefined */
export function parseCharLine(value: unknown): CharLine | undefined {
  const typed = typeof value === 'string' ? typedNumber(value) : null
  if (!typed) return undefined
  const hundredths = Math.round(typed.value * 100)
  if (Math.abs(hundredths) > MOST) return undefined
  const unit = unitOf(typed.rest)
  return unit === 'ch' ? { chars: hundredths } : unit === 'line' ? { lines: hundredths } : undefined
}

/** what one character and one line are where the paragraph sits (the parser's rules) */
export interface UnitScale {
  /** the Normal style's size: left and right characters, and a run without a size */
  normalHalfPoints?: number
  /** the section's line grid pitch, else Word's 12 pt single line */
  lineTwips?: number
}

/** the Normal style's size as the parser reads it (docx-engine parse.ts, normalSizeHalfPoints) */
export function normalSizeOf(parsed: Pick<ParsedDoc, 'styles' | 'docDefaults'>): number {
  const normal = [...parsed.styles.values()].find((s) => s.type === 'paragraph' && s.isDefault)
  return normal?.display?.sizeHalfPoints ?? parsed.docDefaults?.sizeHalfPoints ?? 20
}

/** twips of one first-line character: the first text run's size, else Normal's */
export function charUnitTwips(node: PmNode, normalHalfPoints = 22): number {
  let half: number | undefined
  node.descendants((child) => {
    if (half !== undefined) return false
    if (!child.isText || !child.text) return true
    const v = child.marks.find((m) => m.type.name === 'docTextStyle')?.attrs.sizeHalfPoints
    half = typeof v === 'number' && v > 0 ? v : normalHalfPoints
    return false
  })
  return (half ?? normalHalfPoints) * 10
}

function charLineAttrs(
  node: PmNode,
  key: LengthKey,
  value: CharLine,
  units: ParaUnits,
  scale: UnitScale = {},
): Record<string, unknown> | undefined {
  const normal = scale.normalHalfPoints ?? 22
  if ('chars' in value) {
    if (!key.startsWith('indent')) return undefined
    const unit = key === 'indentFirstLine' ? charUnitTwips(node, normal) : normal * 10
    const twips = Math.round((value.chars / 100) * unit)
    if (key === 'indentFirstLine') {
      delete units.firstLine
      delete units.hanging
      if (value.chars > 0) units.firstLine = [value.chars, twips]
      else if (value.chars < 0) units.hanging = [-value.chars, -twips]
      return { indentFirstLine: twips }
    }
    units[key === 'indentLeft' ? 'left' : 'right'] = [value.chars, twips]
    return { [key]: twips }
  }
  if (!key.startsWith('space') || value.lines < 0) return undefined
  const twips = Math.round((value.lines / 100) * (scale.lineTwips ?? 240))
  units[key === 'spaceBefore' ? 'before' : 'after'] = [value.lines, twips]
  return { [key]: twips, [`${key}Auto`]: false }
}

/**
 * The attrs lengths set on one paragraph, each in characters or lines, or undefined for one that
 * is set in points elsewhere: the twips for layout, and the `paraUnits` the save writes as
 * `*Chars` / `*Lines`.
 */
export function unitAttrs(
  node: PmNode,
  lengths: Partial<Record<LengthKey, CharLine | undefined>>,
  scale?: UnitScale,
): Record<string, unknown> {
  const before = (node.attrs.paraUnits ?? null) as ParaUnits | null
  const units: ParaUnits = { ...before }
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(lengths) as LengthKey[]) {
    for (const side of SIDES_OF[key]) delete units[side]
    const value = lengths[key]
    if (value) Object.assign(out, charLineAttrs(node, key, value, units, scale))
  }
  const next = Object.keys(units).length ? units : null
  out.paraUnits = JSON.stringify(next) === JSON.stringify(before) ? before : next
  return out
}

/**
 * The character and line values a paragraph's attrs still stand for: a side
 * whose twips changed since it was set in characters or lines (a later edit
 * in points) drops out.
 */
export function unitsFormat(
  attrs: Record<string, unknown>,
): Pick<ParaFormat, 'indentChars' | 'spacingLines'> {
  const units = attrs.paraUnits as ParaUnits | null | undefined
  if (!units) return {}
  const n = (k: string) => (attrs[k] == null ? undefined : Number(attrs[k]))
  const holds = (side: Side, twips: number | undefined) =>
    units[side] !== undefined && units[side][1] === twips
  const out: Pick<ParaFormat, 'indentChars' | 'spacingLines'> = {}
  const chars: NonNullable<ParaFormat['indentChars']> = {}
  const first = n('indentFirstLine')
  const left = n('indentLeft')
  const hang = first !== undefined && first < 0 ? -first : 0
  // w:leftChars is where the first line starts, the twips are where the others do
  if (holds('left', left)) chars.left = Math.round(units.left![0] * (left ? 1 - hang / left : 1))
  if (holds('right', n('indentRight'))) chars.right = units.right![0]
  if (holds('firstLine', first)) chars.firstLine = units.firstLine![0]
  // with w:hangingChars Word leaves a w:left in twips out of account
  if (hang && holds('hanging', hang) && (chars.left || left === hang))
    chars.hanging = units.hanging![0]
  if (Object.keys(chars).length > 0) out.indentChars = chars
  const lines: NonNullable<ParaFormat['spacingLines']> = {}
  if (holds('before', n('spaceBefore'))) lines.before = units.before![0]
  if (holds('after', n('spaceAfter'))) lines.after = units.after![0]
  if (Object.keys(lines).length > 0) out.spacingLines = lines
  return out
}
