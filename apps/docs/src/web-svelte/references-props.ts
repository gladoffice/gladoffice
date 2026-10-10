// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: framework-free contracts for the Svelte References ribbon.
import type { Editor } from '@tiptap/core'
import type { Block, SourceInfo } from '@gladoffice/docx-engine'
import type { Lang } from '@gladoffice/i18n'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'

export interface ReferencesProps {
  editor: Editor
  /** References fields require the main document schema; subeditor targets are unsupported. */
  activeEditor?: Editor | null
  hasDoc: boolean
  blocks: Block[]
  dropdown: string | null
  setDropdown(updater: (previous: string | null) => string | null): void
  onInsertNote(kind: 'footnote' | 'endnote'): void
  sources: SourceInfo[]
  zoteroNoteFields?: boolean
  zoteroAvailable?: boolean
  onAddSource(source: SourceInfo): void
  headingPages?: () => number[] | null
  canEdit?: boolean
  readOnly?: boolean
  documentKey?: unknown
  onZoteroCommand?: DesktopApi['zoteroCommand']
  onAlert?: (message: string) => void
  lang: Lang
}
export const CAPTION_LABEL_KEYS = [
  'ribbonCaptionFigure',
  'ribbonCaptionTable',
  'ribbonCaptionEquation',
] as const
export const SOURCE_TYPES = [
  { key: 'Book', nameKey: 'ribbonSourceBook' },
  { key: 'JournalArticle', nameKey: 'ribbonSourceJournal' },
  { key: 'InternetSite', nameKey: 'ribbonSourceWebsite' },
  { key: 'Report', nameKey: 'ribbonSourceReport' },
  { key: 'Misc', nameKey: 'ribbonSourceMisc' },
] as const
