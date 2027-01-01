// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Lang } from '@gladoffice/i18n'
import type { DocsCommandRegistry } from '@gladoffice/docs-core/commands'
import type { InkTool } from '@gladoffice/docs-core/editor/ink'
import type { RevisionDisplayMode } from '@gladoffice/docs-core/editor/revision-view'
import type { PickImageResult } from '@gladoffice/docs-core/shared/ipc'
import type {
  Block,
  CustomNumberingLevel,
  DocDefaults,
  HeaderFooter,
  SectionSettings,
  SourceInfo,
  StyleInfo,
  StyleUpsert,
  ThemeColors,
  ThemeFonts,
} from '@gladoffice/docx-engine'
import type { RibbonFormatState } from './components/ribbon-format-state'
import type { ListPresetKind } from './list-presets'
import type { ListDialogKind } from './list-dialog-model'
import type { TableDialogKind, TablePropertiesTab } from './table-dialog-values'
import type { HfAction, HfEditingInfo } from './header-footer-ui'
import type { InkPenSettings } from './ink-controls'
import type { handleRevision } from './settle-command'
import type { ViewMode } from './doc-state'
import type { WindowCommands } from './view-controls'

export interface RibbonActions {
  removeBackground(): void
  editPicture(): void
  /** Edit picture in a new tab; absent where the host has no linked tabs */
  editPictureInTab?(): void
  /** Edit in the SVG Vector editor; absent without linked tabs or with the SVG switch off */
  editSvgInTab?(): void
  stepFontSize(direction: 1 | -1): void
  nudgeFontSize(direction: 1 | -1): void
}
export interface RibbonSlotHosts {
  quickActions: HTMLElement
  trailingActions: HTMLElement
}

export interface ReviewControlsProps {
  /** A trusted dock preset ID (docs-core/ai/agent-presets). */
  onAiPreset: (presetId: string) => void
  commentCount: number
  /** unresolved root comments; 0 disables the AI resolve-comments action */
  openCommentCount: number
  resolvedCommentCount: number
  onShowComments: () => void
  /** create a comment on the current selection (disabled when selection is empty) */
  canComment: boolean
  onNewComment: () => void
  /** the caret sits in a comment anchor: Delete ▾ › Delete acts on that thread */
  commentAtCaret: boolean
  onDeleteComment: () => void
  onDeleteAllComments: (resolvedOnly: boolean) => void
  onGotoComment: (dir: 1 | -1) => void
  trackChanges: boolean
  onTrackChanges: (on: boolean) => void
  /** native check-as-you-type spellcheck (red squiggle) */
  spellcheck: boolean
  onSpellcheck: (on: boolean) => void
  revisionDisplay: RevisionDisplayMode
  onRevisionDisplay: (mode: RevisionDisplayMode) => void
  revisionCount: number
  /** the changes Accept All and Reject All settle beside those, by place */
  revisionsElsewhere: [place: string, count: number][]
  /** `handle`: the code, which the Review tab brings */
  onAcceptRevision: (all: boolean, handle: typeof handleRevision) => void
  onRejectRevision: (all: boolean, handle: typeof handleRevision) => void
  onGotoRevision: (dir: 1 | -1) => void
  /** an editing restriction or write lock makes the body read-only */
  isProtected: boolean
  /** comments restriction: adding comments stays allowed although the body is read-only */
  commentsAllowed: boolean
  /** trackedChanges restriction: the recorder is forced on (toggle and accept/reject disabled) */
  trackChangesForced: boolean
  /** any protection is configured (highlights the Protect Document button) */
  protectActive: boolean
  onProtectDoc: () => void
  onCompare: () => void
  onAccessibility: () => void
}

export interface RibbonProps extends ReviewControlsProps {
  lang: Lang
  /** Only the active editor claims application-level ribbon shortcuts. */
  active?: boolean
  aiAvailable?: boolean
  onActionsChange?: (actions: RibbonActions | null) => void
  onSlotHosts?: (hosts: RibbonSlotHosts | null) => void
  /** Omit to let this ribbon own dropdown state. */
  dropdown?: string | null
  onDropdownChange?: (value: string | null) => void
  pickImage: () => Promise<PickImageResult | null>
  windowCommands: WindowCommands
  onError?: (error: unknown) => void
  /** Ribbon messages (an empty index, missing headings) for the status line */
  onAlert?: (message: string) => void

  editor: Editor
  /** shallow-stable snapshot of every editor-state read shown in the ribbon (memo invalidation key) */
  formatState: RibbonFormatState
  hasDoc: boolean
  documentKey?: unknown
  blocks: Block[]
  /** Fallback when a new list can't reuse a numId (adopt a document definition / create one) */
  allocateNumId?: (kind: 'bullet' | 'ordered') => string | null
  /** New list definitions with custom levels (bullet library / numbering library / multilevel list) */
  createListDef?: (levels: CustomNumberingLevel[]) => string | null
  /** the host owns the list dialogs (define bullet / number / multilevel, numbering value, indents) */
  onListDialog?: (kind: ListDialogKind, returnFocus?: HTMLElement | null) => void
  /** formats already used in the document, for the "Document …" gallery sections */
  documentListPresets?: Record<ListPresetKind, CustomNumberingLevel[][]>
  /** recently picked presets (localStorage), refreshed by the host after each pick */
  recentListPresets?: Record<ListPresetKind, CustomNumberingLevel[][]>
  /** document character styles, from ParsedDoc.styles (type === 'character') */
  styles?: Map<string, StyleInfo>
  /** adds a missing built-in style's definition before the gallery applies it */
  onUpsertStyle?: (up: StyleUpsert) => string | null
  /** style definitions changed since the document was opened (the style menu's dialog) */
  pendingStyles?: Readonly<Record<string, StyleUpsert>>
  /** document-wide text defaults from styles.xml */
  docDefaults?: DocDefaults
  /** Open the paragraph dialog (line-spacing rule / exact value entry lives there) */
  onParagraphDialog?: (returnFocus?: HTMLElement | null) => void
  /** Paste ▸ Set Default Paste…: the host's preferences dialog holds the default paste mode */
  onPasteDefaults?: () => void
  /** Word's table dialogs live in App so the right-click menu and the Table menu share them */
  onTableDialog?: (
    kind: TableDialogKind,
    tab?: TablePropertiesTab,
    returnFocus?: HTMLElement,
  ) => void
  /** screen-only dashed gridlines on borderless tables (Table Design ▸ View Gridlines) */
  tableGridlines?: boolean
  onToggleTableGridlines?: () => void
  /** Home ▸ Editing: open the Find panel on its Find / Replace tab */
  onFind?: () => void
  onReplace?: () => void
  onOpen: () => void
  onSave: () => void
  onSaveAs: () => void
  documentCommands?: DocsCommandRegistry
  section: SectionSettings | null
  onSection: (next: SectionSettings) => void
  /** Multi-section documents: index of the cursor's section (0-based); null for single-section */
  activeSection: number | null
  onInsertSectionBreak: (type: 'nextPage' | 'continuous' | 'evenPage' | 'oddPage') => void
  /** paper size for every section (More Paper Sizes… > Whole document); portrait dimensions */
  onPaperSizeAll: (
    portraitW: number,
    portraitH: number,
    orientation: SectionSettings['orientation'],
  ) => void
  mirrorMargins: boolean
  onMirrorMargins: (on: boolean) => void
  pageColor: string | null
  onPageColor: (hex: string | null) => void
  /** Design → Watermark / Themes */
  watermark: string | null
  onWatermark: (text: string | null) => void
  themeFonts: ThemeFonts | null
  onThemeFonts: (fonts: ThemeFonts) => void
  themeColors: ThemeColors | null
  onThemeColors: (colors: ThemeColors) => void
  onTheme: (fonts: ThemeFonts, colors: ThemeColors) => void
  /** Themes › Import DESIGN.md… (docs/spec/stylepick.md 8.1): the file's text */
  onImportDesignMd: (markdown: string) => void
  /** Draw → pen / highlighter / eraser */
  inkTool: InkTool
  onInkTool: (tool: InkTool) => void
  inkPen: InkPenSettings
  onInkPen: (settings: InkPenSettings) => void
  inkHighlighter: InkPenSettings
  onInkHighlighter: (settings: InkPenSettings) => void
  inkCount: number
  onInkClearAll: () => void
  /** References → footnotes / endnotes / citations */
  onInsertNote: (kind: 'footnote' | 'endnote') => void
  sources: SourceInfo[]
  onAddSource: (source: SourceInfo) => void
  /** TOC page-number backfill: docHeadings in document order → real page numbers (null when not computable) */
  headingPages?: () => number[] | null
  zoom: number
  onZoom: (zoom: number) => void
  /** compute zoom from the current window size (Word: page width / whole page) */
  onZoomFit: (mode: 'width' | 'page') => void
  onZoomDialog: () => void
  darkPage: boolean
  onDarkPage: (v: boolean) => void
  /** external request (e.g. native menu Page Setup) to switch to a specific tab */
  tabRequest?: { tab: string; nonce: number } | null
  /** a copy drawn off screen for command search (ribbon-drawer.ts): full height, no own keys */
  drawOnly?: boolean
  header: HeaderFooter | null
  onPageNumFormat: () => void
  onInsertField: (instr: string) => void
  footer: HeaderFooter | null
  /** a header/footer strip is being edited: the contextual Header & Footer tab shows */
  hfEditing: HfEditingInfo | null
  onHfAction: (action: HfAction) => void
  showMarks: boolean
  onShowMarks: (v: boolean) => void
  showRuler: boolean
  onShowRuler: (v: boolean) => void
  showNav: boolean
  onShowNav: (v: boolean) => void
  /** Home > Styles > Styles Pane (Word for Mac) */
  showStylesPane?: boolean
  onShowStylesPane?: (v: boolean) => void
  /** current document path (View → New Window opens it in another window) */
  filePath: string | null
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
