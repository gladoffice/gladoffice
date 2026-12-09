// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Lang } from '@gladoffice/i18n'
import type { HeaderFooter, HfImage, NoteInfo } from '@gladoffice/docx-engine'
import type { HfEditorHandle } from '@gladoffice/docs-core/editor/hf-editor'
import type { HfStripGeom } from '@gladoffice/docs-core/editor/hf-dom'
import type { Properties } from 'csstype'
import type { HfView } from './doc-state'
import type { FootnoteArea } from './last-page-footnotes'

export type HfValue = HeaderFooter
export interface HfEditingInfo {
  kind: 'header' | 'footer'
  section: number
  sectionCount: number
  variant: HfView
  linked: boolean | null
  headerDistTwips: number
  footerDistTwips: number
  titlePg: boolean
  evenOddHf: boolean
}
export type HfAction =
  | { type: 'edit'; kind: 'header' | 'footer' }
  | { type: 'remove'; kind: 'header' | 'footer' }
  | { type: 'goto'; kind: 'header' | 'footer' }
  | { type: 'close' }
  | { type: 'pageNumberHere' }
  | { type: 'numPages' }
  | { type: 'pageNumberFormat' }
  | { type: 'removePageNumbers' }
  | { type: 'pageNumber'; kind: 'header' | 'footer'; align: 'left' | 'center' | 'right' }
  | { type: 'field'; instr: 'DATE' | 'TIME' }
  | { type: 'picture' }
  | { type: 'linkToPrevious'; on: boolean }
  | { type: 'titlePg'; on: boolean }
  | { type: 'evenOddHf'; on: boolean }
  | { type: 'distance'; kind: 'header' | 'footer'; twips: number }
export interface HeaderFooterToolsProps {
  lang: Lang
  info: HfEditingInfo
  dropdown: string | null
  setDropdown: (update: (previous: string | null) => string | null) => void
  onAction: (action: HfAction) => void
  canEdit?: boolean
}
export interface HeaderFooterProps {
  lang: Lang
  kind: 'header' | 'footer'
  value: HfValue
  images?: HfImage[]
  readOnly?: boolean
  onCommit: (next: HfValue) => void
  linked?: boolean | null
  sectionLabel?: string | null
  editRequest?: number | null
  onEditingChange?: (editing: boolean, handle: HfEditorHandle | null) => void
  pageNo?: number | string
  pageTotal?: number
  style?: Properties<string | number>
  boxGeom?: HfStripGeom
  /** Stable document/section/variant token; changing it discards the previous draft. */
  ownerKey?: unknown
  /** this page's field results (STYLEREF; docs-layout-fields.md), display only */
  fieldText?: (instr: string) => string | null
  /** the Original markup view: tracked format changes drawn as rejected */
  original?: boolean
}
export interface PageNotesProps {
  lang: Lang
  kind: 'footnote' | 'endnote'
  notes: NoteInfo[]
  skipIds?: ReadonlySet<string>
  top?: number | null
  /** footnotes: the last page's area at its bottom margin line, entries in their own style */
  area?: FootnoteArea | null
  numberOf?: (note: NoteInfo, index: number) => number
  onEdit: (id: string) => void
  onDelete: (id: string) => void
  canEdit?: boolean
}
