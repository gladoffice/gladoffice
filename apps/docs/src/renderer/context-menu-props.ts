// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'
import type { FieldRange } from '@gladoffice/docs-core/editor/field-codes'
import type { TableDialogKind } from './table-dialog-values'
import type { SpellTarget } from './desktop-spelling'

export interface ContextMenuState {
  x: number
  y: number
  /** position of the table in a table cell under the pointer; -1 for one inside such a table */
  nestedTable?: number
  /** src of the picture under the pointer, when the click landed on one */
  imageSrc?: string | null
  /** which opening this menu answers: a new right-click or menu key starts a new session */
  seq?: number
  /** document position under the click (the caret for a keyboard-invoked menu) */
  pos?: number | null
  /** opened by Shift+F10 or the Menu key: only then does its first entry show the focus ring */
  keyboard?: boolean
  /** hyperlink under the pointer as rendered (a TOC line counts: Word treats its entries as links) */
  link?: { href: string; toc?: boolean; tocTitle?: string } | null
  /**
   * the editor's state at the right-click: a menu whose code arrives later acts only while
   * the document and selection are still these (the state at its mount without it)
   */
  state?: EditorState
  /** the misspelled word under the click, in the desktop app (desktop-spelling.ts) */
  spell?: SpellTarget | null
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
  onRemoveBackground: () => void
  onEditPicture: () => void
  /** Edit picture in a new tab (docs/spec/image-editor.md, Linked tab); hidden without it */
  onEditPictureInTab?: () => void
  /** Edit in the SVG Vector editor (docs-insert-ui.md, SVG pictures); shown on SVG pictures only */
  onEditSvgInTab?: () => void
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
}
