// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share captured context-menu contracts without React.
import type { Editor } from '@tiptap/core'
import type { FieldRange } from '@gladoffice/docs-core/editor/field-codes'
import type { TableDialogKind } from './table-dialog-values'

export interface ContextMenuState {
  x: number
  y: number
  /** src of the picture under the pointer, when the click landed on one */
  imageSrc?: string | null
  /** claim sequence of the right-click this menu answers (pairs it with Chromium's data) */
  seq?: number
  /** document position under the click (the caret for a keyboard-invoked menu) */
  pos?: number | null
  /** Chromium's misspelling under the pointer, relayed by the main process after the menu opened */
  spell?: { word: string; suggestions: string[] } | null
  /** hyperlink under the pointer as rendered (a TOC line counts: Word treats its entries as links) */
  link?: { href: string; toc?: boolean; tocTitle?: string } | null
}

export interface EditorContextMenuProps {
  editor: Editor
  canEdit?: boolean
  readOnly?: boolean
  /** Native hosts supply live capability; omitted only by legacy callers. */
  aiAvailable?: boolean
  documentKey?: unknown
  returnFocus?: HTMLElement | null
  menu: ContextMenuState
  onClose: () => void
  onFontDialog: () => void
  onParagraphDialog: () => void
  onLink: () => void
  onNewComment: () => void
  onViewImage: (src: string) => void
  onSaveImageAs: (src: string) => void
  /** A trusted dock preset ID (docs-core/ai/agent-presets). */
  onAiPreset: (presetId: string) => void
  /** List items: restart numbering / continue numbering (shown when the cursor is on a docListItem) */
  onRestartNumbering?: () => void
  onContinueNumbering?: () => void
  onSetNumberingValue?: () => void
  onAdjustListIndents?: () => void
  onChangeListLevel?: (ilvl: number) => void
  /** F9 update fields (shown when the cursor is on an inline field) */
  onUpdateFields?: () => void
  /** Edit Field…: open the field-code dialog for that field */
  onEditField?: (field: FieldRange) => void
  /** Open Hyperlink: browser for http(s), in-document jump for #bookmark */
  onOpenLink?: (href: string) => void
  /** Word's table dialogs (Split Cells… / Insert Cells… / Delete Cells… / Table Properties…) */
  onTableDialog?: (kind: TableDialogKind) => void
  /** section content width the AutoFit / Distribute commands fit the grid into */
  sectionContentWidthPx?: number
  /** re-mark existing text after the session dictionary or languages changed */
  onRespell?: () => void
}
