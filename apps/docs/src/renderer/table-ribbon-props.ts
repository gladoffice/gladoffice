// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type { StyleInfo } from '@gladoffice/docx-engine'
import type { TableDialogKind, TablePropertiesTab } from './table-dialog-values'

export interface TableTabProps {
  editor: Editor
  canEdit: boolean
  documentKey: unknown
  dropdown: string | null
  setDropdown: (update: (previous: string | null) => string | null) => void
}
export interface TableDesignProps extends TableTabProps {
  styles?: Map<string, StyleInfo>
}
export interface TableLayoutProps extends TableTabProps {
  sectionContentWidthPx: number
  maxRowHeightTwips: number
  tableGridlines: boolean
  onToggleTableGridlines: () => void
  onTableDialog?: (
    kind: TableDialogKind,
    tab?: TablePropertiesTab,
    returnFocus?: HTMLElement,
  ) => void
}
