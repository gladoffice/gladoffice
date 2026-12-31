// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type { DocsCommand } from '@gladoffice/docs-core/commands'
import { clearFormatting } from '@gladoffice/docs-core/editor/caret-marks'
import {
  activeBidi,
  setParagraphDirection,
  setSelectionAlign,
  shownAlign,
} from '@gladoffice/docs-core/editor/direction'
import { stepParagraphIndent } from '@gladoffice/docs-core/editor/indent'

interface HomeCommandContext {
  editor: Editor
  /** Explicit target: the body, header/footer or focused text-box editor. */
  target(): Editor
  hasDocument(): boolean
  find?: () => void
  replace?: () => void
  stylesVisible(): boolean
  showStyles?: (visible: boolean) => void
  marksVisible(): boolean
  showMarks(visible: boolean): void
}

/** Shared Home actions; adapters own selection routing and panel state. */
export function homeCommandDefinitions(context: HomeCommandContext): DocsCommand[] {
  const target = context.target
  const hasDocument = () =>
    context.hasDocument() && !context.editor.isDestroyed && !target().isDestroyed
  const canEdit = () => hasDocument() && context.editor.isEditable && target().isEditable
  const canEditBody = () => canEdit() && target() === context.editor
  const active = (mark: string) => hasDocument() && target().isActive(mark)
  const vertical = (kind: string) =>
    hasDocument() && target().getAttributes('docTextStyle').vertAlign === kind
  return [
    ...(
      [
        ['bold', 'ribbonBoldTip', 'KeyB'],
        ['italic', 'ribbonItalicTip', 'KeyI'],
        ['underline', 'ribbonUnderlineTip', 'KeyU'],
        ['strike', 'ribbonStrikethrough', null],
      ] as const
    ).map(([id, labelKey, code]): DocsCommand => ({
      id,
      labelKey,
      enabled: canEdit,
      checked: () => active(id),
      shortcuts: code ? [{ code, modifier: 'mod' }] : undefined,
      run: () => target().chain().focus().toggleMark(id).run(),
    })),
    ...(['subscript', 'superscript'] as const).map((id): DocsCommand => ({
      id,
      labelKey: id === 'subscript' ? 'ribbonSubscript' : 'ribbonSuperscript',
      enabled: canEdit,
      checked: () => vertical(id),
      run: () =>
        target()
          .chain()
          .focus()
          .setMark('docTextStyle', { vertAlign: vertical(id) ? null : id })
          .run(),
    })),
    {
      id: 'clear-formatting',
      labelKey: 'ribbonClearFormatting',
      enabled: canEdit,
      run: () => clearFormatting(target()),
    },
    ...(
      [
        ['left', 'ribbonAlignLeftTip'],
        ['center', 'ribbonAlignCenterTip'],
        ['right', 'ribbonAlignRightTip'],
        ['justify', 'ribbonJustifyTip'],
      ] as const
    ).map(([align, labelKey]): DocsCommand => ({
      id: `align-${align}`,
      labelKey,
      enabled: canEdit,
      checked: () => {
        if (!hasDocument()) return false
        const editor = target()
        const name = ['docHeading', 'docListItem', 'docParagraph'].find((node) =>
          editor.isActive(node),
        )
        const shown = name
          ? shownAlign(
              context.editor.storage.listNumbering?.styles,
              editor.getAttributes(name),
              editor.state.selection.$from,
            )
          : (editor.getAttributes('docProtected').imageAlign ?? 'left')
        return shown === align
      },
      run: () => setSelectionAlign(target(), align),
    })),
    ...(['ltr', 'rtl'] as const).map((dir): DocsCommand => ({
      id: `direction-${dir}`,
      labelKey: dir === 'ltr' ? 'ribbonDirLtrTip' : 'ribbonDirRtlTip',
      enabled: canEditBody,
      checked: () => hasDocument() && activeBidi(target()) === (dir === 'rtl'),
      run: () => setParagraphDirection(target(), dir),
    })),
    ...(
      [
        ['decrease', -1],
        ['increase', 1],
      ] as const
    ).map(([name, delta]): DocsCommand => ({
      id: `indent-${name}`,
      labelKey: delta === 1 ? 'ribbonIncreaseIndent' : 'ribbonDecreaseIndent',
      enabled: canEditBody,
      run: () => stepParagraphIndent(target(), delta),
    })),
    {
      id: 'show-marks',
      labelKey: 'ribbonShowMarks',
      enabled: hasDocument,
      checked: context.marksVisible,
      run: () => context.showMarks(!context.marksVisible()),
    },
    {
      id: 'styles-pane',
      labelKey: 'ribbonStylesPane',
      enabled: () => hasDocument() && !!context.showStyles,
      checked: context.stylesVisible,
      run: () => context.showStyles?.(!context.stylesVisible()),
    },
    {
      id: 'find',
      labelKey: 'ribbonFind',
      enabled: () => hasDocument() && !!context.find,
      run: context.find ?? (() => false),
    },
    {
      id: 'replace',
      labelKey: 'ribbonReplace',
      enabled: () => canEdit() && !!context.replace,
      run: context.replace ?? (() => false),
    },
    {
      id: 'select-all',
      labelKey: 'ribbonSelectAll',
      enabled: hasDocument,
      run: () => target().chain().focus().selectAll().run(),
    },
  ]
}
