// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { StyleInfo } from '@gladoffice/docx-engine'
import { closeHistory } from '@tiptap/pm/history'
import { alignAttrFor, effectiveBidi } from '@gladoffice/docs-core/editor/direction'
import type { Op } from '@gladoffice/docs-core/ai/ops'
import { runUiOps } from '@gladoffice/docs-core/ai/ui-ops'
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
  spaceBefore: number
  spaceAfter: number
  flags: Record<FlagKey, boolean>
}
export type ParagraphField = Exclude<keyof ParagraphDraft, 'flags'> | FlagKey
export function paragraphDraft(editor: Editor, styles?: Map<string, StyleInfo>): ParagraphDraft {
  const attrs = activeParaAttrs(editor)
  const style =
    (typeof attrs.styleId === 'string' && styles?.get(attrs.styleId)) ||
    (styles && [...styles.values()].find((item) => item.type === 'paragraph' && item.isDefault)) ||
    undefined
  return {
    align: (attrs.align as AlignValue | null) ?? (effectiveBidi(attrs) ? 'right' : 'left'),
    outline: outlineLevelOf(editor).level,
    line: lineSpacingFromAttrs(attrs),
    indentLeft: Number(attrs.indentLeft) || 0,
    indentRight: Number(attrs.indentRight) || 0,
    special: specialFromFirstLine(attrs.indentFirstLine),
    spaceBefore: (Number(attrs.spaceBefore) || 0) / 20,
    spaceAfter: (Number(attrs.spaceAfter) || 0) / 20,
    flags: Object.fromEntries(
      FLAG_KEYS.map((key) => [key, resolvedFlag(attrs, key, style)]),
    ) as Record<FlagKey, boolean>,
  }
}
export function applyParagraphDraft(
  editor: Editor,
  draft: ParagraphDraft,
  touched: ReadonlySet<ParagraphField>,
): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false
  // The draft shows the active paragraph; only the fields the user touched apply to
  // every selected paragraph. An explicit zero stays zero (it overrides the style).
  const changed = (key: ParagraphField) => touched.has(key)
  const attrs: Record<string, unknown> = {}
  if (changed('line')) Object.assign(attrs, lineSpacingAttrs(draft.line))
  if (changed('indentLeft')) attrs.indentLeft = draft.indentLeft
  if (changed('indentRight')) attrs.indentRight = draft.indentRight
  if (changed('special')) attrs.indentFirstLine = firstLineFromSpecial(draft.special)
  if (changed('spaceBefore')) attrs.spaceBefore = Math.round(draft.spaceBefore * 20)
  if (changed('spaceAfter')) attrs.spaceAfter = Math.round(draft.spaceAfter * 20)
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
    const own = changed('align')
      ? {
          ...attrs,
          align: alignAttrFor(draft.align, target.image ? false : effectiveBidi(target.attrs)),
        }
      : attrs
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
