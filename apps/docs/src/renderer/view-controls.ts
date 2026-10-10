// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share View controls with Svelte and inject window operations.
import type { DocsTabInfo } from '@gladoffice/docs-core/shared/ipc'
import type { ViewMode } from './doc-state'
export interface WindowCommands {
  openNew(): Promise<void>
  list(): Promise<DocsTabInfo[]>
  focus(id: string): Promise<void>
}
export interface ViewTabProps {
  hasDoc: boolean
  zoom: number
  onZoom: (zoom: number) => void
  onZoomFit: (mode: 'width' | 'page') => void
  onZoomDialog: () => void
  aiAvailable?: boolean
  /** Opens the shell's AI assistant dock with the current selection. */
  onToggleAi: () => void
  darkPage: boolean
  onDarkPage: (v: boolean) => void
  showRuler: boolean
  onShowRuler: (v: boolean) => void
  showNav: boolean
  onShowNav: (v: boolean) => void
  viewMode: ViewMode
  onViewMode: (mode: ViewMode) => void
  readMode: boolean
  onReadMode: (v: boolean) => void
  showGrid: boolean
  onShowGrid: (v: boolean) => void
  splitView: boolean
  onSplitView: (v: boolean) => void
  onPagePreview: () => void
}

/** Statistics calculated from document content and its paginated layout. */
export interface DocStats {
  pages: number
  words: number
  asianChars: number
  nonAsianWords: number
  charsNoSpace: number
  charsWithSpace: number
  paragraphs: number
  lines: number
}
