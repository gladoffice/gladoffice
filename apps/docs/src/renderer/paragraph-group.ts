// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Block, CustomNumberingLevel } from '@gladoffice/docx-engine'
import type { Lang } from '@gladoffice/i18n'
import { effectiveBidi, selectionHasBidi } from '@gladoffice/docs-core/editor/direction'
import { runUiOps } from '@gladoffice/docs-core/ai/ui-ops'
import { activeParaAttrs } from './style-actions'
import { rememberListPreset, type ListPresetKind } from './list-presets'
import type { ListDialogKind } from './list-dialog-model'

export interface ParagraphGroupProps {
  editor: Editor
  lang: Lang
  hasDoc: boolean
  canEdit?: boolean
  documentKey?: unknown
  dropdown: string | null
  setDropdown: (updater: (previous: string | null) => string | null) => void
  blocks: Block[]
  allocateNumId?: (kind: 'bullet' | 'ordered') => string | null
  createListDef?: (levels: CustomNumberingLevel[]) => string | null
  onListDialog?: (kind: ListDialogKind, returnFocus?: HTMLElement | null) => void
  documentListPresets?: Record<ListPresetKind, CustomNumberingLevel[][]>
  recentListPresets?: Record<ListPresetKind, CustomNumberingLevel[][]>
  onParagraphDialog?: (returnFocus?: HTMLElement | null) => void
  showMarks: boolean
  onShowMarks: (visible: boolean) => void
}

export const LINE_SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3]
export const PARAGRAPH_MENUS = [
  'bulletLib',
  'numberLib',
  'multiLib',
  'spacing',
  'shading',
  'borders',
] as const
export type ParagraphMenu = (typeof PARAGRAPH_MENUS)[number]
export function isParagraphMenu(value: string | null): value is ParagraphMenu {
  return PARAGRAPH_MENUS.includes(value as ParagraphMenu)
}
export function paragraphGroupState(editor: Editor, target: Editor) {
  const attrs = target.isDestroyed ? {} : activeParaAttrs(target)
  const bidi = effectiveBidi(attrs)
  const styles = editor.storage.listNumbering?.styles
  return {
    align:
      attrs.align ??
      styles?.get(String(attrs.styleId))?.display?.align ??
      (bidi ? 'right' : 'left'),
    bidi,
    selectionBidi: !target.isDestroyed && selectionHasBidi(target),
    listBullet: !editor.isDestroyed && editor.isActive('docListItem', { kind: 'bullet' }),
    listOrdered: !editor.isDestroyed && editor.isActive('docListItem', { kind: 'ordered' }),
    level: editor.isDestroyed ? 0 : Number(editor.getAttributes('docListItem').ilvl) || 0,
    lineSpacing: typeof attrs.lineSpacing === 'number' ? attrs.lineSpacing : null,
    spaceBefore: Number(attrs.spaceBefore) || 0,
    spaceAfter: Number(attrs.spaceAfter) || 0,
    shadingFill: typeof attrs.shadingFill === 'string' ? attrs.shadingFill : null,
    borders: attrs.borders ?? null,
  }
}

/** Preserve the existing paragraph operation for body, table-cell and sub-editor selections. */
export function applyParagraphAttrs(editor: Editor, attrs: Record<string, unknown>): void {
  runUiOps(editor, [{ op: 'setParagraphAttrs', target: { scope: 'selection' }, attrs }])
}

/** Keep list definitions and recent choices in their existing owners. */
export function paragraphListActions(props: () => ParagraphGroupProps, valid: () => boolean) {
  const chain = () => props().editor.chain().focus()
  const capture = () => {
    const { editor, documentKey } = props()
    const { doc, selection } = editor.state
    return () =>
      valid() &&
      props().editor === editor &&
      props().documentKey === documentKey &&
      editor.state.doc === doc &&
      editor.state.selection.eq(selection)
  }
  return {
    toggle(kind: 'bullet' | 'ordered') {
      if (!valid()) return
      const current = capture()
      const context = props(),
        editor = context.editor
      if (editor.isActive('docListItem', { kind })) {
        chain().setNode('docParagraph').run()
        return
      }
      const existing = context.blocks.find((b) => b.type === 'listItem' && b.list?.kind === kind)
      const numId =
        (existing?.type === 'listItem' ? existing.list?.numId : null) ??
        context.allocateNumId?.(kind) ??
        null
      if (current()) chain().setNode('docListItem', { kind, numId, ilvl: 0 }).run()
    },
    clear() {
      if (valid() && props().editor.isActive('docListItem')) chain().setNode('docParagraph').run()
    },
    preset(levels: CustomNumberingLevel[], recentKind: ListPresetKind) {
      if (!valid()) return
      const current = capture()
      const numId = props().createListDef?.(levels) ?? null
      if (!numId || !current()) return
      rememberListPreset(recentKind, levels)
      const editor = props().editor
      const ilvl = editor.isActive('docListItem')
        ? Number(editor.getAttributes('docListItem').ilvl) || 0
        : 0
      chain()
        .setNode('docListItem', {
          kind: levels[0]?.numFmt === 'bullet' ? 'bullet' : 'ordered',
          numId,
          ilvl,
        })
        .run()
    },
    level(ilvl: number) {
      if (valid() && props().editor.isActive('docListItem'))
        chain().updateAttributes('docListItem', { ilvl }).run()
    },
  }
}
