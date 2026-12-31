// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Block, StyleInfo } from '@gladoffice/docx-engine'
import { closeHistory } from '@tiptap/pm/history'
import { alignAttrIn, shownAlign } from '@gladoffice/docs-core/editor/direction'
import type { Op } from '@gladoffice/docs-core/ai/ops'
import { runUiOps } from '@gladoffice/docs-core/ai/ui-ops'
import { unitAttrs, type ParaUnits, type UnitScale } from '@gladoffice/docs-core/editor/para-units'
import { activeParaAttrs } from './style-actions'
import {
  lineSpacingAttrs,
  lineSpacingFromAttrs,
  type LineSpacingState,
} from './components/paragraph-line-spacing'
import {
  firstLineFromSpecial,
  specialFromFirstLine,
  type SpecialState,
} from './components/paragraph-special-indent'

export type AlignValue = 'left' | 'center' | 'right' | 'justify'
export const FLAG_KEYS = [
  'widowControl',
  'keepNext',
  'keepLines',
  'suppressLineNumbers',
  'pageBreakBefore',
  'contextualSpacing',
] as const
export type FlagKey = (typeof FLAG_KEYS)[number]
function resolvedFlag(
  attrs: Record<string, unknown>,
  key: FlagKey,
  style: StyleInfo | undefined,
): boolean {
  const direct = attrs[key]
  if (typeof direct === 'boolean' && (key !== 'pageBreakBefore' || direct)) return direct
  const inherited = style?.display?.[key]
  return typeof inherited === 'boolean' ? inherited : key === 'widowControl'
}
export function outlineLevelOf(editor: Editor): { level: number; editable: boolean } {
  if (!editor.schema.nodes.docHeading || editor.isActive('docListItem'))
    return { level: 0, editable: false }
  if (!editor.isActive('docHeading')) return { level: 0, editable: true }
  const attrs = editor.getAttributes('docHeading')
  return {
    level: Math.min(Math.max(Number(attrs.level) || 1, 1), 9),
    editable: attrs.outlineOnly === true,
  }
}
export interface ParagraphDraft {
  align: AlignValue
  outline: number
  line: LineSpacingState
  indentLeft: number
  indentRight: number
  special: SpecialState
  /** in `spaceUnits` (pt, or lines: docs-format-dialogs-ui.md, Indents in characters, spacing in lines) */
  spaceBefore: number
  spaceAfter: number
  spaceUnits: Record<'spaceBefore' | 'spaceAfter', 'pt' | 'line'>
  /** indent fields in characters (the field shows `ch`); absent = the length field */
  chars: Partial<Record<'indentLeft' | 'indentRight' | 'special', number>>
  flags: Record<FlagKey, boolean>
}
export type ParagraphField =
  Exclude<keyof ParagraphDraft, 'flags' | 'spaceUnits' | 'chars'> | FlagKey

/** the sides the file has in characters or lines, each with its twips there */
function fileUnits({ format }: Block): ParaUnits {
  const { charIndents: chars, linesInForce: lines } = format ?? {}
  const first = format?.indentFirstLine ?? 0
  const left = format?.indentLeft ?? 0
  const side = (hundredths: number | undefined, twips = 0) =>
    hundredths ? ([hundredths, twips] as [number, number]) : undefined
  return {
    // w:leftChars leaves a hanging indent out, the field has it in
    left: side(
      first < 0 && chars?.left ? Math.round((chars.left * left) / (left + first)) : chars?.left,
      left,
    ),
    right: side(chars?.right, format?.indentRight),
    firstLine: side(chars?.firstLine, first),
    hanging: side(chars?.hanging, -first),
    before: side(lines?.before, format?.spaceBefore),
    after: side(lines?.after, format?.spaceAfter),
  }
}

/** the indent fields the paragraph holds in characters */
function charsDraft(attrs: Record<string, unknown>, units: ParaUnits): ParagraphDraft['chars'] {
  const first = Number(attrs.indentFirstLine) || 0
  const out: ParagraphDraft['chars'] = {}
  if (units.left && units.left[1] === Number(attrs.indentLeft)) out.indentLeft = units.left[0] / 100
  if (units.right && units.right[1] === Number(attrs.indentRight))
    out.indentRight = units.right[0] / 100
  if (units.firstLine && units.firstLine[1] === first) out.special = units.firstLine[0] / 100
  if (units.hanging && units.hanging[1] === -first) out.special = units.hanging[0] / 100
  return out
}

/** a spacing side the paragraph holds in lines, as the field shows it */
function spaceDraft(
  attrs: Record<string, unknown>,
  units: ParaUnits,
  key: 'spaceBefore' | 'spaceAfter',
) {
  const side = units[key === 'spaceBefore' ? 'before' : 'after']
  return side && side[1] === Number(attrs[key])
    ? { value: side[0] / 100, unit: 'line' as const }
    : { value: (Number(attrs[key]) || 0) / 20, unit: 'pt' as const }
}
/** `blocks` are the file's, for the units it has; not for a header's or note's editor. */
export function paragraphDraft(
  editor: Editor,
  styles?: Map<string, StyleInfo>,
  blocks?: Block[],
): ParagraphDraft {
  const attrs = activeParaAttrs(editor)
  const block = blocks?.find(({ docxIndex }) => docxIndex === attrs.docxIndex)
  const units: ParaUnits = { ...(block && fileUnits(block)), ...(attrs.paraUnits as ParaUnits) }
  const before = spaceDraft(attrs, units, 'spaceBefore')
  const after = spaceDraft(attrs, units, 'spaceAfter')
  const style =
    (typeof attrs.styleId === 'string' && styles?.get(attrs.styleId)) ||
    (styles && [...styles.values()].find((item) => item.type === 'paragraph' && item.isDefault)) ||
    undefined
  return {
    align: shownAlign(styles, attrs, editor.state.selection.$from) as AlignValue,
    outline: outlineLevelOf(editor).level,
    line: lineSpacingFromAttrs(attrs),
    indentLeft: Number(attrs.indentLeft) || 0,
    indentRight: Number(attrs.indentRight) || 0,
    special: specialFromFirstLine(attrs.indentFirstLine),
    spaceBefore: before.value,
    spaceAfter: after.value,
    spaceUnits: { spaceBefore: before.unit, spaceAfter: after.unit },
    chars: charsDraft(attrs, units),
    flags: Object.fromEntries(
      FLAG_KEYS.map((key) => [key, resolvedFlag(attrs, key, style)]),
    ) as Record<FlagKey, boolean>,
  }
}
export function applyParagraphDraft(
  editor: Editor,
  draft: ParagraphDraft,
  touched: ReadonlySet<ParagraphField>,
  scale?: UnitScale,
): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false
  // The draft shows the active paragraph; only the fields the user touched apply to
  // every selected paragraph. An explicit zero stays zero (it overrides the style).
  const changed = (key: ParagraphField) => touched.has(key)
  const attrs: Record<string, unknown> = {}
  if (changed('line')) Object.assign(attrs, lineSpacingAttrs(draft.line))
  const lengths: Parameters<typeof unitAttrs>[1] = {}
  const hundredths = (value: number) => Math.round(value * 100)
  for (const key of ['indentLeft', 'indentRight'] as const) {
    if (!changed(key)) continue
    const chars = draft.chars[key]
    lengths[key] = chars === undefined ? undefined : { chars: hundredths(chars) }
    if (chars === undefined) attrs[key] = draft[key]
  }
  if (changed('special')) {
    const chars = draft.chars.special
    const inChars = chars !== undefined && draft.special.special !== 'none'
    lengths.indentFirstLine = inChars
      ? { chars: hundredths(draft.special.special === 'hanging' ? -chars : chars) }
      : undefined
    if (!inChars) attrs.indentFirstLine = firstLineFromSpecial(draft.special)
  }
  for (const key of ['spaceBefore', 'spaceAfter'] as const) {
    if (!changed(key)) continue
    const inLines = draft.spaceUnits[key] === 'line'
    lengths[key] = inLines ? { lines: hundredths(draft[key]) } : undefined
    if (!inLines) attrs[key] = Math.round(draft[key] * 20)
  }
  for (const key of FLAG_KEYS) if (changed(key)) attrs[key] = draft.flags[key]
  const targets = new Map<number, { pos: number; attrs: Record<string, unknown>; image: boolean }>()
  for (const range of editor.state.selection.ranges) {
    editor.state.doc.nodesBetween(range.$from.pos, range.$to.pos, (node, pos) => {
      if (['docParagraph', 'docHeading', 'docListItem'].includes(node.type.name)) {
        targets.set(pos, { pos, attrs: node.attrs, image: false })
        return false
      }
      if (node.type.name === 'docProtected' && node.attrs.blockType === 'image')
        targets.set(pos, { pos, attrs: node.attrs, image: true })
      return true
    })
  }
  const ops: Op[] = []
  for (const target of targets.values()) {
    const range = { from: target.pos + (target.image ? 0 : 1), to: target.pos + 1 }
    const units =
      target.image || !Object.keys(lengths).length
        ? {}
        : unitAttrs(editor.state.doc.nodeAt(target.pos)!, lengths, scale)
    const own = changed('align')
      ? {
          ...attrs,
          ...units,
          align: alignAttrIn(editor, target.pos, draft.align),
        }
      : { ...attrs, ...units }
    if (Object.keys(own).length)
      ops.push({ op: 'setParagraphAttrs', target: { range }, attrs: own })
    if (!target.image && changed('outline'))
      ops.push({ op: 'setOutlineLevel', target: { range }, level: draft.outline })
  }
  if (!ops.length) return false
  editor.view.dispatch(closeHistory(editor.state.tr))
  const applied = runUiOps(editor, ops, { focus: false })
  editor.view.dispatch(closeHistory(editor.state.tr))
  return applied
}
