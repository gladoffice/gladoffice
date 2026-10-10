// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding; AI controls marked for the web edition.
import type { Editor } from '@tiptap/core'
import type { HeaderFooter } from '@gladoffice/docx-engine'
export {
  applyParagraphStyle,
  applyParagraphStyleId,
  applyGalleryStyle,
  activeParaAttrs,
  shedMajorityDirectFormatting,
} from '../style-actions'

export {
  BookmarkModal,
  ChartInsertModal,
  CrossRefModal,
  InsertTab,
  LinkInsertModal,
  TableInsertModal,
} from './ribbon-insert-tab'
export { DesignTab } from './ribbon-design-tab'
export { LayoutTab } from './ribbon-layout-tab'
export { ReferencesTab } from './ribbon-references-tab'

/** icon size for the big icon-over-label ribbon buttons (slides ribbon parity) */
export const BIG = 28

/* ---------- shared helpers ---------- */

export type SetDropdown = (updater: (prev: string | null) => string | null) => void

export const toggleDropdown = (setDropdown: SetDropdown, key: string) =>
  setDropdown((prev) => (prev === key ? null : key))

export { toggleParaSpace, setParaAttrs, clearParagraphFormatting } from '../paragraph-actions'

export interface TabProps {
  editor: Editor
  hasDoc: boolean
  dropdown: string | null
  setDropdown: SetDropdown
}

/* ================= Insert ================= */

/* insert commands shared by the ribbon and the native application menu */

export * from '../insert-actions'

export interface InsertTabProps extends TabProps {
  header: HeaderFooter | null
  onHeader: (next: HeaderFooter) => void
  footer: HeaderFooter | null
  onFooter: (next: HeaderFooter) => void
  /** Open the "Page Number Format" dialog (number format / start-at, writes sectPr w:pgNumType) */
  onPageNumFormat: () => void
  /** Insert an inline field (DATE/TIME/PAGE/NUMPAGES/FILENAME) */
  onInsertField: (instr: string) => void
  /** Header/Footer ▾ Edit: open the strip editor (the Different-page toggles live on the contextual tab) */
  onHfEdit: (kind: 'header' | 'footer') => void
  /** a selection (or a caret in a word) to anchor a new comment on, as in the Review tab */
  canComment: boolean
  onNewComment: () => void
  /** the Review-tab gate pair: commenting survives the comments-only restriction */
  isProtected: boolean
  commentsAllowed: boolean
  /** a new table activates Table Design (Word); an existing one only shows the tabs */
  onTableInserted: () => void
}

export { AI_REWRITE_ACK_KEY } from '../../web-svelte/review-props'
export type { RevisionDisplayMode } from '@gladoffice/docs-core/editor/revision-view'
export { ReviewTab } from './ReviewTab'

/* ================= View ================= */

/** document rendering modes: Print Layout / Web Layout / Outline */
export type { ViewMode } from '../doc-state'

export { ViewTab } from './ViewTab'
export { DrawTab } from './DrawTab'
export type { InkPenSettings } from '../ink-controls'
