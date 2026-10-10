// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: port the complete Docs document lifecycle to native Svelte runes and injected hosts.
import { untrack } from 'svelte'
import { Editor, type JSONContent } from '@tiptap/core'
import { MarkdownMetadata } from './markdown-metadata'
import { MarkdownKeymap } from './markdown-keymap'
import type { OfficeFile } from '@gladoffice/platform'
import {
  captureDocumentSaveSnapshot,
  documentSaveSnapshotsEqual,
  savedBytesEqual,
  type DocumentSaveSnapshot,
  type DocumentSaveReceipt,
  type DocumentDraftSnapshot,
} from './document-save-snapshot'
export type { DocumentSaveReceipt } from './document-save-snapshot'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import type { Lang } from '@gladoffice/i18n'
import type { DocsWebHost } from '../web/host'
import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
import { createZoomWheelClassifier } from '../../../../packages/ui/src/wheel-zoom'
import {
  createDocumentTheme,
  createDocumentAutoSavePreference,
  createDocumentAiPanelPreference,
} from './document-preferences.svelte'
import { applyParagraphStyle } from './style-actions'
import { setParaAttrs, clearParagraphFormatting } from './paragraph-actions'
import { insertPageBreakAt } from './insert-actions'
import { AI_REWRITE_ACK_KEY } from '../web-svelte/review-props'
const AI_REVISION_AUTHOR = 'AI Assistant'
type SetStateAction<T> = T | ((previous: T) => T)
type CSSProperties = Record<string, string | number | undefined>
type DocumentMouseEvent = MouseEvent
import { fetchDocBytes } from './doc-bytes'
import { createDocumentCommands } from './document-commands'
import type { PaginationContext } from './pagination-controller'
import { measureNoteHeightDom } from './note-dom'
import { bindDocsHost } from '@gladoffice/docs-core/host'
import { insertImageFromDataUrl } from '@gladoffice/docs-core/editor/image-actions'
import { scriptFontHtml } from '@gladoffice/docs-core/editor/script-fonts'
import { DOC_CSS_COMMITTED_EVENT } from '@gladoffice/docs-core/editor/cjk-punct-shrink'

import { handleDocsControl, type ControlRequest } from './control'
import {
  DOMParser as PmDOMParser,
  type Mark as PmMark,
  type Node as ProseMirrorNode,
  Slice as PmSlice,
} from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type Command } from '@tiptap/pm/state'
import { wordRangeAtCaret } from '@gladoffice/docs-core/editor/comments'
import {
  setFieldInstr,
  toggleAllFieldCodes,
  type FieldRange,
} from '@gladoffice/docs-core/editor/field-codes'
import { linkTarget } from '@gladoffice/docs-core/editor/link-actions'
import { insertInlineField } from './inline-field-actions'
import { markdownPasteHtml } from '@gladoffice/docs-core/editor/markdown-paste'
import { pasteTextSlice, singleCellPasteText } from '@gladoffice/docs-core/editor/paste-text'
import {
  imageFilesFromDataTransfer,
  insertImageFilesAtCoords,
  isImageFileDrag,
} from '@gladoffice/docs-core/editor/image-drop'
import {
  caretFontSlots,
  fillMissingRunFonts,
  isForeignPasteHtml,
  pushDownWebInlineStyles,
} from '@gladoffice/docs-core/editor/paste-web-html'
import {
  beginForeignPaste,
  caretParaFormat,
  caretStyleMark,
  consumeForeignPaste,
  defaultPasteMode,
  lastForeignPasteMode,
  mergeFormattingFragment,
  stashPastePayload,
  takeTextReroute,
} from '@gladoffice/docs-core/editor/paste-options'
import {
  DEFAULT_SECTION,
  applyPageNumType,
  customLevelFromNumberingLevel,
  applySectionSettings,
  applySectionStartType,
  applyTitlePg,
  type Block,
  type CommentInfo,
  type CustomNumberingLevel,
  type NumberingDef,
  type DocProtection,
  type WriteProtection,
  nextNoteId,
  PAGE_MARK,
  type HeaderFooter,
  type NoteInfo,
  type ParsedDocFull,
  type SectionInfo,
  type SectionSettings,
  type SourceInfo,
  pendingHeadingLevel,
  pictureWatermarkPreviewImage,
  previewFontSettings,
  type StyleInfo,
  type StyleUpsert,
  type DefaultFonts,
  type ThemeColors,
  type ThemeFonts,
  type PictureWatermarkSpec,
  type WatermarkSpec,
} from '@gladoffice/docx-engine'
import type {
  AiDocContent,
  AiSettings,
  MenuCommand,
  OpenDocxResult,
} from '@gladoffice/docs-core/shared/ipc'
import { AI_PROVIDERS } from '@gladoffice/docs-core/shared/ipc'
import { ZoteroDocumentController } from './zotero/controller'
import type {
  AiCommentsAccess,
  AiDocExtras,
  AiHeaderFooterAccess,
} from '@gladoffice/docs-core/ai/tools'
import type { AiStyleInfo } from '@gladoffice/docs-core/ai/style-ops'
import {
  applyResolvedPageSetup,
  describeSection,
  type AiPageSetupAccess,
} from '@gladoffice/docs-core/ai/page-setup'
import { patchPendingSectPr, sectionIndexAtBlock } from '@gladoffice/docs-core/ai/pending-sections'
import { protectedNoteMarkBlock, type AiNotesAccess } from '@gladoffice/docs-core/ai/note-ops'
import { applyHfText, hfEditText } from '@gladoffice/docs-core/editor/hf-text'
import {
  insertHfField,
  insertHfInstrField,
  mountHfEditor,
  type HfEditorHandle,
} from '@gladoffice/docs-core/editor/hf-editor'
import type { HfAction, HfEditingInfo } from './header-footer-ui'
import { hfCommitTarget, hfLinked, resolveHf, withHfLink, type HfSectionState } from './hf-sections'
import { hfLayoutResolved, hfPhantomSpec, hfWithPhantom } from './hf-phantom'
import {
  EDIT_QUEUE_MAX,
  selectionForAnchor,
  type DocsEditQueueItem,
} from '@gladoffice/docs-core/ai/edit-queue'
import {
  addQueueAnchor,
  clearQueueAnchors,
  removeQueueAnchors,
} from '@gladoffice/docs-core/editor/ai-queue-anchors'
import {
  asianCharCount,
  countWords,
  documentTextForWordCount,
  nonAsianWordCount,
} from '@gladoffice/docs-core/word-count'
import { type NoteKind } from '@gladoffice/docs-core/note-format'
import { paraPaginationMeta } from '@gladoffice/docs-core/editor/para-flags'
import {
  assignSections,
  liveSections,
  measureBlocks,
  docGridPitchPt,
  pageNumbers,
  sliceWithLineSplit,
  type SliceOutputs,
  tableRowFlags,
  type BlockBox,
  type BlockMeta,
  type PageNoteItem,
  pageAt,
  sectionVertical,
  paperWidthPx,
  pageLeftPx,
  sectionGridPitchPt,
  docCharSpacePt,
  sectionBidi,
  sectionColGeom,
  sectionColumns,
  sectionGeoms,
  sectionPageBox,
  canvasContentTopPx,
  effectiveTopPx,
  effectiveBottomPx,
  formatPageNumber,
  type SectionGeom,
  type SectionHfHeights,
  type PageSlice,
} from '@gladoffice/docs-core/pagination'
import {
  clearFloatShifts,
  setPageGaps,
  syncCutOverlays,
  syncPageBorders,
  syncPageSheets,
} from '@gladoffice/docs-core/editor/pagination-gaps'
import { pageMargins } from '@gladoffice/docs-core/page-margins'
import { syncLineNumbers } from '@gladoffice/docs-core/editor/line-numbers'
import {
  MARKUP_AREA_W,
  clearMarginAnnotations,
  type MarginHandlers,
} from '@gladoffice/docs-core/editor/margin-annotations'
import {
  hfHasPageField,
  hfHasVisibleContent,
  hfReservedHeightPx,
  hfWithoutPageMarks,
  hfStripGeom,
} from '@gladoffice/docs-core/editor/hf-dom'
import {
  cssFontFamily,
  estimateFootnoteHeight,
  resolveNoteStyle,
  noteRunStyle,
  hfHeaderGeom,
  noteLineHeightPx,
  textHasCjk,
} from '@gladoffice/docs-core/line-metrics'
import { saveUntilPersisted } from './save-until-persisted'
import { SPELLCHECK_KEY, spellcheckEnabled } from './spellcheck-pref'
import { cachedByDoc } from './doc-cache'
import type { PageLayout } from '@gladoffice/docs-core/editor/goto'
import type { ListDialogKind } from './list-dialog-model'
import {
  documentListPresets,
  numberPresetLevels,
  recentListPresets,
  rememberListPreset,
} from './list-presets'
import { computeFormatState } from './components/ribbon-format-state'
import type { InkPenSettings } from './ink-controls'
import type { RevisionDisplayMode } from '@gladoffice/docs-core/editor/revision-view'
import type { ViewMode } from './doc-state'
import type { ContextMenuState } from './context-menu-props'
import type { TableDialogKind, TablePropertiesTab } from './table-dialog-values'
import { closeHistory } from '@tiptap/pm/history'
import { createDocsAgentStores } from './ai/store-access'
import { showToast } from '@gladoffice/docs-core/components/toast-bus'
import { setTableAutoFit, toggleRepeatHeaderRows } from '@gladoffice/docs-core/editor/table-properties'
import { distributeSelectedColumns } from '@gladoffice/docs-core/editor/table-sizing'
import {
  distributeRowsEvenly,
  editableOrToast,
  ensureCaretInTable,
  insertRowsOrColumns,
  selectTablePart,
  splitTableAtSelection,
} from '@gladoffice/docs-core/editor/table-ops'
import { deleteColumn, deleteRow, deleteTable, mergeCells } from '@tiptap/pm/tables'
import type { DocStats } from './view-controls'
import { applyCase, nextCaseMode, selectionText } from '@gladoffice/docs-core/editor/case-transform'
import { stepHangingIndent, stepParagraphIndent } from '@gladoffice/docs-core/editor/indent'
import {
  createProtectionActions,
  type ProtectionActionsContext,
  type OpenPasswordPrompt,
  type ModifyPasswordPrompt,
} from './protection-actions'
import {
  getActiveSubEditor,
  setActiveSubEditor,
  subscribeSubEditorState,
} from '@gladoffice/docs-core/editor/active-editor'
import { installSelectionBar } from '@gladoffice/docs-core/editor/selection-bar'
import type { CompareEntry } from '@gladoffice/docs-core/editor/compare'
import { collectHeadings } from '@gladoffice/docs-core/editor/headings'
import { setSelectionAlign } from '@gladoffice/docs-core/editor/direction'
import {
  editorExtensions,
  findFloatImageAt,
  resolvedCommentsPluginKey,
  revisionDisplayState,
} from '@gladoffice/docs-core/editor/extensions'
import { readDarkPagePref, writeDarkPagePref } from './dark-page-pref'
import { type InkAnnotation, type InkTool } from '@gladoffice/docs-core/editor/ink'
import {
  TRACK_IGNORE,
  collectRevisions,
  nextRevision,
  selectRevision,
  type TrackChangesStorage,
} from '@gladoffice/docs-core/editor/revisions'
import { initialMarkupMode, revisionHiddenIn } from '@gladoffice/docs-core/editor/revision-view'
import { docBodyFont, docHasCjk, docLineFactor, docStyleCss, docThemeCss } from './doc-style-css'
import { isDocDirty, runGuardedCandidate, runGuardedDocumentAction } from './doc-dirty'
import {
  EMPTY_HF_VARIANTS,
  restingHfAreaVariant,
  type DocState,
  type HfVariantKey,
  type HfVariantsState,
  type HfView,
  EMPTY_PENDING_NUMBERING,
  pendingNumberingDirty,
  type PendingNumbering,
} from './doc-state'
import {
  buildDocBytes,
  applyAiDocContent as applyAiDocContentImpl,
  exportPdf as exportPdfImpl,
  exportHtml as exportHtmlImpl,
  exportImages as exportImagesImpl,
  loadFile as loadFileImpl,
  newFile as newFileImpl,
  printDoc as printDocImpl,
  save as saveImpl,
  writeRecoveryCopy as writeRecoveryCopyImpl,
  type FileActionContext,
  type PendingPdfExport,
} from './file-actions'
import { cancelPhasedContent, waitForFullContent } from '@gladoffice/docs-core/phased-content'
import { sameSectionInfos } from '@gladoffice/docs-core/pagination-sections'
import { runHeadlessDocumentExport } from './headless-export'
import { installMcpBridge } from './mcp-bridge'
import { clampDocsZoom, nextDocsZoom, stepDocsZoom, type ZoomFitMode } from './wheel-zoom'
import {
  allocateListNumId as allocateListNumIdImpl,
  addPictureBullet,
  changeListLevel as changeListLevelImpl,
  continueNumbering as continueNumberingImpl,
  currentListTarget as currentListTargetImpl,
  currentListValue,
  editListLevel as editListLevelImpl,
  hasPreviousList,
  setNumberingValue as setNumberingValueImpl,
  createCustomListDef as createCustomListDefImpl,
  restartNumbering as restartNumberingImpl,
  type NumberingContext,
} from './numbering-actions'
import {
  addInk as addInkImpl,
  addCommentAt as addCommentAtImpl,
  cancelNewComment as cancelNewCommentImpl,
  clearInks as clearInksImpl,
  commentThreadAtCaret as commentThreadAtCaretImpl,
  compareWithFile as compareWithFileImpl,
  deleteAllComments as deleteAllCommentsImpl,
  deleteComment as deleteCommentImpl,
  deleteCommentAtCaret as deleteCommentAtCaretImpl,
  deleteNote as deleteNoteImpl,
  editComment as editCommentImpl,
  gotoComment as gotoCommentImpl,
  handleRevision as handleRevisionImpl,
  removeInks as removeInksImpl,
  replyToComment as replyToCommentImpl,
  resolveComment as resolveCommentImpl,
  startNewComment as startNewCommentImpl,
  submitNewComment as submitNewCommentImpl,
  submitNote as submitNoteImpl,
  type NotePrompt,
  type ReviewContext,
} from './review-actions'
const WORD_COUNT_THROTTLE_MS = 400
const IS_MAC = navigator.platform.toLowerCase().includes('mac')
const twipsToPx = (twips: number) => (twips / 1440) * 96
const EMPTY_BLOCKS: Block[] = []
const wordCountOfDoc = cachedByDoc((d) => countWords(documentTextForWordCount(d)))
const revisionCountOfDoc = cachedByDoc((d) => collectRevisions(d).length)
function cleanPastedHtml(html: string): string {
  const cleaned = unwrapSingleCellTable(
    html
      .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/g, '')
      .replace(/<o:p>[\s\S]*?<\/o:p>/g, '')
      .replace(/<li([^>]*)>\s*<p[^>]*>([\s\S]*?)<\/p>\s*<\/li>/g, '<li$1>$2</li>'),
  )
  return isForeignPasteHtml(html) ? pushDownWebInlineStyles(cleaned) : cleaned
}
function htmlFallbackText(html: string): string {
  if (!html) return ''
  try {
    const body = new window.DOMParser().parseFromString(html, 'text/html').body
    for (const block of body.querySelectorAll('p,div,li,tr,h1,h2,h3,h4,h5,h6,br')) {
      block.after(body.ownerDocument.createTextNode('\n'))
    }
    return (body.textContent ?? '').replace(/\n{2,}/g, '\n').trim()
  } catch {
    return ''
  }
}
function unwrapSingleCellTable(html: string): string {
  if (!/<table/i.test(html)) return html
  try {
    const doc = new window.DOMParser().parseFromString(html, 'text/html')
    const body = doc.body
    const tables = body.querySelectorAll('table')
    if (tables.length !== 1) return html
    const table = tables[0]!
    // The table must be the only real content of the paste. Text equality
    // covers prose ANYWHERE outside the table — including inside wrappers
    // that also contain it — and Element.textContent excludes HTML comments,
    // so Excel's StartFragment markers don't block the unwrap.
    if ((body.textContent ?? '').trim() !== (table.textContent ?? '').trim()) return html
    // text-less content outside the table (images, separators) also keeps it
    if (
      [...body.querySelectorAll('img,svg,video,hr')].some((element) => !table.contains(element))
    ) {
      return html
    }
    const cells = table.querySelectorAll('td,th')
    if (cells.length !== 1) return html
    if (cells[0]!.querySelector('table')) return html
    return cells[0]!.innerHTML
  } catch {
    return html
  }
}
function blockNoteScanRuns(b: Block): NonNullable<Block['runs']> {
  const out: NonNullable<Block['runs']> = []
  if (b.runs) out.push(...b.runs)
  const walkTable = (table: NonNullable<Block['table']> | undefined): void => {
    for (const row of table?.rows ?? []) {
      for (const cell of row) {
        for (const p of cell.richParas ?? []) out.push(...p.runs)
        for (const nested of cell.nestedTables ?? []) walkTable(nested)
      }
    }
  }
  if (b.table) walkTable(b.table)
  return out
}
const DEFAULT_SETTINGS: AiSettings = {
  provider: 'anthropic',
  providers: Object.fromEntries(
    AI_PROVIDERS.map((p) => [
      p.id,
      { apiKey: '', model: p.defaultModel, baseUrl: p.needsBaseUrl ? '' : undefined },
    ]),
  ) as AiSettings['providers'],
}
const TABLE_MENU_COMMANDS: Partial<Record<MenuCommand, (widthPx: number) => Command>> = {
  'table-insert-rows-above': (w) => insertRowsOrColumns(1, 'above', w),
  'table-insert-rows-below': (w) => insertRowsOrColumns(1, 'below', w),
  'table-insert-cols-left': (w) => insertRowsOrColumns(1, 'left', w),
  'table-insert-cols-right': (w) => insertRowsOrColumns(1, 'right', w),
  'table-delete-table': () => deleteTable,
  'table-delete-columns': () => deleteColumn,
  'table-delete-rows': () => deleteRow,
  'table-select-table': () => selectTablePart('table'),
  'table-select-column': () => selectTablePart('column'),
  'table-select-row': () => selectTablePart('row'),
  'table-select-cell': () => selectTablePart('cell'),
  'table-merge-cells': () => mergeCells,
  'table-split-table': () => splitTableAtSelection(),
  'table-autofit-contents': (w) => setTableAutoFit('contents', w),
  'table-autofit-window': (w) => setTableAutoFit('window', w),
  'table-autofit-fixed': (w) => setTableAutoFit('fixed', w),
  'table-distribute-columns': (w) => distributeSelectedColumns(w),
  'table-repeat-header': () => toggleRepeatHeaderRows(),
}
function replacesDocument(result: NonNullable<OpenDocxResult>): boolean {
  return !('needsPassword' in result)
}
export interface DocumentControllerOptions {
  host: DesktopApi
  webHost?: DocsWebHost
  lang: () => Lang
  root: () => HTMLElement | null
  aiAvailable?: () => boolean
  active?: () => boolean
  /** The isolated legacy frame exposes compatibility diagnostics for its adapter. */
  legacyWindowBridge?: boolean
}
export function createDocumentController(options: DocumentControllerOptions) {
  let disposed = false
  const host = options.host
  const webHost = options.webHost
  const lang = $derived(options.lang())
  const t: TFunc = (key, values) => translate(options.lang(), key, values)
  const ownsKeyboardEvent = (event: KeyboardEvent): boolean => {
    if (disposed || options.active?.() === false || event.isComposing) return false
    const root = options.root()
    const target = event.target
    const active = document.activeElement
    return (
      !!root &&
      ((target instanceof Node && root.contains(target)) ||
        (active instanceof Node && root.contains(active)))
    )
  }
  function exposeLegacyWindow(values: Record<string, unknown>): (() => void) | undefined {
    if (!options.legacyWindowBridge) return
    const target = window as unknown as Record<string, unknown>
    Object.assign(target, values)
    return () => {
      for (const [key, value] of Object.entries(values)) {
        if (target[key] === value) delete target[key]
      }
    }
  }
  const theme = createDocumentTheme(host)
  let doc = $state.raw<DocState | null>(null)
  const setDoc = (
    value: DocState | null | ((previous: DocState | null) => DocState | null),
  ): void => {
    doc =
      typeof value === 'function'
        ? (value as (previous: DocState | null) => DocState | null)(doc)
        : value
  }

  const protectionContextRef = {
    get current(): ProtectionActionsContext {
      return {
        lifetime: protectionLifetime.current,
        doc: fileCtxRef.current.doc,
        editor: fileCtxRef.current.editor,
        tornDown,
        readMode,
        docPwdPrompt,
        modifyPwdPrompt,
        showProtectDialog,
        writeProtection,
        protection,
        removePersonalInfo,
        dirtyRef,
        openDocxDecrypt: host.openDocxDecrypt,
        confirmDocumentReplace: host.confirmDocumentReplace,
        setDocPassword: host.setDocPassword,
        commitOpenedFile,
        resetFile: async () => {
          await resetFile()
        },
        passwordFailureMessage: () => t('appProtectPasswordUnavailable'),
        t,
        setDoc,
        setDocPwdPrompt,
        setModifyPwdPrompt,
        setShowProtectDialog,
        setWriteProtection,
        setWriteProtectionDirty,
        setModifyUnlocked,
        setProtection,
        setProtectionDirty,
        setRemovePersonalInfo,
        setRemovePersonalInfoDirty,
        setStatus,
      }
    },
  }

  const protectionLifetime = { current: {} }

  const protectionActions = (() => createProtectionActions(() => protectionContextRef.current))()

  let preparedLoading = $state.raw(false)
  let preparedGeneration = 0
  let docLoading = $state.raw(false)
  const setDocLoading = (
    value: typeof docLoading | ((previous: typeof docLoading) => typeof docLoading),
  ): void => {
    docLoading =
      typeof value === 'function'
        ? (value as (previous: typeof docLoading) => typeof docLoading)(docLoading)
        : value
  }

  const bootPendingRef: {
    current: Promise<[OpenDocxResult, boolean, AiDocContent | null]> | null
  } = { current: null }

  const bootHandledRef = { current: false }

  let docPwdPrompt = $state.raw<OpenPasswordPrompt | null>(null)
  const setDocPwdPrompt = (
    value:
      | OpenPasswordPrompt
      | null
      | ((previous: OpenPasswordPrompt | null) => OpenPasswordPrompt | null),
  ): void => {
    docPwdPrompt =
      typeof value === 'function'
        ? (value as (previous: OpenPasswordPrompt | null) => OpenPasswordPrompt | null)(
            docPwdPrompt,
          )
        : value
  }

  let showProtectDialog = $state.raw(false)
  const setShowProtectDialog = (
    value:
      typeof showProtectDialog | ((previous: typeof showProtectDialog) => typeof showProtectDialog),
  ): void => {
    showProtectDialog =
      typeof value === 'function'
        ? (value as (previous: typeof showProtectDialog) => typeof showProtectDialog)(
            showProtectDialog,
          )
        : value
  }

  let modifyPwdPrompt = $state.raw<ModifyPasswordPrompt | null>(null)
  const setModifyPwdPrompt = (
    value:
      | ModifyPasswordPrompt
      | null
      | ((previous: ModifyPasswordPrompt | null) => ModifyPasswordPrompt | null),
  ): void => {
    modifyPwdPrompt =
      typeof value === 'function'
        ? (value as (previous: ModifyPasswordPrompt | null) => ModifyPasswordPrompt | null)(
            modifyPwdPrompt,
          )
        : value
  }

  let _recent = $state.raw<string[]>([])
  const setRecent = (value: string[] | ((previous: string[]) => string[])): void => {
    _recent =
      typeof value === 'function' ? (value as (previous: string[]) => string[])(_recent) : value
  }

  let settings = $state.raw<AiSettings>(DEFAULT_SETTINGS)
  const setSettings = (value: AiSettings | ((previous: AiSettings) => AiSettings)): void => {
    settings =
      typeof value === 'function'
        ? (value as (previous: AiSettings) => AiSettings)(settings)
        : value
  }

  const aiPanelPreference = createDocumentAiPanelPreference(host)
  let showAi = $state.raw((() => aiPanelPreference.initialOpen(options.aiAvailable?.() ?? false))())
  const setShowAi = (value: typeof showAi | ((previous: typeof showAi) => typeof showAi)): void => {
    showAi =
      typeof value === 'function'
        ? (value as (previous: typeof showAi) => typeof showAi)(showAi)
        : value
  }

  let spellcheck = $state.raw(spellcheckEnabled())
  const setSpellcheck = (
    value: typeof spellcheck | ((previous: typeof spellcheck) => typeof spellcheck),
  ): void => {
    spellcheck =
      typeof value === 'function'
        ? (value as (previous: typeof spellcheck) => typeof spellcheck)(spellcheck)
        : value
  }

  let largeDocSpellOff = $state.raw(false)
  const setLargeDocSpellOff = (
    value:
      typeof largeDocSpellOff | ((previous: typeof largeDocSpellOff) => typeof largeDocSpellOff),
  ): void => {
    largeDocSpellOff =
      typeof value === 'function'
        ? (value as (previous: typeof largeDocSpellOff) => typeof largeDocSpellOff)(
            largeDocSpellOff,
          )
        : value
  }

  const spellcheckActive = $derived(spellcheck && !largeDocSpellOff)

  const spellcheckActiveRef = {
    get current() {
      return spellcheckActive
    },
  }

  let aiPanelKey = $state.raw(0)
  const setAiPanelKey = (
    value: typeof aiPanelKey | ((previous: typeof aiPanelKey) => typeof aiPanelKey),
  ): void => {
    aiPanelKey =
      typeof value === 'function'
        ? (value as (previous: typeof aiPanelKey) => typeof aiPanelKey)(aiPanelKey)
        : value
  }

  let ribbonTabRequest = $state.raw<{ tab: string; nonce: number } | null>(null)
  const setRibbonTabRequest = (
    value:
      | { tab: string; nonce: number }
      | null
      | ((
          previous: { tab: string; nonce: number } | null,
        ) => { tab: string; nonce: number } | null),
  ): void => {
    ribbonTabRequest =
      typeof value === 'function'
        ? (
            value as (
              previous: { tab: string; nonce: number } | null,
            ) => { tab: string; nonce: number } | null
          )(ribbonTabRequest)
        : value
  }

  let status = $state.raw('')
  const setStatus = (value: typeof status | ((previous: typeof status) => typeof status)): void => {
    status =
      typeof value === 'function'
        ? (value as (previous: typeof status) => typeof status)(status)
        : value
  }

  let zoom = $state.raw(100)
  const setZoom = (value: typeof zoom | ((previous: typeof zoom) => typeof zoom)): void => {
    zoom =
      typeof value === 'function' ? (value as (previous: typeof zoom) => typeof zoom)(zoom) : value
  }

  const scrollContainerRef: { current: HTMLElement | null } = { current: null }

  const themeDark = $derived(theme.uiDark)

  const docThemeDark = $derived(theme.documentDark)

  let darkPage = $state.raw((() => readDarkPagePref() ?? docThemeDark)())
  const setDarkPage = (
    value: typeof darkPage | ((previous: typeof darkPage) => typeof darkPage),
  ): void => {
    darkPage =
      typeof value === 'function'
        ? (value as (previous: typeof darkPage) => typeof darkPage)(darkPage)
        : value
  }

  $effect(() => {
    void [docThemeDark]
    return untrack(() => {
      if (readDarkPagePref() === null) setDarkPage(docThemeDark)
    })
  })

  const darkPageRef = {
    get current() {
      return darkPage
    },
  }

  const updateDarkPage = $derived.by(() => {
    void []
    return (next: boolean) => {
      writeDarkPagePref(next)
      setDarkPage(next)
    }
  })

  let section = $state.raw<SectionSettings | null>(null)
  const setSection = (
    value: SectionSettings | null | ((previous: SectionSettings | null) => SectionSettings | null),
  ): void => {
    section =
      typeof value === 'function'
        ? (value as (previous: SectionSettings | null) => SectionSettings | null)(section)
        : value
  }

  let sections = $state.raw<SectionInfo[]>([])
  const setSections = (
    value: SectionInfo[] | ((previous: SectionInfo[]) => SectionInfo[]),
  ): void => {
    sections =
      typeof value === 'function'
        ? (value as (previous: SectionInfo[]) => SectionInfo[])(sections)
        : value
  }

  let sectionDirty = $state.raw(false)
  const setSectionDirty = (
    value: typeof sectionDirty | ((previous: typeof sectionDirty) => typeof sectionDirty),
  ): void => {
    sectionDirty =
      typeof value === 'function'
        ? (value as (previous: typeof sectionDirty) => typeof sectionDirty)(sectionDirty)
        : value
  }

  let activeSection = $state.raw(0)
  const setActiveSection = (
    value: typeof activeSection | ((previous: typeof activeSection) => typeof activeSection),
  ): void => {
    activeSection =
      typeof value === 'function'
        ? (value as (previous: typeof activeSection) => typeof activeSection)(activeSection)
        : value
  }

  let caretPageNo = $state.raw(1)
  const setCaretPageNo = (
    value: typeof caretPageNo | ((previous: typeof caretPageNo) => typeof caretPageNo),
  ): void => {
    caretPageNo =
      typeof value === 'function'
        ? (value as (previous: typeof caretPageNo) => typeof caretPageNo)(caretPageNo)
        : value
  }

  const locateCaretPageRef: { current: () => void } = { current: () => {} }

  let sectionsDirty = $state.raw<number[]>([])
  const setSectionsDirty = (value: number[] | ((previous: number[]) => number[])): void => {
    sectionsDirty =
      typeof value === 'function'
        ? (value as (previous: number[]) => number[])(sectionsDirty)
        : value
  }

  let trailingStartType = $state.raw<SectionInfo['startType'] | null>(null)
  const setTrailingStartType = (
    value:
      | SectionInfo['startType']
      | null
      | ((previous: SectionInfo['startType'] | null) => SectionInfo['startType'] | null),
  ): void => {
    trailingStartType =
      typeof value === 'function'
        ? (value as (previous: SectionInfo['startType'] | null) => SectionInfo['startType'] | null)(
            trailingStartType,
          )
        : value
  }

  let pageColor = $state.raw<string | null>(null)
  const setPageColor = (
    value: string | null | ((previous: string | null) => string | null),
  ): void => {
    pageColor =
      typeof value === 'function'
        ? (value as (previous: string | null) => string | null)(pageColor)
        : value
  }

  let pageColorDirty = $state.raw(false)
  const setPageColorDirty = (
    value: typeof pageColorDirty | ((previous: typeof pageColorDirty) => typeof pageColorDirty),
  ): void => {
    pageColorDirty =
      typeof value === 'function'
        ? (value as (previous: typeof pageColorDirty) => typeof pageColorDirty)(pageColorDirty)
        : value
  }

  let header = $state.raw<HeaderFooter | null>(null)
  const setHeader = (
    value: HeaderFooter | null | ((previous: HeaderFooter | null) => HeaderFooter | null),
  ): void => {
    header =
      typeof value === 'function'
        ? (value as (previous: HeaderFooter | null) => HeaderFooter | null)(header)
        : value
  }

  let headerDirty = $state.raw(false)
  const setHeaderDirty = (
    value: typeof headerDirty | ((previous: typeof headerDirty) => typeof headerDirty),
  ): void => {
    headerDirty =
      typeof value === 'function'
        ? (value as (previous: typeof headerDirty) => typeof headerDirty)(headerDirty)
        : value
  }

  let footer = $state.raw<HeaderFooter | null>(null)
  const setFooter = (
    value: HeaderFooter | null | ((previous: HeaderFooter | null) => HeaderFooter | null),
  ): void => {
    footer =
      typeof value === 'function'
        ? (value as (previous: HeaderFooter | null) => HeaderFooter | null)(footer)
        : value
  }

  let footerDirty = $state.raw(false)
  const setFooterDirty = (
    value: typeof footerDirty | ((previous: typeof footerDirty) => typeof footerDirty),
  ): void => {
    footerDirty =
      typeof value === 'function'
        ? (value as (previous: typeof footerDirty) => typeof footerDirty)(footerDirty)
        : value
  }

  let hfVariants = $state.raw<HfVariantsState>(EMPTY_HF_VARIANTS)
  const setHfVariants = (
    value: HfVariantsState | ((previous: HfVariantsState) => HfVariantsState),
  ): void => {
    hfVariants =
      typeof value === 'function'
        ? (value as (previous: HfVariantsState) => HfVariantsState)(hfVariants)
        : value
  }

  let hfVariantsDirty = $state.raw<HfVariantKey[]>([])
  const setHfVariantsDirty = (
    value: HfVariantKey[] | ((previous: HfVariantKey[]) => HfVariantKey[]),
  ): void => {
    hfVariantsDirty =
      typeof value === 'function'
        ? (value as (previous: HfVariantKey[]) => HfVariantKey[])(hfVariantsDirty)
        : value
  }

  let titlePg = $state.raw(false)
  const setTitlePg = (
    value: typeof titlePg | ((previous: typeof titlePg) => typeof titlePg),
  ): void => {
    titlePg =
      typeof value === 'function'
        ? (value as (previous: typeof titlePg) => typeof titlePg)(titlePg)
        : value
  }

  let titlePgDirty = $state.raw(false)
  const setTitlePgDirty = (
    value: typeof titlePgDirty | ((previous: typeof titlePgDirty) => typeof titlePgDirty),
  ): void => {
    titlePgDirty =
      typeof value === 'function'
        ? (value as (previous: typeof titlePgDirty) => typeof titlePgDirty)(titlePgDirty)
        : value
  }

  let evenOddHf = $state.raw(false)
  const setEvenOddHf = (
    value: typeof evenOddHf | ((previous: typeof evenOddHf) => typeof evenOddHf),
  ): void => {
    evenOddHf =
      typeof value === 'function'
        ? (value as (previous: typeof evenOddHf) => typeof evenOddHf)(evenOddHf)
        : value
  }

  let evenOddHfDirty = $state.raw(false)
  const setEvenOddHfDirty = (
    value: typeof evenOddHfDirty | ((previous: typeof evenOddHfDirty) => typeof evenOddHfDirty),
  ): void => {
    evenOddHfDirty =
      typeof value === 'function'
        ? (value as (previous: typeof evenOddHfDirty) => typeof evenOddHfDirty)(evenOddHfDirty)
        : value
  }

  let mirrorMargins = $state.raw(false)
  const setMirrorMargins = (
    value: typeof mirrorMargins | ((previous: typeof mirrorMargins) => typeof mirrorMargins),
  ): void => {
    mirrorMargins =
      typeof value === 'function'
        ? (value as (previous: typeof mirrorMargins) => typeof mirrorMargins)(mirrorMargins)
        : value
  }

  let mirrorMarginsDirty = $state.raw(false)
  const setMirrorMarginsDirty = (
    value:
      | typeof mirrorMarginsDirty
      | ((previous: typeof mirrorMarginsDirty) => typeof mirrorMarginsDirty),
  ): void => {
    mirrorMarginsDirty =
      typeof value === 'function'
        ? (value as (previous: typeof mirrorMarginsDirty) => typeof mirrorMarginsDirty)(
            mirrorMarginsDirty,
          )
        : value
  }

  let pageInfo = $state.raw({ current: 1, total: 1 })
  const setPageInfo = (
    value: typeof pageInfo | ((previous: typeof pageInfo) => typeof pageInfo),
  ): void => {
    pageInfo =
      typeof value === 'function'
        ? (value as (previous: typeof pageInfo) => typeof pageInfo)(pageInfo)
        : value
  }

  let lastPageNo = $state.raw<{ text: string; num: number } | null>(null)
  const setLastPageNo = (
    value:
      | { text: string; num: number }
      | null
      | ((previous: { text: string; num: number } | null) => { text: string; num: number } | null),
  ): void => {
    lastPageNo =
      typeof value === 'function'
        ? (
            value as (
              previous: { text: string; num: number } | null,
            ) => { text: string; num: number } | null
          )(lastPageNo)
        : value
  }

  let pgNumModal = $state.raw<{ fmt: string; start: string } | null>(null)
  let pgNumTarget = $state.raw<{
    owner: ParsedDocFull
    section: SectionInfo
    index: number
  } | null>(null)
  const setPgNumModal = (
    value:
      | { fmt: string; start: string }
      | null
      | ((
          previous: { fmt: string; start: string } | null,
        ) => { fmt: string; start: string } | null),
  ): void => {
    pgNumModal =
      typeof value === 'function'
        ? (
            value as (
              previous: { fmt: string; start: string } | null,
            ) => { fmt: string; start: string } | null
          )(pgNumModal)
        : value
    if (!pgNumModal) pgNumTarget = null
  }

  let pgNumEdit = $state.raw<{ fmt?: string; start?: number } | null>(null)
  const setPgNumEdit = (
    value:
      | { fmt?: string; start?: number }
      | null
      | ((
          previous: { fmt?: string; start?: number } | null,
        ) => { fmt?: string; start?: number } | null),
  ): void => {
    pgNumEdit =
      typeof value === 'function'
        ? (
            value as (
              previous: { fmt?: string; start?: number } | null,
            ) => { fmt?: string; start?: number } | null
          )(pgNumEdit)
        : value
  }

  let pgNumDirtySections = $state.raw<number[]>([])
  const setPgNumDirtySections = (value: number[] | ((previous: number[]) => number[])): void => {
    pgNumDirtySections =
      typeof value === 'function'
        ? (value as (previous: number[]) => number[])(pgNumDirtySections)
        : value
  }

  let pendingNumbering = $state.raw<PendingNumbering>(EMPTY_PENDING_NUMBERING)
  const setPendingNumbering = (
    value: PendingNumbering | ((previous: PendingNumbering) => PendingNumbering),
  ): void => {
    pendingNumbering =
      typeof value === 'function'
        ? (value as (previous: PendingNumbering) => PendingNumbering)(pendingNumbering)
        : value
  }

  const numberingDirty = $derived(pendingNumberingDirty(pendingNumbering))

  let sectionHfEdits = $state.raw<Record<string, HeaderFooter>>({})
  const setSectionHfEdits = (
    value:
      | Record<string, HeaderFooter>
      | ((previous: Record<string, HeaderFooter>) => Record<string, HeaderFooter>),
  ): void => {
    sectionHfEdits =
      typeof value === 'function'
        ? (value as (previous: Record<string, HeaderFooter>) => Record<string, HeaderFooter>)(
            sectionHfEdits,
          )
        : value
  }

  let hfLinks = $state.raw<Record<string, true>>({})
  const setHfLinks = (
    value: Record<string, true> | ((previous: Record<string, true>) => Record<string, true>),
  ): void => {
    hfLinks =
      typeof value === 'function'
        ? (value as (previous: Record<string, true>) => Record<string, true>)(hfLinks)
        : value
  }

  let hfEditing = $state.raw<{
    kind: 'header' | 'footer'
    section: number
    variant: HfView
    /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
    pageIdx: number
    /** section whose part the strip showed when the editor opened */
    owner: number
  } | null>(null)
  const setHfEditing = (
    value:
      | {
          kind: 'header' | 'footer'
          section: number
          variant: HfView
          /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
          pageIdx: number
          /** section whose part the strip showed when the editor opened */
          owner: number
        }
      | null
      | ((
          previous: {
            kind: 'header' | 'footer'
            section: number
            variant: HfView
            /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
            pageIdx: number
            /** section whose part the strip showed when the editor opened */
            owner: number
          } | null,
        ) => {
          kind: 'header' | 'footer'
          section: number
          variant: HfView
          /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
          pageIdx: number
          /** section whose part the strip showed when the editor opened */
          owner: number
        } | null),
  ): void => {
    hfEditing =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                kind: 'header' | 'footer'
                section: number
                variant: HfView
                /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
                pageIdx: number
                /** section whose part the strip showed when the editor opened */
                owner: number
              } | null,
            ) => {
              kind: 'header' | 'footer'
              section: number
              variant: HfView
              /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
              pageIdx: number
              /** section whose part the strip showed when the editor opened */
              owner: number
            } | null
          )(hfEditing)
        : value
  }

  const hfEditingRef = {
    get current() {
      return hfEditing
    },
  }

  const edgeHfTarget = (kind: 'header' | 'footer', view: HfView) => {
    const open = hfEditingRef.current
    return open?.kind === kind
      ? { variant: open.variant, owner: open.owner }
      : { variant: view, owner: undefined }
  }

  let docVersion = $state.raw(0)
  const setDocVersion = (
    value: typeof docVersion | ((previous: typeof docVersion) => typeof docVersion),
  ): void => {
    docVersion =
      typeof value === 'function'
        ? (value as (previous: typeof docVersion) => typeof docVersion)(docVersion)
        : value
  }

  const hfEditorRef: { current: HfEditorHandle | null } = { current: null }

  let hfAreaEditRequest = $state.raw<{
    kind: 'header' | 'footer'
    nonce: number
  } | null>(null)
  const setHfAreaEditRequest = (
    value:
      | {
          kind: 'header' | 'footer'
          nonce: number
        }
      | null
      | ((
          previous: {
            kind: 'header' | 'footer'
            nonce: number
          } | null,
        ) => {
          kind: 'header' | 'footer'
          nonce: number
        } | null),
  ): void => {
    hfAreaEditRequest =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                kind: 'header' | 'footer'
                nonce: number
              } | null,
            ) => {
              kind: 'header' | 'footer'
              nonce: number
            } | null
          )(hfAreaEditRequest)
        : value
  }

  const multiHf = $derived(sections.length > 1)

  const areaView = (kind: 'header' | 'footer'): HfView =>
    restingHfAreaVariant(kind, {
      titlePg,
      evenOddHf,
      pageCount: pageInfo.total,
      ...(lastPageNo ? { lastPageNo: lastPageNo.num } : {}),
    })

  const headerAreaView = $derived(areaView('header'))

  const footerAreaView = $derived(areaView('footer'))

  const commitHf = (kind: 'header' | 'footer', next: HeaderFooter, viewOverride?: HfView) => {
    commitHfAt(
      kind === 'header' ? 0 : lastSectionIdx,
      kind,
      viewOverride ?? (kind === 'header' ? headerAreaView : footerAreaView),
      next,
    )
  }

  const toggleTitlePg = (on: boolean) => {
    hfEditorRef.current?.exit()
    setTitlePg(on)
    setTitlePgDirty(true)
    setStatus(on ? t('appTitlePgOn') : t('appTitlePgOff'))
  }

  let showMarks = $state.raw(false)
  const setShowMarks = (
    value: typeof showMarks | ((previous: typeof showMarks) => typeof showMarks),
  ): void => {
    showMarks =
      typeof value === 'function'
        ? (value as (previous: typeof showMarks) => typeof showMarks)(showMarks)
        : value
  }

  let showRuler = $state.raw(false)
  const setShowRuler = (
    value: typeof showRuler | ((previous: typeof showRuler) => typeof showRuler),
  ): void => {
    showRuler =
      typeof value === 'function'
        ? (value as (previous: typeof showRuler) => typeof showRuler)(showRuler)
        : value
  }

  let showNav = $state.raw((() => localStorage.getItem('aidocs.showNav') === '1')())
  const setShowNav = (
    value: typeof showNav | ((previous: typeof showNav) => typeof showNav),
  ): void => {
    showNav =
      typeof value === 'function'
        ? (value as (previous: typeof showNav) => typeof showNav)(showNav)
        : value
  }

  const closeNav = $derived.by(() => {
    void []
    return () => setShowNav(false)
  })

  let viewMode = $state.raw<ViewMode>('print')
  const setViewMode = (value: ViewMode | ((previous: ViewMode) => ViewMode)): void => {
    viewMode =
      typeof value === 'function' ? (value as (previous: ViewMode) => ViewMode)(viewMode) : value
  }

  let readMode = $state.raw(false)
  const setReadModeState = (
    value: typeof readMode | ((previous: typeof readMode) => typeof readMode),
  ): void => {
    readMode =
      typeof value === 'function'
        ? (value as (previous: typeof readMode) => typeof readMode)(readMode)
        : value
  }

  const setReadMode = $derived.by(() => {
    void [protectionActions]
    return (value: boolean) => {
      if (value) protectionActions.invalidate()
      setReadModeState(value)
    }
  })

  let showGrid = $state.raw(false)
  const setShowGrid = (
    value: typeof showGrid | ((previous: typeof showGrid) => typeof showGrid),
  ): void => {
    showGrid =
      typeof value === 'function'
        ? (value as (previous: typeof showGrid) => typeof showGrid)(showGrid)
        : value
  }

  let splitView = $state.raw(false)
  const setSplitView = (
    value: typeof splitView | ((previous: typeof splitView) => typeof splitView),
  ): void => {
    splitView =
      typeof value === 'function'
        ? (value as (previous: typeof splitView) => typeof splitView)(splitView)
        : value
  }

  let showPagePreview = $state.raw(false)
  const setShowPagePreview = (
    value: typeof showPagePreview | ((previous: typeof showPagePreview) => typeof showPagePreview),
  ): void => {
    showPagePreview =
      typeof value === 'function'
        ? (value as (previous: typeof showPagePreview) => typeof showPagePreview)(showPagePreview)
        : value
  }

  let splitHtml = $state.raw('')
  const setSplitHtml = (
    value: typeof splitHtml | ((previous: typeof splitHtml) => typeof splitHtml),
  ): void => {
    splitHtml =
      typeof value === 'function'
        ? (value as (previous: typeof splitHtml) => typeof splitHtml)(splitHtml)
        : value
  }

  let showFind = $state.raw(false)
  const setShowFind = (
    value: typeof showFind | ((previous: typeof showFind) => typeof showFind),
  ): void => {
    showFind =
      typeof value === 'function'
        ? (value as (previous: typeof showFind) => typeof showFind)(showFind)
        : value
  }

  let imageDragOver = $state.raw(false)
  const setImageDragOver = (
    value: typeof imageDragOver | ((previous: typeof imageDragOver) => typeof imageDragOver),
  ): void => {
    imageDragOver =
      typeof value === 'function'
        ? (value as (previous: typeof imageDragOver) => typeof imageDragOver)(imageDragOver)
        : value
  }

  let findFocusInput = $state.raw(0)
  const setFindFocusInput = (
    value: typeof findFocusInput | ((previous: typeof findFocusInput) => typeof findFocusInput),
  ): void => {
    findFocusInput =
      typeof value === 'function'
        ? (value as (previous: typeof findFocusInput) => typeof findFocusInput)(findFocusInput)
        : value
  }

  let findFocusReplace = $state.raw(0)
  const setFindFocusReplace = (
    value:
      typeof findFocusReplace | ((previous: typeof findFocusReplace) => typeof findFocusReplace),
  ): void => {
    findFocusReplace =
      typeof value === 'function'
        ? (value as (previous: typeof findFocusReplace) => typeof findFocusReplace)(
            findFocusReplace,
          )
        : value
  }

  let findFocusGoTo = $state.raw(0)
  const setFindFocusGoTo = (
    value: typeof findFocusGoTo | ((previous: typeof findFocusGoTo) => typeof findFocusGoTo),
  ): void => {
    findFocusGoTo =
      typeof value === 'function'
        ? (value as (previous: typeof findFocusGoTo) => typeof findFocusGoTo)(findFocusGoTo)
        : value
  }

  const pageLayoutRef: { current: PageLayout | null } = { current: null }

  let showShortcuts = $state.raw(false)
  const setShowShortcuts = (
    value: typeof showShortcuts | ((previous: typeof showShortcuts) => typeof showShortcuts),
  ): void => {
    showShortcuts =
      typeof value === 'function'
        ? (value as (previous: typeof showShortcuts) => typeof showShortcuts)(showShortcuts)
        : value
  }

  let showAutoCorrect = $state.raw(false)
  const setShowAutoCorrect = (
    value: typeof showAutoCorrect | ((previous: typeof showAutoCorrect) => typeof showAutoCorrect),
  ): void => {
    showAutoCorrect =
      typeof value === 'function'
        ? (value as (previous: typeof showAutoCorrect) => typeof showAutoCorrect)(showAutoCorrect)
        : value
  }

  let showPreferences = $state.raw(false)
  const setShowPreferences = (
    value: typeof showPreferences | ((previous: typeof showPreferences) => typeof showPreferences),
  ): void => {
    showPreferences =
      typeof value === 'function'
        ? (value as (previous: typeof showPreferences) => typeof showPreferences)(showPreferences)
        : value
  }

  const ribbonActionsRef: {
    current: {
      stepFontSize?: (dir: 1 | -1) => void
      nudgeFontSize?: (dir: 1 | -1) => void
    }
  } = { current: {} }

  let showComments = $state.raw(false)
  const setShowComments = (
    value: typeof showComments | ((previous: typeof showComments) => typeof showComments),
  ): void => {
    showComments =
      typeof value === 'function'
        ? (value as (previous: typeof showComments) => typeof showComments)(showComments)
        : value
  }

  let showStylesPane = $state.raw(false)
  const setShowStylesPane = (
    value: typeof showStylesPane | ((previous: typeof showStylesPane) => typeof showStylesPane),
  ): void => {
    showStylesPane =
      typeof value === 'function'
        ? (value as (previous: typeof showStylesPane) => typeof showStylesPane)(showStylesPane)
        : value
  }

  let commentFocus = $state.raw<{ id: string; nonce: number } | null>(null)
  const setCommentFocus = (
    value:
      | { id: string; nonce: number }
      | null
      | ((previous: { id: string; nonce: number } | null) => { id: string; nonce: number } | null),
  ): void => {
    commentFocus =
      typeof value === 'function'
        ? (
            value as (
              previous: { id: string; nonce: number } | null,
            ) => { id: string; nonce: number } | null
          )(commentFocus)
        : value
  }

  let defaultFonts = $state.raw<DefaultFonts | undefined>(undefined)
  const setDefaultFonts = (
    value:
      DefaultFonts | undefined | ((previous: DefaultFonts | undefined) => DefaultFonts | undefined),
  ): void => {
    defaultFonts =
      typeof value === 'function'
        ? (value as (previous: DefaultFonts | undefined) => DefaultFonts | undefined)(defaultFonts)
        : value
  }

  const fontSettingsVersionRef = { current: 0 }

  const fontSettingsPendingRef: { current: Promise<void> | null } = { current: null }

  let styleUpserts = $state.raw<Record<string, StyleUpsert>>({})
  const setStyleUpserts = (
    value:
      | Record<string, StyleUpsert>
      | ((previous: Record<string, StyleUpsert>) => Record<string, StyleUpsert>),
  ): void => {
    styleUpserts =
      typeof value === 'function'
        ? (value as (previous: Record<string, StyleUpsert>) => Record<string, StyleUpsert>)(
            styleUpserts,
          )
        : value
  }

  let comments = $state.raw<CommentInfo[]>([])
  const setCommentsState = (
    value: CommentInfo[] | ((previous: CommentInfo[]) => CommentInfo[]),
  ): void => {
    comments =
      typeof value === 'function'
        ? (value as (previous: CommentInfo[]) => CommentInfo[])(comments)
        : value
  }

  const commentsLiveRef: { current: CommentInfo[] } = { current: [] }

  const setComments = $derived.by(() => {
    void []
    return (action: SetStateAction<CommentInfo[]>) => {
      commentsLiveRef.current =
        typeof action === 'function' ? action(commentsLiveRef.current) : action
      setCommentsState(commentsLiveRef.current)
    }
  })

  let commentsDirty = $state.raw(false)
  const setCommentsDirty = (
    value: typeof commentsDirty | ((previous: typeof commentsDirty) => typeof commentsDirty),
  ): void => {
    commentsDirty =
      typeof value === 'function'
        ? (value as (previous: typeof commentsDirty) => typeof commentsDirty)(commentsDirty)
        : value
  }

  let watermark = $state.raw<string | null>(null)
  const setWatermark = (
    value: string | null | ((previous: string | null) => string | null),
  ): void => {
    watermark =
      typeof value === 'function'
        ? (value as (previous: string | null) => string | null)(watermark)
        : value
  }

  let watermarkDirty = $state.raw(false)
  const setWatermarkDirty = (
    value: typeof watermarkDirty | ((previous: typeof watermarkDirty) => typeof watermarkDirty),
  ): void => {
    watermarkDirty =
      typeof value === 'function'
        ? (value as (previous: typeof watermarkDirty) => typeof watermarkDirty)(watermarkDirty)
        : value
  }

  let watermarkStyle = $state.raw<Omit<WatermarkSpec, 'text'> | null>(null)
  const setWatermarkStyle = (
    value:
      | Omit<WatermarkSpec, 'text'>
      | null
      | ((previous: Omit<WatermarkSpec, 'text'> | null) => Omit<WatermarkSpec, 'text'> | null),
  ): void => {
    watermarkStyle =
      typeof value === 'function'
        ? (
            value as (
              previous: Omit<WatermarkSpec, 'text'> | null,
            ) => Omit<WatermarkSpec, 'text'> | null
          )(watermarkStyle)
        : value
  }

  let watermarkPicture = $state.raw<PictureWatermarkSpec | null>(null)
  const setWatermarkPicture = (
    value:
      | PictureWatermarkSpec
      | null
      | ((previous: PictureWatermarkSpec | null) => PictureWatermarkSpec | null),
  ): void => {
    watermarkPicture =
      typeof value === 'function'
        ? (value as (previous: PictureWatermarkSpec | null) => PictureWatermarkSpec | null)(
            watermarkPicture,
          )
        : value
  }

  const pendingWatermarkImage = $derived.by(() => {
    void [watermarkDirty, watermarkPicture, sections, section]
    return (() => {
      if (!watermarkDirty || !watermarkPicture) return null
      const s = sections[sections.length - 1]?.settings ?? section
      const box = s
        ? {
            widthPt: (s.pageWidth - s.marginLeft - s.marginRight) / 20,
            heightPt: (s.pageHeight - s.marginTop - s.marginBottom) / 20,
          }
        : null
      return pictureWatermarkPreviewImage(watermarkPicture, box)
    })()
  })

  let inkAnnotations = $state.raw<InkAnnotation[]>([])
  const setInkAnnotations = (
    value: InkAnnotation[] | ((previous: InkAnnotation[]) => InkAnnotation[]),
  ): void => {
    inkAnnotations =
      typeof value === 'function'
        ? (value as (previous: InkAnnotation[]) => InkAnnotation[])(inkAnnotations)
        : value
  }

  let inksDirty = $state.raw(false)
  const setInksDirty = (
    value: typeof inksDirty | ((previous: typeof inksDirty) => typeof inksDirty),
  ): void => {
    inksDirty =
      typeof value === 'function'
        ? (value as (previous: typeof inksDirty) => typeof inksDirty)(inksDirty)
        : value
  }

  let inkTool = $state.raw<InkTool>('select')
  const setInkTool = (value: InkTool | ((previous: InkTool) => InkTool)): void => {
    inkTool =
      typeof value === 'function' ? (value as (previous: InkTool) => InkTool)(inkTool) : value
  }

  let inkPen = $state.raw<InkPenSettings>({ color: 'C00000', width: 2 })
  const setInkPen = (
    value: InkPenSettings | ((previous: InkPenSettings) => InkPenSettings),
  ): void => {
    inkPen =
      typeof value === 'function'
        ? (value as (previous: InkPenSettings) => InkPenSettings)(inkPen)
        : value
  }

  let inkHighlighter = $state.raw<InkPenSettings>({
    color: 'FFFF00',
    width: 10,
  })
  const setInkHighlighter = (
    value: InkPenSettings | ((previous: InkPenSettings) => InkPenSettings),
  ): void => {
    inkHighlighter =
      typeof value === 'function'
        ? (value as (previous: InkPenSettings) => InkPenSettings)(inkHighlighter)
        : value
  }

  let footnotes = $state.raw<NoteInfo[]>([])
  const setFootnotes = (value: NoteInfo[] | ((previous: NoteInfo[]) => NoteInfo[])): void => {
    footnotes =
      typeof value === 'function'
        ? (value as (previous: NoteInfo[]) => NoteInfo[])(footnotes)
        : value
  }

  let gapNoteIds = $state.raw<Set<string>>(new Set())
  const setGapNoteIds = (value: Set<string> | ((previous: Set<string>) => Set<string>)): void => {
    gapNoteIds =
      typeof value === 'function'
        ? (value as (previous: Set<string>) => Set<string>)(gapNoteIds)
        : value
  }

  let endnotes = $state.raw<NoteInfo[]>([])
  const setEndnotes = (value: NoteInfo[] | ((previous: NoteInfo[]) => NoteInfo[])): void => {
    endnotes =
      typeof value === 'function'
        ? (value as (previous: NoteInfo[]) => NoteInfo[])(endnotes)
        : value
  }

  let endnotesAreaTop = $state.raw<number | null>(null)
  const setEndnotesAreaTop = (
    value: number | null | ((previous: number | null) => number | null),
  ): void => {
    endnotesAreaTop =
      typeof value === 'function'
        ? (value as (previous: number | null) => number | null)(endnotesAreaTop)
        : value
  }

  let notesDirty = $state.raw(false)
  const setNotesDirty = (
    value: typeof notesDirty | ((previous: typeof notesDirty) => typeof notesDirty),
  ): void => {
    notesDirty =
      typeof value === 'function'
        ? (value as (previous: typeof notesDirty) => typeof notesDirty)(notesDirty)
        : value
  }

  let sources = $state.raw<SourceInfo[]>([])
  const setSources = (value: SourceInfo[] | ((previous: SourceInfo[]) => SourceInfo[])): void => {
    sources =
      typeof value === 'function'
        ? (value as (previous: SourceInfo[]) => SourceInfo[])(sources)
        : value
  }

  let sourcesDirty = $state.raw(false)
  const setSourcesDirty = (
    value: typeof sourcesDirty | ((previous: typeof sourcesDirty) => typeof sourcesDirty),
  ): void => {
    sourcesDirty =
      typeof value === 'function'
        ? (value as (previous: typeof sourcesDirty) => typeof sourcesDirty)(sourcesDirty)
        : value
  }

  let zoteroDocumentData = $state.raw('')
  const setZoteroDocumentDataState = (
    value:
      | typeof zoteroDocumentData
      | ((previous: typeof zoteroDocumentData) => typeof zoteroDocumentData),
  ): void => {
    zoteroDocumentData =
      typeof value === 'function'
        ? (value as (previous: typeof zoteroDocumentData) => typeof zoteroDocumentData)(
            zoteroDocumentData,
          )
        : value
  }

  let zoteroDocumentDataDirty = $state.raw(false)
  const setZoteroDocumentDataDirty = (
    value:
      | typeof zoteroDocumentDataDirty
      | ((previous: typeof zoteroDocumentDataDirty) => typeof zoteroDocumentDataDirty),
  ): void => {
    zoteroDocumentDataDirty =
      typeof value === 'function'
        ? (value as (previous: typeof zoteroDocumentDataDirty) => typeof zoteroDocumentDataDirty)(
            zoteroDocumentDataDirty,
          )
        : value
  }

  const zoteroDocumentDataRef = { current: '' }

  const setZoteroDocumentData = $derived.by(() => {
    void []
    return (value: string) => {
      zoteroDocumentDataRef.current = value
      setZoteroDocumentDataState(value)
    }
  })

  let themeFonts = $state.raw<ThemeFonts | null>(null)
  const setThemeFonts = (
    value: ThemeFonts | null | ((previous: ThemeFonts | null) => ThemeFonts | null),
  ): void => {
    themeFonts =
      typeof value === 'function'
        ? (value as (previous: ThemeFonts | null) => ThemeFonts | null)(themeFonts)
        : value
  }

  let themeFontsDirty = $state.raw(false)
  const setThemeFontsDirty = (
    value: typeof themeFontsDirty | ((previous: typeof themeFontsDirty) => typeof themeFontsDirty),
  ): void => {
    themeFontsDirty =
      typeof value === 'function'
        ? (value as (previous: typeof themeFontsDirty) => typeof themeFontsDirty)(themeFontsDirty)
        : value
  }

  let themeColors = $state.raw<ThemeColors | null>(null)
  const setThemeColors = (
    value: ThemeColors | null | ((previous: ThemeColors | null) => ThemeColors | null),
  ): void => {
    themeColors =
      typeof value === 'function'
        ? (value as (previous: ThemeColors | null) => ThemeColors | null)(themeColors)
        : value
  }

  let themeColorsDirty = $state.raw(false)
  const setThemeColorsDirty = (
    value:
      typeof themeColorsDirty | ((previous: typeof themeColorsDirty) => typeof themeColorsDirty),
  ): void => {
    themeColorsDirty =
      typeof value === 'function'
        ? (value as (previous: typeof themeColorsDirty) => typeof themeColorsDirty)(
            themeColorsDirty,
          )
        : value
  }

  let commentComposing = $state.raw(false)
  const setCommentComposing = (
    value:
      typeof commentComposing | ((previous: typeof commentComposing) => typeof commentComposing),
  ): void => {
    commentComposing =
      typeof value === 'function'
        ? (value as (previous: typeof commentComposing) => typeof commentComposing)(
            commentComposing,
          )
        : value
  }

  let trackChanges = $state.raw(false)
  const setTrackChanges = (
    value: typeof trackChanges | ((previous: typeof trackChanges) => typeof trackChanges),
  ): void => {
    trackChanges =
      typeof value === 'function'
        ? (value as (previous: typeof trackChanges) => typeof trackChanges)(trackChanges)
        : value
  }

  let revisionDisplay = $state.raw<RevisionDisplayMode>('all')
  const setRevisionDisplay = (
    value: RevisionDisplayMode | ((previous: RevisionDisplayMode) => RevisionDisplayMode),
  ): void => {
    revisionDisplay =
      typeof value === 'function'
        ? (value as (previous: RevisionDisplayMode) => RevisionDisplayMode)(revisionDisplay)
        : value
  }

  const markupPickedRef = { current: false }

  const revisionDisplayRef = {
    get current() {
      return revisionDisplay
    },
  }

  $effect(() => {
    void [revisionDisplay]
    return untrack(() => {
      revisionDisplayState.mode = revisionDisplay
      if (editor) editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false))
    })
  })

  const delSectBreaks = $derived.by(() => {
    void [doc, revisionDisplay]
    return (() =>
      revisionDisplay === 'original'
        ? undefined
        : new Set(
            (doc?.parsed.blocks ?? [])
              .filter((b) => b.paraMarkDel && b.docxIndex != null)
              .map((b) => b.docxIndex as number),
          ))()
  })

  let protection = $state.raw<DocProtection | null>(null)
  const setProtection = (
    value: DocProtection | null | ((previous: DocProtection | null) => DocProtection | null),
  ): void => {
    protection =
      typeof value === 'function'
        ? (value as (previous: DocProtection | null) => DocProtection | null)(protection)
        : value
  }

  let protectionDirty = $state.raw(false)
  const setProtectionDirty = (
    value: typeof protectionDirty | ((previous: typeof protectionDirty) => typeof protectionDirty),
  ): void => {
    protectionDirty =
      typeof value === 'function'
        ? (value as (previous: typeof protectionDirty) => typeof protectionDirty)(protectionDirty)
        : value
  }

  let writeProtection = $state.raw<WriteProtection | null>(null)
  const setWriteProtection = (
    value: WriteProtection | null | ((previous: WriteProtection | null) => WriteProtection | null),
  ): void => {
    writeProtection =
      typeof value === 'function'
        ? (value as (previous: WriteProtection | null) => WriteProtection | null)(writeProtection)
        : value
  }

  let writeProtectionDirty = $state.raw(false)
  const setWriteProtectionDirty = (
    value:
      | typeof writeProtectionDirty
      | ((previous: typeof writeProtectionDirty) => typeof writeProtectionDirty),
  ): void => {
    writeProtectionDirty =
      typeof value === 'function'
        ? (value as (previous: typeof writeProtectionDirty) => typeof writeProtectionDirty)(
            writeProtectionDirty,
          )
        : value
  }

  let removePersonalInfo = $state.raw(false)
  const setRemovePersonalInfo = (
    value:
      | typeof removePersonalInfo
      | ((previous: typeof removePersonalInfo) => typeof removePersonalInfo),
  ): void => {
    removePersonalInfo =
      typeof value === 'function'
        ? (value as (previous: typeof removePersonalInfo) => typeof removePersonalInfo)(
            removePersonalInfo,
          )
        : value
  }

  let removePersonalInfoDirty = $state.raw(false)
  const setRemovePersonalInfoDirty = (
    value:
      | typeof removePersonalInfoDirty
      | ((previous: typeof removePersonalInfoDirty) => typeof removePersonalInfoDirty),
  ): void => {
    removePersonalInfoDirty =
      typeof value === 'function'
        ? (value as (previous: typeof removePersonalInfoDirty) => typeof removePersonalInfoDirty)(
            removePersonalInfoDirty,
          )
        : value
  }

  let modifyUnlocked = $state.raw(true)
  const setModifyUnlocked = (
    value: typeof modifyUnlocked | ((previous: typeof modifyUnlocked) => typeof modifyUnlocked),
  ): void => {
    modifyUnlocked =
      typeof value === 'function'
        ? (value as (previous: typeof modifyUnlocked) => typeof modifyUnlocked)(modifyUnlocked)
        : value
  }

  let compareResult = $state.raw<{
    otherName: string
    entries: CompareEntry[]
  } | null>(null)
  const setCompareResult = (
    value:
      | {
          otherName: string
          entries: CompareEntry[]
        }
      | null
      | ((
          previous: {
            otherName: string
            entries: CompareEntry[]
          } | null,
        ) => {
          otherName: string
          entries: CompareEntry[]
        } | null),
  ): void => {
    compareResult =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                otherName: string
                entries: CompareEntry[]
              } | null,
            ) => {
              otherName: string
              entries: CompareEntry[]
            } | null
          )(compareResult)
        : value
  }

  const autoSavePreference = createDocumentAutoSavePreference(options.host)
  const desktopAutoSave = $derived(autoSavePreference.value)
  const setAutoSave = autoSavePreference.set

  const autoSave = $derived(webHost ? false : desktopAutoSave)

  let tornDown = $state.raw(false)
  const setTornDown = (
    value: typeof tornDown | ((previous: typeof tornDown) => typeof tornDown),
  ): void => {
    tornDown =
      typeof value === 'function'
        ? (value as (previous: typeof tornDown) => typeof tornDown)(tornDown)
        : value
  }

  let aiPreset = $state.raw<{
    text: string
    nonce: number
    autoRun?: boolean
  } | null>(null)
  const setAiPreset = (
    value:
      | {
          text: string
          nonce: number
          autoRun?: boolean
        }
      | null
      | ((
          previous: {
            text: string
            nonce: number
            autoRun?: boolean
          } | null,
        ) => {
          text: string
          nonce: number
          autoRun?: boolean
        } | null),
  ): void => {
    aiPreset =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                text: string
                nonce: number
                autoRun?: boolean
              } | null,
            ) => {
              text: string
              nonce: number
              autoRun?: boolean
            } | null
          )(aiPreset)
        : value
  }

  let editQueue = $state.raw<DocsEditQueueItem[]>([])
  const setEditQueue = (
    value: DocsEditQueueItem[] | ((previous: DocsEditQueueItem[]) => DocsEditQueueItem[]),
  ): void => {
    editQueue =
      typeof value === 'function'
        ? (value as (previous: DocsEditQueueItem[]) => DocsEditQueueItem[])(editQueue)
        : value
  }

  const editQueueRef = {
    get current() {
      return editQueue
    },
  }

  const queueSeqRef = { current: 0 }

  $effect(() => {
    void [aiPanelKey]
    return untrack(() => {
      setEditQueue([])
    })
  })

  let docCss = $state.raw('')
  const setDocCss = (value: typeof docCss | ((previous: typeof docCss) => typeof docCss)): void => {
    docCss =
      typeof value === 'function'
        ? (value as (previous: typeof docCss) => typeof docCss)(docCss)
        : value
  }

  let liveDocCjk = $state.raw<boolean | null>(null)
  const setLiveDocCjk = (
    value: boolean | null | ((previous: boolean | null) => boolean | null),
  ): void => {
    liveDocCjk =
      typeof value === 'function'
        ? (value as (previous: boolean | null) => boolean | null)(liveDocCjk)
        : value
  }

  let hfMeasureEpoch = $state.raw(0)
  const setHfMeasureEpoch = (
    value: typeof hfMeasureEpoch | ((previous: typeof hfMeasureEpoch) => typeof hfMeasureEpoch),
  ): void => {
    hfMeasureEpoch =
      typeof value === 'function'
        ? (value as (previous: typeof hfMeasureEpoch) => typeof hfMeasureEpoch)(hfMeasureEpoch)
        : value
  }

  const parsedDocCjk = $derived.by(() => {
    void [doc]
    return (() => (doc ? docHasCjk(doc.parsed) : false))()
  })

  const liveLineFactor = $derived(
    doc && liveDocCjk != null && liveDocCjk !== parsedDocCjk
      ? docLineFactor(doc.parsed, liveDocCjk)
      : null,
  )

  $effect(() => {
    void [docCss, liveLineFactor, themeFonts, themeColors]
    return untrack(() => {
      setHfMeasureEpoch((e) => e + 1)
      // measurement views that read computed alignment/spacing re-run once the
      // stylesheet is in the DOM (setContent measured against the previous one)
      document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
    })
  })

  let stats = $state.raw<DocStats | null>(null)
  const setStats = (
    value: DocStats | null | ((previous: DocStats | null) => DocStats | null),
  ): void => {
    stats =
      typeof value === 'function'
        ? (value as (previous: DocStats | null) => DocStats | null)(stats)
        : value
  }

  let showLinkModal = $state.raw(false)
  const setShowLinkModal = (
    value: typeof showLinkModal | ((previous: typeof showLinkModal) => typeof showLinkModal),
  ): void => {
    showLinkModal =
      typeof value === 'function'
        ? (value as (previous: typeof showLinkModal) => typeof showLinkModal)(showLinkModal)
        : value
  }

  let fieldEdit = $state.raw<FieldRange | null>(null)
  const setFieldEdit = (
    value: FieldRange | null | ((previous: FieldRange | null) => FieldRange | null),
  ): void => {
    fieldEdit =
      typeof value === 'function'
        ? (value as (previous: FieldRange | null) => FieldRange | null)(fieldEdit)
        : value
  }

  let showTableModal = $state.raw(false)
  const setShowTableModal = (
    value: typeof showTableModal | ((previous: typeof showTableModal) => typeof showTableModal),
  ): void => {
    showTableModal =
      typeof value === 'function'
        ? (value as (previous: typeof showTableModal) => typeof showTableModal)(showTableModal)
        : value
  }

  let showZoomDialog = $state.raw(false)
  const setShowZoomDialog = (
    value: typeof showZoomDialog | ((previous: typeof showZoomDialog) => typeof showZoomDialog),
  ): void => {
    showZoomDialog =
      typeof value === 'function'
        ? (value as (previous: typeof showZoomDialog) => typeof showZoomDialog)(showZoomDialog)
        : value
  }

  let showEquationModal = $state.raw(false)
  const setShowEquationModal = (
    value:
      typeof showEquationModal | ((previous: typeof showEquationModal) => typeof showEquationModal),
  ): void => {
    showEquationModal =
      typeof value === 'function'
        ? (value as (previous: typeof showEquationModal) => typeof showEquationModal)(
            showEquationModal,
          )
        : value
  }

  let eqEditTarget = $state.raw<{
    pos: number
    latex: string
    kind: 'inline' | 'block'
  } | null>(null)
  const setEqEditTarget = (
    value:
      | {
          pos: number
          latex: string
          kind: 'inline' | 'block'
        }
      | null
      | ((
          previous: {
            pos: number
            latex: string
            kind: 'inline' | 'block'
          } | null,
        ) => {
          pos: number
          latex: string
          kind: 'inline' | 'block'
        } | null),
  ): void => {
    eqEditTarget =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                pos: number
                latex: string
                kind: 'inline' | 'block'
              } | null,
            ) => {
              pos: number
              latex: string
              kind: 'inline' | 'block'
            } | null
          )(eqEditTarget)
        : value
  }

  let ctxMenu = $state.raw<ContextMenuState | null>(null)
  const setCtxMenu = (
    value:
      ContextMenuState | null | ((previous: ContextMenuState | null) => ContextMenuState | null),
  ): void => {
    ctxMenu =
      typeof value === 'function'
        ? (value as (previous: ContextMenuState | null) => ContextMenuState | null)(ctxMenu)
        : value
  }

  const ctxSeq = { current: 0 }

  $effect(() => {
    void []
    return untrack(() => {
      host.armContextMenu?.()
      return host.onContextMenuRequest?.((req) => {
        setCtxMenu((prev) =>
          prev && prev.seq === req.seq
            ? {
                ...prev,
                spell: req.misspelledWord
                  ? { word: req.misspelledWord, suggestions: req.suggestions }
                  : null,
              }
            : prev,
        )
      })
    })
  })

  let viewImage = $state.raw<string | null>(null)
  const setViewImage = (
    value: string | null | ((previous: string | null) => string | null),
  ): void => {
    viewImage =
      typeof value === 'function'
        ? (value as (previous: string | null) => string | null)(viewImage)
        : value
  }

  $effect(() => {
    void []
    return untrack(() => host.onViewImage?.((src) => setViewImage(src)))
  })

  const saveImageAs = $derived.by(() => {
    void []
    return (src: string) => void host.saveImageAs(src)
  })

  let formatDialogOwner = $state.raw<unknown>(null)
  let showFontDialog = $state.raw(false)
  const setShowFontDialog = (
    value: typeof showFontDialog | ((previous: typeof showFontDialog) => typeof showFontDialog),
  ): void => {
    showFontDialog =
      typeof value === 'function'
        ? (value as (previous: typeof showFontDialog) => typeof showFontDialog)(showFontDialog)
        : value
    if (showFontDialog) formatDialogOwner = doc?.parsed
  }

  let showParaDialog = $state.raw(false)
  const setShowParaDialog = (
    value: typeof showParaDialog | ((previous: typeof showParaDialog) => typeof showParaDialog),
  ): void => {
    showParaDialog =
      typeof value === 'function'
        ? (value as (previous: typeof showParaDialog) => typeof showParaDialog)(showParaDialog)
        : value
    if (showParaDialog) formatDialogOwner = doc?.parsed
  }

  let tableDialogOptions = $state.raw<{
    initialTab?: TablePropertiesTab
    returnFocus?: HTMLElement
  }>({})
  let tableDialog = $state.raw<TableDialogKind | null>(null)
  const setTableDialog = (
    value: TableDialogKind | null | ((previous: TableDialogKind | null) => TableDialogKind | null),
  ): void => {
    tableDialog =
      typeof value === 'function'
        ? (value as (previous: TableDialogKind | null) => TableDialogKind | null)(tableDialog)
        : value
  }

  let tableGridlines = $state.raw((() => localStorage.getItem('aidocs.tableGridlines') === '1')())
  const setTableGridlines = (
    value: typeof tableGridlines | ((previous: typeof tableGridlines) => typeof tableGridlines),
  ): void => {
    tableGridlines =
      typeof value === 'function'
        ? (value as (previous: typeof tableGridlines) => typeof tableGridlines)(tableGridlines)
        : value
  }

  const toggleTableGridlines = $derived.by(() => {
    void []
    return () =>
      setTableGridlines((on) => {
        localStorage.setItem('aidocs.tableGridlines', on ? '0' : '1')
        return !on
      })
  })

  const tableSection = $derived(sections[activeSection]?.settings ?? section)

  const tableSectionWidthPx = $derived(
    tableSection
      ? Math.max(
          1,
          (tableSection.pageWidth - tableSection.marginLeft - tableSection.marginRight) / 15,
        )
      : 624,
  )

  let activeDraft = $state.raw<{
    editor: Editor
    baseline: ProseMirrorNode
    owner: ParsedDocFull | undefined
  } | null>(null)
  let editorEpoch = $state(0)
  const forceRender = () => {
    editorEpoch += 1
  }

  const dirtyRef = { current: false }

  const saveInFlightRef = { current: false }

  const saveIncompleteRef = { current: false }

  const editorRef: { current: Editor | null } = { current: null }

  const zoteroControllerRef: { current: ZoteroDocumentController | null } = { current: null }

  const editor = new Editor({
    ...{
      extensions: [
        ...editorExtensions,
        MarkdownMetadata,
        MarkdownKeymap.configure({
          canEdit: () =>
            !disposed &&
            !!editorRef.current?.isEditable &&
            !readMode &&
            !isProtected &&
            !preparedLoading &&
            options.active?.() !== false,
          isCurrent: (current) => current === editorRef.current && !disposed && !preparedLoading,
        }),
      ],
      content: { type: 'doc', content: [{ type: 'docParagraph' }] },
      editorProps: {
        // Word checks spelling as you type by default; user toggle in Review → Spelling.
        // The effective value includes the large-document spelling override.
        attributes: {
          class: 'doc-page',
          spellcheck: untrack(() => spellcheckActive) ? 'true' : 'false',
        },
        // Word/web HTML cleanup: strip mso comments and <o:p>, unwrap <li><p>x</p></li>
        // (docListItem is an inline container; block-level p would shatter the list)
        transformPastedHTML: cleanPastedHtml,
        // plain-text paste takes the insertion point's formatting like typing
        // (Word Keep Text Only) — the default parser misses storedMarks (r172)
        clipboardTextParser: (text, pasteContext, _plain, view) =>
          pasteTextSlice(text, pasteContext, view),
        handleDOMEvents: {
          paste: (_view, event) => {
            const html = event.clipboardData?.getData('text/html') ?? ''
            const armed = beginForeignPaste(html)
            stashPastePayload(
              armed
                ? {
                    html,
                    text: event.clipboardData?.getData('text/plain') ?? '',
                    mode: defaultPasteMode(),
                  }
                : null,
            )
            return false
          },
        },
        // foreign-HTML paste, by the armed mode: 'source' fills runs that still
        // have no concrete font after the parse (generic-only family chains
        // like `sans-serif`) with the insertion point's font slots (r181);
        // 'merge' formats the whole fragment like typing at the insertion
        // point, keeping emphasis and structure; 'text' passes through — the
        // handlePaste reroute below sends it down the plain-text lane
        transformPasted: (slice, view) => {
          const mode = consumeForeignPaste()
          if (!mode || mode === 'text') return slice
          const schema = view.state.schema
          const markType = schema.marks.docTextStyle
          if (!markType) return slice
          const marks = view.state.storedMarks ?? view.state.selection.$from.marks()
          if (mode === 'merge') {
            return new PmSlice(
              mergeFormattingFragment(
                slice.content,
                schema,
                caretStyleMark(marks, schema),
                caretParaFormat(view.state.selection.$from, schema),
              ),
              slice.openStart,
              slice.openEnd,
            )
          }
          const slots = caretFontSlots(marks, markType)
          if (!slots) return slice
          return new PmSlice(
            fillMissingRunFonts(slice.content, slots, schema),
            slice.openStart,
            slice.openEnd,
          )
        },
        // image files dragged from the OS (or a browser) land as inline pictures
        // at the drop point, like Word; other drops keep the default handling
        handleDrop: (_view, event) => {
          const ed = editorRef.current
          const files = imageFilesFromDataTransfer(event.dataTransfer)
          if (!ed || files.length === 0) return false
          return insertImageFilesAtCoords(ed, files, { left: event.clientX, top: event.clientY })
        },
        // clipboard images (screenshots/copied images): become inline images; mixed content
        // with HTML still uses default parsing (text in the HTML takes priority)
        handlePaste: (view, event) => {
          const data = event.clipboardData
          if (!data) return false
          const html = data.getData('text/html')
          // text-mode foreign paste (default setting or chip choice): the whole
          // payload goes down the plain-text lane, formatting like typing
          if (takeTextReroute()) {
            const plain = data.getData('text/plain') || htmlFallbackText(html)
            if (plain) {
              const slice = pasteTextSlice(plain, view.state.selection.$from, view)
              view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView())
              return true
            }
          }
          // a lone unformatted spreadsheet cell is a text paste (the r146 unwrap
          // turns it into text) and takes the insertion point's formatting like
          // typing (r172) — the HTML lanes below keep no marks for it and would
          // land it in the theme font (r176: Sheets cell → Docs pasted as Aptos)
          if (html) {
            const cellText = singleCellPasteText(html)
            if (cellText !== null) {
              const slice = pasteTextSlice(cellText, view.state.selection.$from, view)
              view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView())
              return true
            }
          }
          // web-copied images (r139): "Copy image" in a browser puts a bitmap +
          // an <img src="http..."> HTML fragment + often the URL as text/plain
          // on the clipboard. Detect image-only HTML so the bitmap wins over
          // text parsing, and so a bitmap-less copy can fetch the referenced
          // image instead of pasting nothing (our parse rules are data:-only).
          let htmlImgSrcs: string[] = []
          let htmlHasText = false
          if (html) {
            try {
              const imgDom = new window.DOMParser().parseFromString(html, 'text/html')
              htmlImgSrcs = [...imgDom.querySelectorAll('img')]
                .map((img) => img.getAttribute('src') ?? '')
                .filter(Boolean)
              htmlHasText = (imgDom.body.textContent ?? '').trim().length > 0
            } catch {
              /* unparseable html: treat as not-an-image copy */
            }
          }
          // remote-only: in-app data: copies carry data-image-meta and must keep
          // going through the DocProtected parse rules (size/align/wrap round-trip
          // preserved); only web copies divert to bitmap/fetch handling
          const imageOnlyHtml =
            htmlImgSrcs.length > 0 &&
            !htmlHasText &&
            htmlImgSrcs.every((src) => /^https?:\/\//i.test(src))
          // pasting block HTML onto an empty paragraph: replace wholesale (ProseMirror's default
          // first-block merge would demote headings to body text; Word keeps the source block format on empty paragraphs)
          const { $from: fromPosition, empty: selEmpty } = view.state.selection
          if (
            !imageOnlyHtml &&
            html &&
            selEmpty &&
            fromPosition.parent.isTextblock &&
            fromPosition.parent.content.size === 0 &&
            fromPosition.depth === 1
          ) {
            try {
              const dom = new window.DOMParser().parseFromString(cleanPastedHtml(html), 'text/html')
              const parsed = PmDOMParser.fromSchema(view.state.schema).parse(dom.body)
              if (parsed.content.childCount > 0) {
                // this lane re-parses and dispatches itself, bypassing
                // transformPasted — apply the armed paste mode to foreign
                // fragments here too (r181; the empty paragraph's pilcrow
                // memory lives in storedMarks, caret-marks.ts)
                let content = parsed.content
                if (isForeignPasteHtml(html)) {
                  const schema = view.state.schema
                  const markType = schema.marks.docTextStyle
                  const marks = view.state.storedMarks ?? fromPosition.marks()
                  if (lastForeignPasteMode() === 'merge') {
                    content = mergeFormattingFragment(
                      content,
                      schema,
                      caretStyleMark(marks, schema),
                      caretParaFormat(fromPosition, schema),
                    )
                  } else {
                    const slots = markType ? caretFontSlots(marks, markType) : null
                    if (slots) content = fillMissingRunFonts(content, slots, schema)
                  }
                }
                view.dispatch(
                  view.state.tr.replaceWith(fromPosition.before(1), fromPosition.after(1), content),
                )
                return true
              }
            } catch {
              /* fall back to default paste on parse failure */
            }
          }
          const imageFile = [...data.items]
            .find((item) => item.type.startsWith('image/'))
            ?.getAsFile()
          const text = data.getData('text/plain')
          // image-only copies keep the bitmap even when text/plain carries the
          // source URL (browser "Copy image" does that) — Word pastes the picture
          if (imageFile && (!text.trim() || imageOnlyHtml)) {
            const reader = new FileReader()
            reader.onload = () => {
              const ed = editorRef.current
              if (ed && typeof reader.result === 'string') {
                void insertImageFromDataUrl(ed, reader.result, 'Image (pasted)')
              }
            }
            reader.readAsDataURL(imageFile)
            return true
          }
          // bitmap-less web image copy: fetch the referenced image(s) through the
          // hardened main-process fetcher (SSRF-guarded, CDN headers) and insert
          if (!imageFile && imageOnlyHtml) {
            void (async () => {
              for (const src of htmlImgSrcs.slice(0, 10)) {
                const ed = editorRef.current
                if (!ed) return
                const fetched = await host.fetchImage(src)
                if (disposed || ed.isDestroyed || ed !== editorRef.current) return
                if (fetched) {
                  await insertImageFromDataUrl(
                    ed,
                    `data:${fetched.mime};base64,${fetched.base64}`,
                    'Image (pasted)',
                  )
                }
              }
            })()
            return true
          }
          // text/plain-only Markdown (code blocks, terminals, .md files, LLM
          // output): convert and insert as formatted content instead of literal
          // "## Heading" / "**bold**" characters
          if (!html && text) {
            const markdownHtml = markdownPasteHtml(text)
            if (markdownHtml !== null) {
              try {
                // cleanPastedHtml unwraps <li><p>…</p></li> from loose lists —
                // docListItem only allows inline content and would shatter them.
                const dom = new window.DOMParser().parseFromString(
                  cleanPastedHtml(markdownHtml),
                  'text/html',
                )
                const parser = PmDOMParser.fromSchema(view.state.schema)
                if (
                  selEmpty &&
                  fromPosition.parent.isTextblock &&
                  fromPosition.parent.content.size === 0 &&
                  fromPosition.depth === 1
                ) {
                  // same wholesale replace as block HTML onto an empty paragraph
                  const parsed = parser.parse(dom.body)
                  if (parsed.content.childCount > 0) {
                    view.dispatch(
                      view.state.tr.replaceWith(
                        fromPosition.before(1),
                        fromPosition.after(1),
                        parsed.content,
                      ),
                    )
                    return true
                  }
                } else {
                  view.dispatch(
                    view.state.tr.replaceSelection(parser.parseSlice(dom.body)).scrollIntoView(),
                  )
                  return true
                }
              } catch {
                /* fall back to default literal paste on parse failure */
              }
            }
          }
          return false
        },
      },
      onTransaction: () => forceRender(),
      onSelectionUpdate: () => forceRender(),
      // typing in the main document takes ribbon routing back from any textbox
      onFocus: () => setActiveSubEditor(null),
      onUpdate: ({ transaction }) => {
        if (transaction.docChanged) {
          webHost?.onDirty(true)
          dirtyRef.current = true
        }
        forceRender()
      },
    },
    element: document.createElement('div'),
  })

  $effect(() => {
    const dom = editor.view.dom
    const preserveTextboxSelection = (event: MouseEvent) => {
      if (
        disposed ||
        editor.isDestroyed ||
        options.active?.() === false ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.detail >= 2
      )
        return
      const wrapper =
        event.target instanceof Element
          ? event.target.closest('.doc-textbox')?.closest('.doc-protected')
          : null
      const selection = editor.state.selection
      if (
        !wrapper ||
        wrapper.classList.contains('doc-content-editing') ||
        !(selection instanceof NodeSelection) ||
        editor.view.nodeDOM(selection.from) !== wrapper
      )
        return
      // The node view already selected this object. Native caret placement on
      // the first focus would otherwise replace that selection after mouseup.
      event.preventDefault()
      editor.view.focus()
    }
    dom.addEventListener('mousedown', preserveTextboxSelection)
    return () => dom.removeEventListener('mousedown', preserveTextboxSelection)
  })

  const pickDocumentImage = async (isRequestCurrent: () => boolean = () => true) => {
    const owner = doc?.parsed
    const isCurrent = () =>
      !disposed &&
      !editor.isDestroyed &&
      editor.isEditable &&
      doc?.parsed === owner &&
      isRequestCurrent()
    if (!owner || !isCurrent()) return
    const picked = await host.pickImage()
    if (!picked || !isCurrent()) return
    await insertImageFromDataUrl(
      editor,
      `data:${picked.mime};base64,${picked.base64}`,
      t('ribbonPictureLabel', { name: picked.name }),
      isCurrent,
    )
  }
  const releaseHost = bindDocsHost(editor, options.host)
  $effect(() => () => {
    disposed = true
    cancelPhasedContent(editor.view)
    releaseHost()
    editor.destroy()
  })

  const hfSectionsMemoRef: { current: SectionInfo[] | null } = { current: null }

  const hfSections = $derived.by(() => {
    void [editor, sections, delSectBreaks, docVersion]
    return (() => {
      if (!editor || sections.length <= 1) return sections
      const present: Array<{ docxIndex: number }> = []
      editor.state.doc.forEach((node) => {
        const di = node.attrs?.docxIndex
        if (typeof di === 'number') present.push({ docxIndex: di })
      })
      const next = liveSections(sections, present as BlockBox[], undefined, delSectBreaks)
      // every transaction re-runs this memo, and a streaming open appends a
      // chunk per frame: a fresh array per chunk re-ran the pagination effect
      // (a synchronous whole-document pass each) for every chunk. Unchanged
      // content keeps the previous identity.
      const prev = hfSectionsMemoRef.current
      if (prev && sameSectionInfos(prev, next)) return prev
      hfSectionsMemoRef.current = next
      return next
      // docVersion: the doc identity is what changes, and it is not a React value
    })()
  })

  const hfState = $derived.by<HfSectionState>(() => {
    void [hfSections, sectionHfEdits, hfLinks, header, footer, hfVariants, doc]
    return (() => ({
      sections: hfSections,
      edits: sectionHfEdits,
      links: hfLinks,
      docStrips: { header, footer, variants: hfVariants },
      parsed: doc?.parsed ?? null,
    }))()
  })

  const hfResolveAt = $derived.by(() => {
    void [hfState]
    return (si: number, kind: 'header' | 'footer', variant: HfView) =>
      resolveHf(hfState, si, kind, variant)
  })

  const hfValueAt = $derived.by(() => {
    void [hfState]
    return (si: number, kind: 'header' | 'footer', variant: HfView) =>
      resolveHf(hfState, si, kind, variant).value
  })

  const hfLinkedAt = (si: number, kind: 'header' | 'footer', variant: HfView) =>
    hfLinked(hfState, si, kind, variant)

  const lastSectionIdx = $derived(Math.max(0, hfSections.length - 1))

  const shownHeader = $derived(hfValueAt(0, 'header', headerAreaView))

  const shownFooter = $derived(hfValueAt(lastSectionIdx, 'footer', footerAreaView))

  const headerOwner = $derived(hfResolveAt(0, 'header', headerAreaView).owner)

  const footerOwner = $derived(hfResolveAt(lastSectionIdx, 'footer', footerAreaView).owner)

  const headerOwnerKey = $derived.by(() => {
    void [doc?.parsed, headerAreaView, headerOwner]
    return (() => ({
      document: doc?.parsed,
      section: 0,
      variant: headerAreaView,
      owner: headerOwner,
    }))()
  })

  const footerOwnerKey = $derived.by(() => {
    void [doc?.parsed, lastSectionIdx, footerAreaView, footerOwner]
    return (() => ({
      document: doc?.parsed,
      section: lastSectionIdx,
      variant: footerAreaView,
      owner: footerOwner,
    }))()
  })

  const hfImagesOf = (kind: 'header' | 'footer') =>
    hfResolveAt(
      kind === 'header' ? 0 : lastSectionIdx,
      kind,
      kind === 'header' ? headerAreaView : footerAreaView,
    ).images?.filter((img) => !img.floating)

  const commitHfAt = (
    si: number,
    kind: 'header' | 'footer',
    variant: HfView,
    next: HeaderFooter,
    ownerAtOpen?: number,
  ): boolean => {
    const target = hfCommitTarget(hfState, si, kind, variant, ownerAtOpen)
    if (!target) return false
    // functional: two commits in one turn (Remove Page Numbers on both strips, an
    // editor exit racing an AI set) must both land
    setSectionHfEdits((m) => ({ ...m, [target.key]: next }))
    return true
  }

  const setHfLink = (si: number, kind: 'header' | 'footer', variant: HfView, on: boolean) => {
    if (
      on &&
      !window.confirm(t(kind === 'header' ? 'appHfLinkConfirmHeader' : 'appHfLinkConfirmFooter'))
    )
      return
    // the open editor holds the strip being discarded: it must not commit it anywhere
    if (on) hfEditorRef.current?.discard()
    if (!withHfLink(hfState, si, kind, variant, on)) return
    setSectionHfEdits(
      (m) => withHfLink({ ...hfState, edits: m }, si, kind, variant, on)?.edits ?? m,
    )
    setHfLinks((l) => withHfLink({ ...hfState, links: l }, si, kind, variant, on)?.links ?? l)
  }

  const setHfDistance = (si: number, kind: 'header' | 'footer', twips: number) => {
    // `si` indexes the live list; the saved list (what the save rewrites) is matched by its break paragraph
    const live = hfSections[si]
    const saved = live ? sections.findIndex((s) => s.lastBlockIndex === live.lastBlockIndex) : -1
    const cur = (saved >= 0 ? sections[saved].settings : undefined) ?? section
    if (!cur) return
    const next = { ...cur, [kind === 'header' ? 'headerDist' : 'footerDist']: twips }
    if (saved >= 0)
      setSections((prev) => prev.map((s, i) => (i === saved ? { ...s, settings: next } : s)))
    if (sections.length <= 1 || saved < 0 || saved === sections.length - 1) {
      setSection(next)
      setSectionDirty(true)
    } else setSectionsDirty((d) => (d.includes(saved) ? d : [...d, saved]))
  }

  $effect(() => {
    void []
    return untrack(() =>
      subscribeSubEditorState((docChanged) => {
        const sub = getActiveSubEditor()
        if (sub && !options.root()?.contains(sub.view.dom)) return
        if (sub !== activeDraft?.editor) {
          activeDraft = sub ? { editor: sub, baseline: sub.state.doc, owner: doc?.parsed } : null
        }
        if (docChanged) {
          dirtyRef.current = true
          webHost?.onDirty(true)
        }
        forceRender()
      }),
    )
  })

  $effect(() => {
    void []
    return untrack(() => {
      void host.getRecentFiles().then(setRecent)
      void host.getAiSettings().then(setSettings)
    })
  })

  $effect(() => {
    void [showAi]
    return untrack(() => {
      aiPanelPreference.remember(showAi, options.aiAvailable?.() ?? false)
    })
  })

  $effect(() => {
    void [showNav]
    return untrack(() => {
      localStorage.setItem('aidocs.showNav', showNav ? '1' : '0')
    })
  })

  const spellcheckWasOn = { current: untrack(() => spellcheckActive) }

  const respellKickBusy = { current: false }

  let respellNonce = $state.raw(0)
  const setRespellNonce = (
    value: typeof respellNonce | ((previous: typeof respellNonce) => typeof respellNonce),
  ): void => {
    respellNonce =
      typeof value === 'function'
        ? (value as (previous: typeof respellNonce) => typeof respellNonce)(respellNonce)
        : value
  }

  const respellNonceSeen = { current: 0 }

  const spellDiag = (line: string) => {
    try {
      host.spellDiag?.(line)
    } catch {
      /* diagnostics only */
    }
  }

  $effect(() => {
    void [editor, spellcheck, spellcheckActive, respellNonce]
    return untrack(() => {
      let cancelRespellKick = () => {}
      localStorage.setItem(SPELLCHECK_KEY, spellcheck ? '1' : '0')
      spellDiag(
        `toggle spellcheck=${spellcheckActive} platform=${navigator.platform} composing=${editor.view.composing}`,
      )
      // setOptions (not a direct DOM write): ProseMirror re-applies editorProps
      // attributes on every updateState, so only the props route sticks
      editor.setOptions({
        editorProps: {
          ...editor.options.editorProps,
          attributes: {
            ...(editor.options.editorProps.attributes as Record<string, string>),
            spellcheck: spellcheckActive ? 'true' : 'false',
          },
        },
      })
      // Blink only respells an editable as a consequence of real (trusted)
      // typing of a word-committing character inside it. A retest ruled
      // everything else out pixel by pixel: attribute flips, focus cycles (the
      // first attempt at this fix), script or execCommand edits, fresh DOM
      // nodes, session spellchecker kicks, synthetic clicks and arrow keys —
      // even a typed zero-width space — existing typos stay unmarked. So on the
      // re-enable transition, have the main process type one trusted space at
      // the caret and remove it again by script (a trusted Backspace would work
      // too, but its deletion re-suppresses the caret paragraph's markers).
      // ProseMirror must not see any of it: its DOM observer is paused (no
      // transaction, no history entry, no dirty flag) and a capture-phase key
      // shield keeps its keymap and other key handlers out of the round trip —
      // the same shield also tells us when the keystroke has actually landed.
      const respellRequested = respellNonce !== respellNonceSeen.current
      // Browser hosts cannot inject trusted native keys. Suspending observation
      // for that desktop-only round trip would swallow real input and selections.
      if (!webHost && spellcheckActive && (!spellcheckWasOn.current || respellRequested)) {
        let attempts = 0
        // cancel a pending retry/rAF if the effect re-runs (another off/on) or the
        // component unmounts — two overlapping kick chains would each pause the DOM
        // observer and install the key shield, swallowing keystrokes twice
        let cancelled = false
        let rafId = 0
        let retryTimer: ReturnType<typeof setTimeout> | undefined
        cancelRespellKick = () => {
          cancelled = true
          if (rafId) cancelAnimationFrame(rafId)
          if (retryTimer !== undefined) clearTimeout(retryTimer)
        }
        const runKick = () => {
          if (cancelled) return
          const view = editor.view
          const dom = view.dom
          if (!dom.isConnected) return spellDiag('kick abandoned: editor gone')
          if (!spellcheckActiveRef.current) return spellDiag('kick canceled: toggled off again')
          // a live IME composition (French dead keys, CJK input) or an in-flight
          // kick used to make the re-enable return silently, so existing typos
          // were never re-marked (one "the toggle worked only once" path).
          // Retry for a few seconds instead of dropping the kick.
          if (view.composing || respellKickBusy.current) {
            spellDiag(
              `kick deferred composing=${view.composing} busy=${respellKickBusy.current} attempt=${attempts}`,
            )
            if (attempts++ < 8) retryTimer = setTimeout(runKick, 600)
            else spellDiag('kick gave up after retries')
            return
          }
          respellKickBusy.current = true
          spellDiag('kick start')
          const sub = getActiveSubEditor()
          const prev = document.activeElement as HTMLElement | null
          // the caret can sit pages away from the viewport (last edit position);
          // focusing and typing there scrolls it into view and the toggle
          // "jumps to another page". Pin the scroller
          // for the whole round trip: the reset runs inside the scroll event,
          // before paint, so no jump ever shows.
          const scroller = scrollContainerRef.current
          const pinTop = scroller?.scrollTop ?? 0
          const pinLeft = scroller?.scrollLeft ?? 0
          const pinScroll = () => {
            if (!scroller) return
            if (scroller.scrollTop !== pinTop) scroller.scrollTop = pinTop
            if (scroller.scrollLeft !== pinLeft) scroller.scrollLeft = pinLeft
          }
          scroller?.addEventListener('scroll', pinScroll, true)
          view.focus() // puts the DOM caret where the state says it is
          const sel = window.getSelection()
          // typing over a range would replace it — kick from a caret instead;
          // view.focus() below restores the real selection from PM state after
          if (sel && !sel.isCollapsed) sel.collapseToEnd()
          // the kick inserts exactly one space at the caret; snapshot the caret
          // text node so the scrub can restore it byte-identically
          const caretNode = sel?.anchorNode
          const caretText = caretNode instanceof Text ? caretNode : null
          const caretData = caretText?.data ?? null
          let sawKick = false
          let kickDown = false
          let kickPress = false
          // shield: PM's keymap must not see the kick, and the user's own keys
          // must not mutate the DOM while the observer is paused (the dwell
          // below makes that window user-noticeable on Windows) — swallow them.
          // Exactly one space keydown and the keypress it produces pass (the
          // kick); a later user space would land behind PM's back too
          const shield = (e: KeyboardEvent) => {
            let pass = false
            if (e.key === ' ') {
              if (e.type === 'keydown' && !kickDown) pass = kickDown = true
              else if (e.type === 'keypress' && !kickPress) pass = kickPress = true
            }
            if (pass && e.type === 'keypress') sawKick = true
            else if (!pass) e.preventDefault()
            e.stopPropagation()
          }
          document.addEventListener('keydown', shield, true)
          document.addEventListener('keypress', shield, true)
          const observer = (
            view as unknown as { domObserver: { stop: () => void; start: () => void } }
          ).domObserver
          observer.stop()
          const scrub = () => {
            // caret in a text node: remove exactly the one inserted character.
            // deleteData keeps the node's other spell markers alive — a whole
            // `data` reassignment would wipe the paragraph's fresh squiggles.
            if (caretText && caretData !== null && caretText.data !== caretData) {
              const now = caretText.data
              if (now.length === caretData.length + 1) {
                let i = 0
                while (i < caretData.length && now[i] === caretData[i]) i++
                caretText.deleteData(i, 1)
              }
              if (caretText.data !== caretData) caretText.data = caretData
              return
            }
            // the space landed elsewhere: Blink canonicalizes the insertion point
            // (end of a link, mark boundary, empty paragraph) into a sibling or
            // fresh text node — the caret it left sits right after the space
            if (!sawKick) return
            const after = window.getSelection()
            const node = after?.anchorNode
            if (!(node instanceof Text) || !after || after.anchorOffset === 0) return
            if (node === caretText) return
            const ch = node.data[after.anchorOffset - 1]
            if (ch === ' ' || ch === '\u00a0') node.deleteData(after.anchorOffset - 1, 1)
          }
          void host
            .respellKick()
            .catch(() => undefined)
            .then(async () => {
              try {
                // the IPC can resolve before the input pipeline delivers the
                // keystroke — wait for the shield to see it (or give up quietly:
                // a kick that never landed left nothing to scrub)
                const deadline = Date.now() + 800
                while (!sawKick && Date.now() < deadline) {
                  await new Promise((r) => setTimeout(r, 30))
                }
                // Blink respells from an idle task and drops the answer if the text
                // changed meanwhile: scrub behind the task and the checker's reply
                if (sawKick) {
                  await new Promise<void>((r) => {
                    if (typeof requestIdleCallback === 'function')
                      requestIdleCallback(() => r(), { timeout: 400 })
                    else setTimeout(r, 250)
                  })
                  await new Promise((r) =>
                    setTimeout(r, /win/i.test(navigator.platform) ? 900 : 150),
                  )
                }
                scrub()
              } finally {
                // a throw anywhere above must not leave the DOM observer stopped,
                // the capture-phase key shield swallowing the user's keystrokes,
                // or the busy latch held — any of those outlives the toggle and
                // reads as "spellcheck died for good, even new typing").
                observer.start()
                document.removeEventListener('keydown', shield, true)
                document.removeEventListener('keypress', shield, true)
                respellKickBusy.current = false
                spellDiag(`kick done landed=${sawKick}`)
                // the kick already focused the main editor and collapsed the
                // range, so the selection/textbox-routing/focus resync must run
                // whenever the editor is still live — including a still-mounted
                // re-toggle (cancelled) — or the user is left typing in the body
                // with a dropped selection. Only a detached/destroyed view (where
                // focus would throw) is skipped.
                if (dom.isConnected) {
                  view.focus() // resync the DOM selection from PM state
                  // ribbon toggle during textbox editing: keep the routing and
                  // hand the keyboard back where it was — typing must not replace
                  // the box
                  if (sub) {
                    setActiveSubEditor(sub)
                    if (prev && prev !== dom) prev.focus({ preventScroll: true })
                  }
                  // unpin after the focus resync so its selection scroll is caught too
                  pinScroll()
                }
                // always drop the pin listener, even on a torn-down round trip
                scroller?.removeEventListener('scroll', pinScroll, true)
              }
            })
        }
        rafId = requestAnimationFrame(runKick)
      }
      spellcheckWasOn.current = spellcheckActive
      respellNonceSeen.current = respellNonce
      return () => cancelRespellKick()
    })
  })

  const zoomAnchorRef: { current: { vx: number; vy: number } | null } = { current: null }

  $effect(() => {
    void []
    return untrack(() => {
      const zoomWheel = createZoomWheelClassifier()
      const onWheel = (e: WheelEvent) => {
        if (disposed || options.active?.() === false || (!e.ctrlKey && !e.metaKey)) return
        const target = e.target as HTMLElement | null
        if (
          !target ||
          !options.root()?.contains(target) ||
          target.closest?.('.editor-scroll') !== scrollContainerRef.current
        )
          return
        e.preventDefault()
        const intent = zoomWheel.feed(e, e.timeStamp)
        if (!intent) return
        const rect = scrollContainerRef.current?.getBoundingClientRect()
        const anchor = rect ? { vx: e.clientX - rect.left, vy: e.clientY - rect.top } : null
        setZoom((z) => {
          const next = nextDocsZoom(z, intent, e.deltaY)
          if (next !== z) zoomAnchorRef.current = anchor
          return next
        })
      }
      window.addEventListener('wheel', onWheel, { passive: false })
      return () => window.removeEventListener('wheel', onWheel)
    })
  })

  const scrollPosRef = { current: { left: 0, top: 0 } }

  const prevZoomRef = { current: untrack(() => zoom) }

  $effect(() => {
    void [zoom]
    return untrack(() => {
      const prevZoom = prevZoomRef.current
      prevZoomRef.current = zoom
      const anchor = zoomAnchorRef.current
      zoomAnchorRef.current = null
      const container = scrollContainerRef.current
      const page = container?.querySelector<HTMLElement>('.doc-zoom')
      if (!container || !page || prevZoom === zoom) return

      const ratio = zoom / prevZoom
      const vx = anchor ? anchor.vx : container.clientWidth / 2
      const vy = anchor ? anchor.vy : container.clientHeight / 2
      const cs = getComputedStyle(container)
      const padLeft = parseFloat(cs.paddingLeft) || 0
      const innerWidth = container.clientWidth - padLeft - (parseFloat(cs.paddingRight) || 0)
      const containerRect = container.getBoundingClientRect()
      const pageRect = page.getBoundingClientRect()
      const pageLeft = pageRect.left - containerRect.left + container.scrollLeft
      const pageTop = pageRect.top - containerRect.top + container.scrollTop
      const prevPageLeft = padLeft + Math.max(0, (innerWidth - pageRect.width / ratio) / 2)
      const prev = scrollPosRef.current

      const docX = Math.max(0, prev.left + vx - prevPageLeft)
      const docY = Math.max(0, prev.top + vy - pageTop)
      container.scrollLeft = pageLeft + docX * ratio - vx
      container.scrollTop = pageTop + docY * ratio - vy
      scrollPosRef.current = { left: container.scrollLeft, top: container.scrollTop }
    })
  })

  const editRestriction = $derived(protection?.enforced ? protection.edit : null)

  const writeLocked = $derived(!!writeProtection?.hash && !modifyUnlocked)

  const isProtected = $derived(
    writeLocked ||
      editRestriction === 'readOnly' ||
      editRestriction === 'forms' ||
      editRestriction === 'comments',
  )

  const commentsAllowed = $derived(!writeLocked && editRestriction === 'comments')

  const trackChangesForced = $derived(!writeLocked && editRestriction === 'trackedChanges')

  $effect(() => {
    void [trackChangesForced, trackChanges]
    return untrack(() => {
      if (trackChangesForced && !trackChanges) setTrackChanges(true)
    })
  })

  $effect(() => {
    void [editor, readMode, isProtected, setReadMode, preparedLoading]
    return untrack(() => {
      if (!editor) return
      editor.setEditable(!readMode && !isProtected && !preparedLoading)
      if (!readMode) return
      const onKey = (e: KeyboardEvent) => {
        if (!ownsKeyboardEvent(e)) return
        if (e.key === 'Escape') setReadMode(false)
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    })
  })

  $effect(() => {
    void [editor, trackChanges]
    return untrack(() => {
      if (!editor) return
      const storage = editor.storage.trackChanges as TrackChangesStorage
      storage.enabled = trackChanges
    })
  })

  $effect(() => {
    void [editor, writeLocked, editRestriction, readMode, docLoading]
    return untrack(() => {
      if (!editor) return
      editor.storage.checkboxToggle.formsFill =
        !writeLocked && editRestriction === 'forms' && !readMode && !docLoading
    })
  })

  $effect(() => {
    void [doc]
    return untrack(() => {
      document.title = doc ? doc.fileName : 'GladOffice Docs'
    })
  })

  $effect(() => {
    void [protectionActions]
    return untrack(() => {
      const unsubscribe = host.onTeardown?.(() => {
        protectionActions.dispose()
        setTornDown(true)
      })
      return () => {
        protectionActions.dispose()
        unsubscribe?.()
      }
    })
  })

  $effect(() => {
    void [showAi, darkPage]
    return untrack(() => {
      host.reportViewMenuState?.({ aiSidebar: showAi, darkCanvas: darkPage })
    })
  })

  $effect(() => {
    void [tornDown]
    return untrack(() => {
      if (tornDown || webHost) return
      const timer = window.setInterval(() => {
        if (hasUnsavedChanges) void writeRecoveryCopyImpl(fileCtxRef.current)
      }, 30_000)
      return () => window.clearInterval(timer)
    })
  })

  $effect(() => {
    void [tornDown, editor]
    return untrack(() => {
      if (tornDown || !editor) return
      return installMcpBridge({ getCtx: () => fileCtxRef.current, host })
    })
  })

  $effect(() => {
    void [doc]
    return untrack(() => {
      setLiveDocCjk(null)
    })
  })

  $effect(() => {
    void [editor]
    return untrack(() => {
      if (!editor) return
      const recompute = () => {
        let has = false
        editor.state.doc.descendants((node) => {
          if (has) return false
          if (node.isText && node.text && textHasCjk(node.text)) has = true
          return !has
        })
        setLiveDocCjk(has)
      }
      let timer = 0
      const onUpdate = () => {
        window.clearTimeout(timer)
        timer = window.setTimeout(recompute, 300)
      }
      editor.on('update', onUpdate)
      return () => {
        window.clearTimeout(timer)
        editor.off('update', onUpdate)
      }
    })
  })

  $effect(() => {
    void [splitView, editor]
    return untrack(() => {
      if (!splitView || !editor) return
      const sync = () => setSplitHtml(scriptFontHtml(editor.getHTML()))
      sync()
      let timer = 0
      const onUpdate = () => {
        window.clearTimeout(timer)
        timer = window.setTimeout(sync, 300)
      }
      editor.on('update', onUpdate)
      return () => {
        window.clearTimeout(timer)
        editor.off('update', onUpdate)
      }
    })
  })

  const pendingMixedExportRef: { current: PendingPdfExport | false } = { current: false }

  let pendingExportTick = $state.raw(0)
  const setPendingExportTick = (
    value:
      typeof pendingExportTick | ((previous: typeof pendingExportTick) => typeof pendingExportTick),
  ): void => {
    pendingExportTick =
      typeof value === 'function'
        ? (value as (previous: typeof pendingExportTick) => typeof pendingExportTick)(
            pendingExportTick,
          )
        : value
  }

  let showPrintDialog = $state.raw(false)
  const setShowPrintDialog = (
    value: typeof showPrintDialog | ((previous: typeof showPrintDialog) => typeof showPrintDialog),
  ): void => {
    showPrintDialog =
      typeof value === 'function'
        ? (value as (previous: typeof showPrintDialog) => typeof showPrintDialog)(showPrintDialog)
        : value
  }

  const printAutoOpenedPreviewRef = { current: false }

  const fileCtxRef = {
    get current(): FileActionContext {
      return {
        host: host,
        showAiOnNewDocument: aiPanelPreference.initialOpen(options.aiAvailable?.() ?? false),
        editor,
        doc,
        dirtyRef,
        saveInFlightRef,
        saveIncompleteRef,
        pendingMixedExportRef,
        bumpPendingExportTick: () => setPendingExportTick((n) => n + 1),
        printAutoOpenedPreviewRef,
        setShowPrintDialog,
        setStatus,
        setRecent,
        setShowAi,
        setDoc,
        setAiPanelKey,
        setDocCss,
        setDocLoading,
        setReadMode,
        setLargeDocSpellOff,
        setShowPagePreview,
        section,
        sectionDirty,
        sections,
        sectionsDirty,
        trailingStartType,
        setSection,
        setSections,
        setSectionDirty,
        setSectionsDirty,
        setTrailingStartType,
        pageColor,
        pageColorDirty,
        setPageColor,
        setPageColorDirty,
        header,
        headerDirty,
        footer,
        footerDirty,
        setHeader,
        setHeaderDirty,
        setFooter,
        setFooterDirty,
        hfVariants,
        hfVariantsDirty,
        setHfVariants,
        setHfVariantsDirty,
        sectionHfEdits,
        setSectionHfEdits,
        hfLinks,
        setHfLinks,
        titlePg,
        titlePgDirty,
        evenOddHf,
        evenOddHfDirty,
        setTitlePg,
        setTitlePgDirty,
        setEvenOddHf,
        setEvenOddHfDirty,
        mirrorMargins,
        mirrorMarginsDirty,
        setMirrorMargins,
        setMirrorMarginsDirty,
        pgNumEdit,
        pgNumDirtySections,
        setPgNumEdit,
        setPgNumDirtySections,
        pendingNumbering,
        numberingDirty,
        setPendingNumbering,
        styleUpserts,
        setStyleUpserts,
        defaultFonts,
        setDefaultFonts,
        fontSettingsVersionRef,
        settleFontSettings: async () => {
          await fontSettingsPendingRef.current?.catch(() => {})
          return fileCtxRef.current
        },
        comments,
        commentsDirty,
        setComments,
        setCommentsDirty,
        setShowComments,
        setCommentComposing,
        watermark,
        watermarkDirty,
        setWatermark,
        setWatermarkDirty,
        watermarkStyle,
        setWatermarkStyle,
        watermarkPicture,
        setWatermarkPicture,
        inkAnnotations,
        inksDirty,
        setInkAnnotations,
        setInksDirty,
        setInkTool,
        footnotes,
        endnotes,
        notesDirty,
        setFootnotes,
        setEndnotes,
        setNotesDirty,
        sources,
        sourcesDirty,
        setSources,
        setSourcesDirty,
        zoteroDocumentData,
        zoteroDocumentDataDirty,
        setZoteroDocumentData,
        setZoteroDocumentDataDirty,
        themeFonts,
        themeFontsDirty,
        themeColors,
        themeColorsDirty,
        setThemeFonts,
        setThemeFontsDirty,
        setThemeColors,
        setThemeColorsDirty,
        setTrackChanges,
        protection,
        protectionDirty,
        setProtection,
        setProtectionDirty,
        writeProtection,
        writeProtectionDirty,
        setWriteProtection,
        setWriteProtectionDirty,
        removePersonalInfo,
        removePersonalInfoDirty,
        setRemovePersonalInfo,
        setRemovePersonalInfoDirty,
        onWriteProtectionLoaded: (wp) => {
          protectionActions.invalidate()
          setModifyUnlocked(!wp?.hash)
          setModifyPwdPrompt(wp?.hash ? { requestKey: {}, value: '', errorKey: '' } : null)
        },
        onRevisionsLoaded: (has) =>
          setRevisionDisplay((prev) => initialMarkupMode(prev, markupPickedRef.current, has)),
        setCompareResult,
        promptDocxPassword: (info) => {
          protectionActions.invalidate()
          setDocPwdPrompt({
            requestKey: {},
            path: info.path,
            name: info.name,
            value: '',
            errorKey: '',
            busy: false,
          })
        },
      }
    },
  }

  const loadFile = $derived.by(() => {
    void [protectionActions]
    return async (result: OpenDocxResult) => {
      bootHandledRef.current = true
      protectionActions.invalidate()
      const outcome = await loadFileImpl(fileCtxRef.current, result)
      // a failed open with no document yet (boot, or the open that superseded the
      // boot open) must land on blank instead of the "Opening…" screen
      if (outcome === 'failed' && !fileCtxRef.current.doc) await newFileImpl(fileCtxRef.current)
      return outcome
    }
  })

  const resetFile = $derived.by(() => {
    void [protectionActions]
    return () => {
      bootHandledRef.current = true
      protectionActions.invalidate()
      return newFileImpl(fileCtxRef.current)
    }
  })

  const commitOpenedFile = $derived.by(() => {
    void [loadFile]
    return async (result: OpenDocxResult) => {
      if (!result) return
      await loadFile(result)
    }
  })

  $effect(() => {
    void []
    return untrack(() =>
      host.onRenamedDocx(({ oldPath, newPath }) => {
        setDoc((prev) =>
          prev && prev.filePath === oldPath
            ? {
                ...prev,
                filePath: newPath,
                fileName: newPath.split(/[\\/]/).pop() ?? prev.fileName,
              }
            : prev,
        )
      }),
    )
  })

  $effect(() => {
    void [commitOpenedFile, editor, loadFile, resetFile]
    return untrack(() => {
      if (!editor) return
      const unsubscribe = host.onOpenDocx((result) => {
        void commitOpenedFile(result)
      })
      // With no pending file the window lands directly in the editor on a blank document
      // (the AI panel carries the generate-from-prompt flow). StrictMode runs the mount
      // effect twice but the pending queues can only be consumed once, so the consume
      // Promise lives in a ref and its result is processed only once.
      bootPendingRef.current ??= Promise.all([
        host.consumePendingOpenDocx(),
        // Still consume the one-shot new-blank flag so it doesn't leak into the next open
        host.consumeNewBlankDoc(),
        host.consumeAiDocContent(),
      ])
      void bootPendingRef.current
        .then(async ([pending, , aiContent]) => {
          if (disposed || editor.isDestroyed || bootHandledRef.current) return
          bootHandledRef.current = true
          // A failed open (corrupt file etc.) falls back to a blank document —
          // otherwise the tab shows "Opening…" forever with only a status-bar
          // line explaining why (github.com/legacyCloud-ai/gladoffice issue #102).
          // 'password': the prompt is up; its cancel path lands on blank instead.
          const outcome = pending ? await loadFile(pending) : 'canceled'
          if (outcome === 'canceled') await resetFile()
          if (aiContent && !pending) {
            // fileCtxRef refreshes per render: wait until resetFile's setDoc landed
            for (let i = 0; i < 100 && !fileCtxRef.current.doc; i++) {
              await new Promise((resolve) => setTimeout(resolve, 20))
            }
            await applyAiDocContentImpl(fileCtxRef.current, aiContent)
          }
        })
        // Open failures also land on a blank document, or the tab stays at "Opening…" forever
        .catch(() => {
          if (disposed || editor.isDestroyed || bootHandledRef.current) return
          bootHandledRef.current = true
          void resetFile().catch(() => {})
        })
      return unsubscribe
    })
  })

  const openFile = $derived.by(() => {
    void [commitOpenedFile]
    return () =>
      runGuardedCandidate(
        () => host.confirmDocumentReplace(),
        () => host.openDocx(),
        commitOpenedFile,
        replacesDocument,
      )
  })

  const newFile = $derived.by(() => {
    void [resetFile]
    return () => {
      if (webHost) {
        window.dispatchEvent(new CustomEvent('gladoffice-new-request', { detail: { kind: 'docs' } }))
        return Promise.resolve(true)
      }
      return runGuardedDocumentAction(() => host.confirmDocumentReplace(), resetFile)
    }
  })

  const openRecent = $derived.by(() => {
    void [commitOpenedFile]
    return (path: string) =>
      runGuardedCandidate(
        () => host.confirmDocumentReplace(),
        () => host.openDocxPath(path),
        commitOpenedFile,
        replacesDocument,
      )
  })

  const save = $derived.by(() => {
    void []
    return (saveAs: boolean, auto = false) => saveImpl(fileCtxRef.current, saveAs, auto)
  })

  const pendingSectionSaveRef = $state({ current: false })

  $effect(() => {
    void [pendingSectionSaveRef.current, doc?.filePath]
    return untrack(() => {
      if (pendingSectionSaveRef.current && doc?.filePath) {
        pendingSectionSaveRef.current = false
        void save(false, true)
      }
    })
  })

  const effectiveSectPrXml = (idx: number): string | null => {
    const sec = sections[idx]
    if (!sec) return null
    if (sec.pendingBreak) return sec.sectPrXml
    const isLast = idx === sections.length - 1
    let xml = sec.sectPrXml
    if (isLast ? sectionDirty : sectionsDirty.includes(idx)) {
      xml = applySectionSettings(xml, (isLast && section) || sec.settings)
      xml = applyTitlePg(xml, isLast ? titlePg : sec.titlePg)
    } else if (isLast && titlePgDirty) {
      xml = applyTitlePg(xml, titlePg)
    }
    if (isLast ? pgNumEdit !== null : pgNumDirtySections.includes(idx)) {
      const pg = isLast ? pgNumEdit : { fmt: sec.pageNumberFmt, start: sec.pageNumberStart }
      xml = applyPageNumType(xml, pg?.fmt, pg?.start)
    }
    return xml
  }

  const insertSectionBreak = $derived.by(() => {
    void [
      editor,
      doc,
      sections,
      activeSection,
      section,
      sectionDirty,
      sectionsDirty,
      titlePg,
      titlePgDirty,
      pgNumEdit,
      pgNumDirtySections,
    ]
    return (
      type: SectionInfo['startType'],
      afterBlockIndex?: number,
      // the AI tool's own section mirror (fresh between renders) and the sectPr copy it chose
      ai?: { sectPr: string; sections: SectionInfo[] },
    ) => {
      if (!editor || !doc) return
      const pmDoc = editor.state.doc
      const live = ai?.sections ?? sections
      // an explicit block (AI tool) targets that block's section instead of the cursor's
      const targetSection =
        afterBlockIndex === undefined
          ? activeSection
          : sectionIndexAtBlock(pmDoc, live, Math.max(afterBlockIndex, 0))
      const target = live[targetSection]
      const sectPrCopy =
        ai?.sectPr ||
        effectiveSectPrXml(targetSection) ||
        applySectionSettings(
          '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>',
          section ?? sections[0]?.settings ?? DEFAULT_SECTION,
        )
      const genXml = `<w:p><w:pPr>${sectPrCopy}</w:pPr></w:p>`
      // an unsaved section's sectPr lives in its own break paragraph: write the
      // type there before the copy goes in (the copy carries the same XML)
      const pendingXml = target?.pendingBreak ? applySectionStartType(target.sectPrXml, type) : null
      if (pendingXml) patchPendingSectPr(editor, live, targetSection, pendingXml)
      const { $head: headPosition } = editor.state.selection
      let pos = headPosition.depth > 0 ? headPosition.after(1) : headPosition.pos
      if (afterBlockIndex !== undefined) {
        pos = 0
        for (let i = 0; i <= afterBlockIndex && i < pmDoc.childCount; i++)
          pos += pmDoc.child(i).nodeSize
      }
      editor
        .chain()
        .focus()
        .insertContentAt(pos, {
          type: 'docProtected',
          attrs: {
            blockType: 'passthrough',
            label: 'Section break paragraph',
            previewText: '',
            genXml,
          },
        })
        .run()
      // the section after the break is terminated by the "original current section sectPr",
      // whose w:type decides how the new section starts: always write the chosen type back
      // (including a nextPage reset, so a leftover continuous from the original section doesn't linger)
      if (pendingXml) {
        setSections((prev) =>
          prev.map((s, i) =>
            i === targetSection ? { ...s, startType: type, sectPrXml: pendingXml } : s,
          ),
        )
      } else if (live.length === 0 || targetSection === live.length - 1) {
        setTrailingStartType(type)
      } else {
        setSections((prev) =>
          prev.map((s, i) => (i === targetSection ? { ...s, startType: type } : s)),
        )
        setSectionsDirty((d) => (d.includes(targetSection) ? d : [...d, targetSection]))
      }
      const labels: Record<SectionInfo['startType'], string> = {
        nextPage: t('appBreakNextPage'),
        continuous: t('appBreakContinuous'),
        evenPage: t('appBreakEvenPage'),
        oddPage: t('appBreakOddPage'),
        // parse-only start type (single-column: acts like next page); the UI never inserts it
        nextColumn: t('appBreakNextPage'),
      }
      if (doc.filePath) {
        pendingSectionSaveRef.current = true
        setStatus(t('appSectionBreakInserted', { type: labels[type] }))
      } else {
        setStatus(t('appSectionBreakPending'))
      }
    }
  })

  const insertSectionBreakRef = {
    get current() {
      return insertSectionBreak
    },
  }

  const numIdFloorRef = { current: 0 }

  const numberingCtxRef = {
    get current(): NumberingContext {
      return {
        editor,
        doc,
        pendingNumbering,
        setPendingNumbering,
        numIdFloorRef,
        setStatus,
        linkStyle: (styleId, numId, ilvl) =>
          setStyleUpserts((prev) => ({
            ...prev,
            [styleId]: {
              ...(prev[styleId] ?? { styleId }),
              styleId,
              pPr: { ...(prev[styleId]?.pPr ?? {}), numPr: { numId, ilvl } },
            },
          })),
      }
    },
  }

  const createCustomListDef = $derived.by(() => {
    void []
    return (levels: CustomNumberingLevel[]) =>
      createCustomListDefImpl(numberingCtxRef.current, levels)
  })

  const allocateListNumId = $derived.by(() => {
    void []
    return (kind: 'bullet' | 'ordered') => allocateListNumIdImpl(numberingCtxRef.current, kind)
  })

  const restartNumbering = $derived.by(() => {
    void []
    return () => restartNumberingImpl(numberingCtxRef.current)
  })

  const continueNumbering = $derived.by(() => {
    void []
    return () => continueNumberingImpl(numberingCtxRef.current)
  })

  let listDialog = $state.raw<ListDialogKind | null>(null)
  const setListDialog = (
    value: ListDialogKind | null | ((previous: ListDialogKind | null) => ListDialogKind | null),
  ): void => {
    listDialog =
      typeof value === 'function'
        ? (value as (previous: ListDialogKind | null) => ListDialogKind | null)(listDialog)
        : value
  }

  let listRecentsEpoch = $state.raw(0)
  const setListRecentsEpoch = (
    value:
      typeof listRecentsEpoch | ((previous: typeof listRecentsEpoch) => typeof listRecentsEpoch),
  ): void => {
    listRecentsEpoch =
      typeof value === 'function'
        ? (value as (previous: typeof listRecentsEpoch) => typeof listRecentsEpoch)(
            listRecentsEpoch,
          )
        : value
  }

  const recentLists = $derived.by(() => {
    void [listRecentsEpoch]
    return (() => ({
      bullets: recentListPresets('bullets'),
      numbers: recentListPresets('numbers'),
      multi: recentListPresets('multi'),
    }))()
  })

  const documentLists = $derived.by(() => {
    void [doc, pendingNumbering.newDefs, editor]
    return (() => {
      if (!doc) return undefined
      const defs = new Map(doc.parsed.numbering)
      for (const d of pendingNumbering.newDefs) {
        const overlay = (
          editor?.storage.listNumbering as { defs?: Map<string, NumberingDef> } | undefined
        )?.defs?.get(d.numId)
        if (overlay) defs.set(d.numId, overlay)
      }
      return documentListPresets(defs.values())
    })()
  })

  const applyDefinedList = $derived.by(() => {
    void [editor]
    return (levels: CustomNumberingLevel[], kind: 'bullets' | 'numbers' | 'multi') => {
      if (!editor) return
      const numId = createCustomListDefImpl(numberingCtxRef.current, levels)
      if (!numId) return
      rememberListPreset(kind, levels)
      setListRecentsEpoch((n) => n + 1)
      const ilvl = editor.isActive('docListItem')
        ? Number(editor.getAttributes('docListItem').ilvl) || 0
        : 0
      editor
        .chain()
        .focus()
        .setNode('docListItem', {
          kind: levels[0]?.numFmt === 'bullet' ? 'bullet' : 'ordered',
          numId,
          ilvl,
        })
        .run()
      setListDialog(null)
    }
  })

  const changeListLevel = $derived.by(() => {
    void [editor]
    return (ilvl: number) => {
      if (editor) changeListLevelImpl(editor, ilvl)
    }
  })

  const listTarget = $derived(listDialog ? currentListTargetImpl(numberingCtxRef.current) : null)

  $effect(() => {
    void [editor, allocateListNumId, createCustomListDef]
    return untrack(() => {
      if (!editor) return
      const storage = editor.storage.autocorrect
      storage.hooks = {
        bulletNumId: () => allocateListNumId('bullet'),
        numberedNumId: (numFmt, pattern, start) => {
          const levels = numberPresetLevels(numFmt, pattern)
          if (start > 1) levels[0] = { ...levels[0], start }
          return createCustomListDef(levels)
        },
      }
      return () => {
        storage.hooks = null
      }
    })
  })

  const fieldValue = $derived.by(() => {
    void [pageInfo, doc]
    return (instr: string): string => {
      const kw = instr.trim().split(/\s+/)[0]?.toUpperCase()
      const now = new Date()
      switch (kw) {
        case 'DATE':
        case 'CREATEDATE':
        case 'SAVEDATE':
          return now.toLocaleDateString('zh-CN')
        case 'TIME':
          return now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
        case 'NUMPAGES':
          return String(pageInfo.total)
        case 'PAGE':
          return String(pageInfo.current)
        case 'FILENAME':
          return doc?.fileName ?? ''
        default:
          return ''
      }
    }
  })

  const insertField = $derived.by(() => {
    void [editor, fieldValue, doc, readMode, isProtected]
    return (instr: string) => {
      if (
        insertInlineField(
          editor,
          instr,
          fieldValue(instr),
          () => !!doc && !readMode && !isProtected,
        )
      ) {
        setStatus(t('appFieldInserted', { instr }))
      }
    }
  })

  const updateFields = $derived.by(() => {
    void [editor, fieldValue]
    return () => {
      if (!editor) return
      const { state, view } = editor
      const jobs: Array<{ from: number; to: number; text: string; marks: readonly PmMark[] }> = []
      state.doc.descendants((node, pos) => {
        if (!node.isText) return
        const mark = node.marks.find((m) => m.type.name === 'instrField')
        if (!mark) return
        const next = fieldValue(String(mark.attrs.instr))
        if (next && next !== node.text) {
          jobs.push({ from: pos, to: pos + node.nodeSize, text: next, marks: node.marks })
        }
      })
      if (jobs.length === 0) {
        setStatus(t('appNoFieldsToUpdate'))
        return
      }
      let tr = state.tr
      for (const j of jobs.sort((a, b) => b.from - a.from)) {
        tr = tr.replaceWith(j.from, j.to, state.schema.text(j.text, [...j.marks]))
      }
      view.dispatch(tr)
      setStatus(t('appFieldsUpdated', { n: jobs.length }))
    }
  })

  $effect(() => {
    void [editor]
    return untrack(() => {
      editorRef.current = editor
      zoteroControllerRef.current = null
    })
  })

  $effect(() => {
    void [setZoteroDocumentData]
    return untrack(() =>
      host.onZoteroRequest(async (request) => {
        try {
          const activeEditor = editorRef.current
          if (!activeEditor) throw new Error('No active GladOffice document')
          const controller =
            zoteroControllerRef.current ??
            new ZoteroDocumentController(activeEditor, {
              get: () => zoteroDocumentDataRef.current,
              set: (value) => {
                setZoteroDocumentData(value)
                setZoteroDocumentDataDirty(true)
              },
            })
          zoteroControllerRef.current = controller
          const result = await controller.handle(request)
          host.respondToZotero({ requestId: request.requestId, ok: true, result })
        } catch (error) {
          host.respondToZotero({
            requestId: request.requestId,
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }),
    )
  })

  $effect(() => {
    void [editor, allocateListNumId]
    return untrack(() => {
      if (!editor) return
      const fill = () => {
        const missing: Array<{ pos: number; attrs: Record<string, unknown> }> = []
        const reuse: Partial<Record<'bullet' | 'ordered', string>> = {}
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name !== 'docListItem') return
          const kind = (node.attrs.kind as 'bullet' | 'ordered') ?? 'bullet'
          if (node.attrs.numId !== null) {
            if (!reuse[kind]) reuse[kind] = String(node.attrs.numId)
            return
          }
          missing.push({ pos, attrs: node.attrs })
        })
        if (missing.length === 0) return
        const idOf: Partial<Record<'bullet' | 'ordered', string | null>> = {}
        let tr = editor.state.tr
        for (const item of missing) {
          const kind = (item.attrs.kind as 'bullet' | 'ordered') ?? 'bullet'
          if (!(kind in idOf)) idOf[kind] = reuse[kind] ?? allocateListNumId(kind)
          const numId = idOf[kind]
          if (numId) tr = tr.setNodeMarkup(item.pos, undefined, { ...item.attrs, numId })
        }
        if (tr.docChanged) editor.view.dispatch(tr)
      }
      editor.on('update', fill)
      return () => {
        editor.off('update', fill)
      }
    })
  })

  function pgNumTargetIsCurrent(): boolean {
    const sub = getActiveSubEditor()
    return (
      !!pgNumTarget &&
      !disposed &&
      doc?.parsed === pgNumTarget.owner &&
      sections[pgNumTarget.index] === pgNumTarget.section &&
      !readMode &&
      !isProtected &&
      !editor.isDestroyed &&
      editor.isEditable &&
      (!sub || (!!hfEditing && sub === hfEditorRef.current?.editor && sub.isEditable))
    )
  }
  const openPgNumModal = $derived.by(() => {
    void [sections, activeSection, hfEditing]
    return () => {
      const sub = getActiveSubEditor()
      const index = Math.min(
        hfEditing && sub === hfEditorRef.current?.editor ? hfEditing.section : activeSection,
        sections.length - 1,
      )
      const sec = sections[index]
      if (!doc || !sec) return
      pgNumTarget = { owner: doc.parsed, section: sec, index }
      if (!pgNumTargetIsCurrent()) {
        pgNumTarget = null
        return
      }
      setPgNumModal({
        fmt: sec?.pageNumberFmt ?? 'decimal',
        start: sec?.pageNumberStart !== undefined ? String(sec.pageNumberStart) : '',
      })
    }
  })

  const applyPgNumFormat = $derived.by(() => {
    void [pgNumModal, sections, pgNumTarget]
    return () => {
      if (!pgNumModal || !pgNumTarget || !pgNumTargetIsCurrent()) return
      const fmt = pgNumModal.fmt === 'decimal' ? undefined : pgNumModal.fmt
      const start =
        pgNumModal.start.trim() === ''
          ? undefined
          : Math.max(0, parseInt(pgNumModal.start, 10) || 0)
      const idx = pgNumTarget.index
      if (idx >= 0) {
        setSections((prev) =>
          prev.map((s, i) =>
            i === idx ? { ...s, pageNumberFmt: fmt, pageNumberStart: start } : s,
          ),
        )
      }
      if (idx < 0 || idx === sections.length - 1) {
        setPgNumEdit({
          ...(fmt !== undefined ? { fmt } : {}),
          ...(start !== undefined ? { start } : {}),
        })
      } else {
        setPgNumDirtySections((d) => (d.includes(idx) ? d : [...d, idx]))
      }
      setPgNumModal(null)
      setStatus(t('appPgNumFormatSet'))
    }
  })

  const exportPdf = $derived.by(() => {
    void []
    return (outPath?: string) => exportPdfImpl(fileCtxRef.current, outPath)
  })

  const exportHtml = $derived.by(() => {
    void []
    return (outPath?: string) => exportHtmlImpl(fileCtxRef.current, outPath)
  })

  const exportImages = $derived.by(() => {
    void []
    return () => exportImagesImpl(fileCtxRef.current)
  })

  const printDoc = $derived.by(() => {
    void []
    return () => printDocImpl(fileCtxRef.current)
  })

  const documentCommands = $derived.by(() => {
    void [exportHtml, printDoc, exportPdf, exportImages]
    // a browser host writes PDF and page-image bytes itself (docs-pdf-export.md)
    const pdfExport = (host as { pdfFromPreview?: boolean }).pdfFromPreview === true
    return (() =>
      createDocumentCommands({
        hasDocument: () => !!fileCtxRef.current.doc,
        print: printDoc,
        ...(pdfExport ? { exportPdf: () => exportPdf(), exportImages: () => exportImages() } : {}),
        exportHtml: () => exportHtml(),
        preferences: () => setShowPreferences(true),
        shortcuts: () => setShowShortcuts(true),
        zoom: (direction) =>
          setZoom((value) => (direction === 0 ? 100 : stepDocsZoom(value, direction))),
        canIndent: () => !!fileCtxRef.current.editor?.isEditable && !getActiveSubEditor(),
        hangingIndent: (direction) => {
          const target = fileCtxRef.current.editor
          if (target) return stepHangingIndent(target, direction)
        },
      }))()
  })

  $effect(() => {
    void [documentCommands]
    return untrack(() => {
      const onKeyDown = (event: KeyboardEvent) => {
        if (!ownsKeyboardEvent(event)) return
        const active = document.activeElement
        const inEditor =
          !active ||
          active === document.body ||
          !!active.closest('.ProseMirror, td[contenteditable]')
        void documentCommands.dispatchShortcut(event, { inEditor })
      }
      window.addEventListener('keydown', onKeyDown)
      return () => window.removeEventListener('keydown', onKeyDown)
    })
  })

  $effect(() => {
    void [exportPdf, exportImages]
    return untrack(() => {
      return exposeLegacyWindow({
        __exportPdf: exportPdf,
        __exportImages: exportImages,
        __openPagePreview: () => setShowPagePreview(true),
      })
    })
  })

  const headlessExportStartedRef = { current: false }

  $effect(() => {
    void [exportPdf, exportHtml]
    return untrack(() => {
      if (headlessExportStartedRef.current) return
      headlessExportStartedRef.current = true
      void (async () => {
        const target = await host.consumeHeadlessExport()
        if (!target) return
        const report = await runHeadlessDocumentExport(
          target.outPath,
          // A failed open falls back to an untitled blank document (filePath
          // null); exporting that would hand the CLI a blank PDF and call it
          // success, so only a document that came from disk counts as ready.
          () => {
            const doc = fileCtxRef.current.doc
            return { opened: typeof doc?.filePath === 'string', failed: doc?.filePath === null }
          },
          target.format === 'html' ? exportHtml : exportPdf,
        )
        host.headlessExportDone(report)
      })()
    })
  })

  $effect(() => {
    void [showPagePreview, pendingExportTick, exportPdf]
    return untrack(() => {
      const pending = pendingMixedExportRef.current
      if (pending === false) return
      if (!showPagePreview) {
        // preview dismissed while the export was parked: settle as canceled
        pendingMixedExportRef.current = false
        pending.resolve(false)
        setStatus(t('appExportPdfCanceled'))
        return
      }
      // The ref keeps holding `pending` while the wait runs; every settle path
      // must claim it (identity check + clear in one sync segment), so a loop
      // superseded by a newer deferral dies silently instead of double-settling
      // or exporting concurrently.
      const claim = () => {
        if (pendingMixedExportRef.current !== pending) return false
        pendingMixedExportRef.current = false
        return true
      }
      const timer = window.setTimeout(async () => {
        // preview pages mount asynchronously; the export needs at least one.
        // Never re-enter exportPdf without a page: the pageless paths would
        // defer again (unbounded loop) or repeat an already-failed direct print.
        for (let i = 0; i < 40 && !options.root()?.querySelector('.pv-page'); i++) {
          await new Promise((r) => window.setTimeout(r, 250))
          if (pendingMixedExportRef.current !== pending) return
          if (!options.root()?.querySelector('.pagination-preview')) {
            if (!claim()) return
            pending.resolve(false)
            setStatus(t('appExportPdfCanceled'))
            return
          }
        }
        if (!claim()) return
        if (!options.root()?.querySelector('.pv-page')) {
          pending.resolve(false)
          setStatus(t('appExportPdfFailed', { error: 'pagination preview produced no pages' }))
          return
        }
        void exportPdf(pending.outPath).then(pending.resolve, () => pending.resolve(false))
      }, 1200)
      return () => window.clearTimeout(timer)
    })
  })

  const closePrintDialog = $derived.by(() => {
    void []
    return () => {
      setShowPrintDialog(false)
      if (printAutoOpenedPreviewRef.current) {
        printAutoOpenedPreviewRef.current = false
        setShowPagePreview(false)
      }
    }
  })

  let notePrompt = $state.raw<NotePrompt | null>(null)
  const setNotePrompt = (
    value: NotePrompt | null | ((previous: NotePrompt | null) => NotePrompt | null),
  ): void => {
    notePrompt =
      typeof value === 'function'
        ? (value as (previous: NotePrompt | null) => NotePrompt | null)(notePrompt)
        : value
  }

  const reviewCtxRef = {
    get current(): ReviewContext {
      return {
        pickComparisonFile: async () => {
          if (webHost) return webHost.pickComparisonFile()
          const other = await host.openDocx()
          if (!other) return null
          if ('needsPassword' in other) throw new Error(t('appDocPwdTitle'))
          return { name: other.name, bytes: await fetchDocBytes(other.dataUrl) }
        },
        editor,
        doc,
        dirtyRef,
        setStatus,
        notePrompt,
        setNotePrompt,
        footnotes,
        endnotes,
        setFootnotes,
        setEndnotes,
        setNotesDirty,
        // a getter into the live mirror, not a render-time reference: AI tool
        // calls run several review actions between renders, and each one must
        // see the previous write (setComments replaces the array)
        get comments() {
          return commentsLiveRef.current
        },
        setComments,
        setCommentsDirty,
        setCommentComposing,
        setShowComments,
        setCommentFocus,
        setInkAnnotations,
        setInksDirty,
        setCompareResult,
      }
    },
  }

  const insertNote = $derived.by(() => {
    void []
    return (kind: 'footnote' | 'endnote') => {
      setNotePrompt({ kind })
    }
  })

  const editNote = $derived.by(() => {
    void []
    return (kind: 'footnote' | 'endnote', id: string) => {
      setNotePrompt({ kind, id })
    }
  })

  const submitNote = $derived.by(() => {
    void []
    return (text: string) => submitNoteImpl(reviewCtxRef.current, text)
  })

  const deleteNote = $derived.by(() => {
    void []
    return (kind: 'footnote' | 'endnote', id: string) =>
      deleteNoteImpl(reviewCtxRef.current, kind, id)
  })

  $effect(() => {
    void [editor, comments]
    return untrack(() => {
      if (!editor) return
      const done = new Set(comments.filter((c) => c.done).map((c) => c.id))
      editor.view.dispatch(editor.state.tr.setMeta(resolvedCommentsPluginKey, done))
    })
  })

  const cancelNewComment = $derived.by(() => {
    void []
    return () => cancelNewCommentImpl(reviewCtxRef.current)
  })

  const startNewComment = $derived.by(() => {
    void []
    return () => startNewCommentImpl(reviewCtxRef.current)
  })

  const submitNewComment = $derived.by(() => {
    void []
    return (text: string) => submitNewCommentImpl(reviewCtxRef.current, text)
  })

  const replyToComment = $derived.by(() => {
    void []
    return (parentId: string, text: string) =>
      replyToCommentImpl(reviewCtxRef.current, parentId, text)
  })

  const editComment = $derived.by(() => {
    void []
    return (id: string, text: string) => editCommentImpl(reviewCtxRef.current, id, text)
  })

  const resolveComment = $derived.by(() => {
    void []
    return (id: string, done: boolean) => resolveCommentImpl(reviewCtxRef.current, id, done)
  })

  const deleteComment = $derived.by(() => {
    void []
    return (id: string) => deleteCommentImpl(reviewCtxRef.current, id)
  })

  const handleRevision = $derived.by(() => {
    void []
    return (action: 'accept' | 'reject', all: boolean) =>
      handleRevisionImpl(reviewCtxRef.current, action, all)
  })

  const addInk = $derived.by(() => {
    void []
    return (annotation: InkAnnotation) => addInkImpl(reviewCtxRef.current, annotation)
  })

  const removeInks = $derived.by(() => {
    void []
    return (ids: string[]) => removeInksImpl(reviewCtxRef.current, ids)
  })

  const clearInks = $derived.by(() => {
    void []
    return () => clearInksImpl(reviewCtxRef.current)
  })

  const compareWithFile = $derived.by(() => {
    void []
    return () => compareWithFileImpl(reviewCtxRef.current)
  })

  const markupExtra = $derived.by(() => {
    void [comments, revisionDisplay]
    return (() =>
      revisionDisplay !== 'simple' && comments.some((c) => !c.parentId && !c.done)
        ? MARKUP_AREA_W
        : 0)()
  })

  const rawFitWidth = $derived.by(() => {
    void [section, markupExtra]
    return () => {
      if (!section) return null
      const scroller = options.root()?.querySelector('.editor-scroll')
      if (!scroller) return null
      return ((scroller.clientWidth - 48) / (twipsToPx(section.pageWidth) + markupExtra)) * 100
    }
  })

  const lastFitRef: { current: { mode: ZoomFitMode; value: number } | null } = { current: null }

  const zoomLiveRef = { current: untrack(() => zoom) }

  $effect(() => {
    void [zoom]
    return untrack(() => {
      zoomLiveRef.current = zoom
    })
  })

  const fitZoomFor = $derived.by(() => {
    void [section, markupExtra]
    return (mode: ZoomFitMode): number | null => {
      if (!section) return null
      const scroller = options.root()?.querySelector('.editor-scroll')
      if (!scroller) return null
      const pad = 48
      const wFit =
        ((scroller.clientWidth - pad) / (twipsToPx(section.pageWidth) + markupExtra)) * 100
      const hFit = ((scroller.clientHeight - pad) / twipsToPx(section.pageHeight)) * 100
      const textW = twipsToPx(section.pageWidth - section.marginLeft - section.marginRight)
      const tFit = ((scroller.clientWidth - pad) / (textW + markupExtra)) * 100
      // whole page = the entire page visible, so it must fit both dimensions;
      // floor, not round: rounding up would push the page past the pane edge
      const next = mode === 'width' ? wFit : mode === 'text' ? tFit : Math.min(wFit, hFit)
      return clampDocsZoom(Math.floor(next))
    }
  })

  const zoomFit = $derived.by(() => {
    void [fitZoomFor]
    return (mode: ZoomFitMode) => {
      const applied = fitZoomFor(mode)
      if (applied == null) return
      lastFitRef.current = { mode, value: applied }
      setZoom(applied)
    }
  })

  $effect(() => {
    void [doc, zoomFit, rawFitWidth]
    return untrack(() => {
      const el = options.root()?.querySelector('.editor-scroll')
      if (!doc || !el) return
      let lastWidth = -1
      const ro = new ResizeObserver(() => {
        const raw = rawFitWidth()
        if (raw == null) return
        const widthChanged = el.clientWidth !== lastWidth
        lastWidth = el.clientWidth
        const lf = lastFitRef.current
        if (lf != null && Math.abs(zoomLiveRef.current - lf.value) <= 0.5) {
          zoomFit(lf.mode) // fit mode: follow the container in the user's chosen fit
          return
        }
        // The overflow test uses the uncapped ratio: a manual zoom that still
        // fits (or is smaller than fit) is the user's choice and must be kept.
        // A height-only change (a classic horizontal scrollbar appearing for the
        // zoomed-in page) must not clamp a zoom the user just chose.
        if (!widthChanged || zoomLiveRef.current <= raw + 0.5) return
        zoomFit('width')
      })
      ro.observe(el)
      return () => ro.disconnect()
    })
  })

  $effect(() => {
    void [doc, markupExtra, rawFitWidth, zoomFit]
    return untrack(() => {
      if (!doc) return
      const raw = rawFitWidth()
      if (raw == null) return
      const lf = lastFitRef.current
      if (lf != null && Math.abs(zoomLiveRef.current - lf.value) <= 0.5) zoomFit(lf.mode)
      else if (zoomLiveRef.current > raw + 0.5) zoomFit('width')
    })
  })

  const preReadZoomRef: {
    current: {
      zoom: number
      fit: { mode: ZoomFitMode; value: number } | null
    } | null
  } = { current: null }

  $effect(() => {
    void [readMode]
    return untrack(() => {
      if (readMode) {
        preReadZoomRef.current = { zoom: zoomLiveRef.current, fit: lastFitRef.current }
        lastFitRef.current = null
        zoomLiveRef.current = 100
        setZoom(100)
      } else if (preReadZoomRef.current) {
        const prev = preReadZoomRef.current
        preReadZoomRef.current = null
        lastFitRef.current = prev.fit
        zoomLiveRef.current = prev.zoom
        setZoom(prev.zoom)
      }
    })
  })

  const noteStyleOf = $derived.by(() => {
    void [doc]
    return (() => {
      const cache = new Map<string, ReturnType<typeof resolveNoteStyle>>()
      return (note?: Pick<NoteInfo, 'styleId' | 'spacing' | 'richParas'>) => {
        const runStyle = noteRunStyle(note?.richParas)
        const key = `${note?.styleId ?? ''}|${JSON.stringify(note?.spacing ?? null)}|${runStyle.fontFamily ?? ''}|${runStyle.sizeHalfPoints ?? ''}`
        let v = cache.get(key)
        if (!v) {
          v = doc
            ? { ...resolveNoteStyle(doc.parsed, note?.styleId, note?.spacing), ...runStyle }
            : {}
          cache.set(key, v)
        }
        return v
      }
    })()
  })

  const noteRenderInfoOf = $derived.by(() => {
    void [footnotes, endnotes, noteStyleOf]
    return (() => {
      const cache = new Map<
        string,
        { height: number; lineHeightPx: number; fontSizePt: number; fontFamily?: string }
      >()
      return (
        fn: NoteInfo | undefined,
        no: number,
        sec: SectionSettings,
        kind: NoteKind,
      ): { height: number; lineHeightPx: number; fontSizePt: number; fontFamily?: string } => {
        const contentW = twipsToPx(sec.pageWidth - sec.marginLeft - sec.marginRight)
        const key = `${kind}|${fn?.id ?? ''}|${no}|${Math.round(contentW)}|${fn?.styleId ?? ''}|${fn?.text ?? ''}`
        let v = cache.get(key)
        if (!v) {
          const style = noteStyleOf(fn)
          const lineHeightPx = noteLineHeightPx(sec.docGrid, style)
          const fontSizePt = style.sizeHalfPoints ? style.sizeHalfPoints / 2 : 10
          const fontFamily = style.fontFamily ? cssFontFamily(style.fontFamily) : undefined
          const height =
            measureNoteHeightDom(
              {
                no,
                text: fn?.text ?? '',
                ...(fn?.richParas ? { richParas: fn.richParas } : {}),
                ...(fn?.noRefMark ? { noRefMark: true as const } : {}),
              },
              kind,
              contentW,
              lineHeightPx,
              fontSizePt,
              fontFamily,
            ) ??
            estimateFootnoteHeight(
              fn?.text ?? '',
              contentW,
              sec.docGrid,
              undefined,
              style,
              fn?.richParas,
            )
          v = { height, lineHeightPx, fontSizePt, ...(fontFamily ? { fontFamily } : {}) }
          cache.set(key, v)
        }
        return v
      }
      // note-list deps only reset the cache (keys carry the note text, but
      // formatting-only edits keep it — a fresh map re-measures them)
    })()
  })

  const noteNo = $derived.by(() => {
    void [doc]
    return (kind: 'footnote' | 'endnote', id: string, index: number): number =>
      doc?.parsed.noteNumbers?.[`${kind}:${id}`] ?? index + 1
  })

  const footnoteBandsOf = $derived.by(() => {
    void [footnotes, sections, section, noteRenderInfoOf, noteNo]
    return (b: Block): Array<{ heightPx: number }> => {
      const runs = blockNoteScanRuns(b)
      if (runs.length === 0 || footnotes.length === 0) return []
      const noOf = new Map(footnotes.map((f, i) => [f.id, noteNo('footnote', f.id, i)]))
      const bands: Array<{ heightPx: number }> = []
      for (const run of runs) {
        if (run.noteRef?.kind !== 'footnote') continue
        const sec =
          sections.find((s) => (b.docxIndex ?? 0) <= s.lastBlockIndex)?.settings ?? section
        if (!sec) continue
        const fn = footnotes.find((f) => f.id === run.noteRef!.id)
        bands.push({
          heightPx: noteRenderInfoOf(fn, noOf.get(run.noteRef!.id) ?? 0, sec, 'footnote').height,
        })
      }
      // the once-per-page separator is charged by the pagination engine, not per block
      return bands
    }
  })

  const gridPitchPt = $derived.by(() => {
    void [sections]
    return (() => docGridPitchPt(sections))()
  })

  const mixedGridPitchPt = $derived.by(() => {
    void [sections, gridPitchPt]
    return (() => {
      if (gridPitchPt != null) return null
      for (const s of sections) {
        const p = sectionGridPitchPt(s)
        if (p != null) return p
      }
      return null
    })()
  })

  const charSpacePt = $derived.by(() => {
    void [sections]
    return (() => docCharSpacePt(sections))()
  })

  const hfPhantom = $derived.by(() => {
    void [doc, pageColor]
    return (() => (doc && pageColor ? hfPhantomSpec(doc.parsed) : null))()
  })

  const singleHfPx = $derived.by(() => {
    void [section, hfResolveAt, hfPhantom, titlePg, hfMeasureEpoch]
    return ((): SectionHfHeights => {
      if (!section) return { headerPx: 0, footerPx: 0 }
      const contentW = twipsToPx(section.pageWidth - section.marginLeft - section.marginRight)
      const h = hfLayoutResolved('header', hfResolveAt(0, 'header', 'default'), hfPhantom)
      const f = hfResolveAt(0, 'footer', 'default')
      const hFirst = hfLayoutResolved('header', hfResolveAt(0, 'header', 'first'), hfPhantom)
      const fFirst = hfResolveAt(0, 'footer', 'first')
      return {
        headerPx: hfReservedHeightPx('header', h.value, contentW, h.images, hfHeaderGeom(section)),
        footerPx: hfReservedHeightPx('footer', f.value, contentW, f.images),
        // live titlePg: the first page draws the live first-page variant (pageHfOf),
        // so its reserved heights track the live state, not the parsed parts
        ...(titlePg
          ? {
              firstHeaderPx: hfReservedHeightPx(
                'header',
                hFirst.value,
                contentW,
                hFirst.images,
                hfHeaderGeom(section),
              ),
              firstFooterPx: hfReservedHeightPx('footer', fFirst.value, contentW, fFirst.images),
            }
          : {}),
      }
      // hfMeasureEpoch: re-measure once the doc-scoped styles have committed
    })()
  })

  const effTopSingle = $derived(section ? effectiveTopPx(section, singleHfPx.headerPx) : 0)

  const effBottomSingle = $derived(section ? effectiveBottomPx(section, singleHfPx.footerPx) : 0)

  const canvasSection = $derived(sections[0]?.settings ?? section)

  const canvasBox = $derived(canvasSection ? sectionPageBox(canvasSection) : null)

  const canvasTop = $derived(
    section ? canvasContentTopPx(sections, section, singleHfPx.headerPx) : 0,
  )

  const canvasBottom = $derived(
    canvasSection ? effectiveBottomPx(canvasSection, singleHfPx.footerPx) : 0,
  )

  const singleFirstContentH = $derived.by(() => {
    void [section, singleHfPx]
    return (() => {
      if (!section || singleHfPx.firstHeaderPx === undefined) return undefined
      return (
        twipsToPx(section.pageHeight) -
        effectiveTopPx(section, singleHfPx.firstHeaderPx) -
        effectiveBottomPx(section, singleHfPx.firstFooterPx ?? 0)
      )
    })()
  })

  const hfHeightsOf = $derived.by(() => {
    void [hfState, hfPhantom, titlePg, hfMeasureEpoch]
    return (secs: SectionInfo[]): SectionHfHeights[] => {
      // pending section breaks make `secs` differ from the saved list: resolve against them
      const liveState: HfSectionState = { ...hfState, sections: secs }
      return secs.map((s, i) => {
        const set = s.settings
        const contentW = twipsToPx(set.pageWidth - set.marginLeft - set.marginRight)
        const strip = (kind: 'header' | 'footer', variant: HfView) =>
          hfLayoutResolved(kind, resolveHf(liveState, i, kind, variant), hfPhantom)
        const pick = (kind: 'header' | 'footer') => strip(kind, 'default').value
        const imagesOf = (kind: 'header' | 'footer') => strip(kind, 'default').images
        // titlePg first-page variant: the section's first page renders these
        // strips (pageHfOf), so its slice capacity must match. A lone section
        // draws the live first-page state, so its capacity tracks the toggle too.
        const firstOn = secs.length === 1 ? titlePg : s.titlePg
        const firstPart = (kind: 'header' | 'footer') => strip(kind, 'first').value
        const firstImagesOf = (kind: 'header' | 'footer') => strip(kind, 'first').images
        return {
          headerPx: hfReservedHeightPx(
            'header',
            pick('header'),
            contentW,
            imagesOf('header'),
            hfHeaderGeom(set),
          ),
          footerPx: hfReservedHeightPx('footer', pick('footer'), contentW, imagesOf('footer')),
          ...(firstOn
            ? {
                firstHeaderPx: hfReservedHeightPx(
                  'header',
                  firstPart('header'),
                  contentW,
                  firstImagesOf('header'),
                  hfHeaderGeom(set),
                ),
                firstFooterPx: hfReservedHeightPx(
                  'footer',
                  firstPart('footer'),
                  contentW,
                  firstImagesOf('footer'),
                ),
              }
            : {}),
        }
      })
    }
  })

  const defaultParaStyle = $derived.by(() => {
    void [doc]
    return (() =>
      doc
        ? [...doc.parsed.styles.values()].find((s) => s.type === 'paragraph' && s.isDefault)
        : undefined)()
  })

  const blockByDocxIndex = $derived.by(() => {
    void [doc]
    return (() => {
      const m = new Map<number, Block>()
      for (const b of doc?.parsed.blocks ?? [])
        if (b.docxIndex !== null && !m.has(b.docxIndex)) m.set(b.docxIndex, b)
      return m
    })()
  })

  const blockMetaOf = $derived.by(() => {
    void [doc, blockByDocxIndex, defaultParaStyle, footnoteBandsOf]
    return (docxIndex: number): BlockMeta | undefined => {
      const b = blockByDocxIndex.get(docxIndex)
      if (!b) return undefined
      if (b.type === 'table') {
        // notes referenced inside cells reserve their page-bottom area like a
        // paragraph's: the slicer charges them to the rows holding the marks
        const fnBands = footnoteBandsOf(b)
        const fnExtra = fnBands.reduce((s, band) => s + band.heightPx, 0)
        const styleKeepNext = (id: string) => doc?.parsed.styles.get(id)?.display?.keepNext === true
        const xml = b.originalXml ?? ''
        const flagged =
          /tblHeader|cantSplit|keepNext|<w:trHeight\b/.test(xml) ||
          [...xml.matchAll(/<w:pStyle w:val="([^"]+)"/g)].some((m) => styleKeepNext(m[1]))
        const modern = (doc?.parsed.compatibilityMode ?? 0) >= 15
        if (!flagged && fnExtra === 0 && !modern) return undefined
        return {
          ...(flagged ? { tableRowFlags: tableRowFlags(xml, styleKeepNext) } : {}),
          ...(modern ? { modernTableHeaders: true } : {}),
          ...(fnExtra > 0 ? { footnoteExtraPx: fnExtra, footnoteBands: fnBands } : {}),
        }
      }
      const styleDisplay = (b.styleId ? doc?.parsed.styles.get(b.styleId) : defaultParaStyle)
        ?.display
      const flags = paraPaginationMeta(b.format, styleDisplay)
      const fnBands = footnoteBandsOf(b)
      const fnExtra = fnBands.reduce((s, band) => s + band.heightPx, 0)
      if (!flags && fnExtra === 0) return undefined
      return {
        ...flags,
        ...(fnExtra > 0 ? { footnoteExtraPx: fnExtra, footnoteBands: fnBands } : {}),
      }
    }
  })

  const pageFootnotesOf = $derived.by(() => {
    void [doc, blockByDocxIndex, footnotes, sections, section, noteRenderInfoOf, noteNo]
    return (blocks: BlockBox[], slices: PageSlice[]): PageNoteItem[][] => {
      const out: PageNoteItem[][] = slices.map(() => [])
      if (!doc || footnotes.length === 0 || !section) return out
      const noOf = new Map(footnotes.map((f, i) => [f.id, noteNo('footnote', f.id, i)]))
      for (const b of blocks) {
        if (b.docxIndex === undefined) continue
        const pb = blockByDocxIndex.get(b.docxIndex)
        if (!pb) continue
        const ids = blockNoteScanRuns(pb)
          .filter((r) => r.noteRef?.kind === 'footnote')
          .map((r) => r.noteRef!.id)
        if (ids.length === 0) continue
        const blockPage = pageAt(slices, b.top + 0.5) - 1
        const sec = sections.find((s) => b.docxIndex! <= s.lastBlockIndex)?.settings ?? section
        for (let ri = 0; ri < ids.length; ri++) {
          const id = ids[ri]
          const fn = footnotes.find((f) => f.id === id)
          if (!fn) continue
          // notes go to the page holding their reference line (a split
          // paragraph spreads its notes like Word); marker offsets were
          // resolved into noteBands (run order) by applyBlockMeta
          const band = b.noteBands?.length === ids.length ? b.noteBands[ri] : undefined
          const page = band
            ? pageAt(slices, b.top + (b.spaceBeforePx ?? 0) + band.offset + 0.5) - 1
            : blockPage
          const info = noteRenderInfoOf(fn, noOf.get(id) ?? 0, sec, 'footnote')
          out[page]?.push({
            no: noOf.get(id) ?? 0,
            id,
            text: fn.text,
            ...(fn.richParas ? { richParas: fn.richParas } : {}),
            ...(fn.noRefMark ? { noRefMark: true as const } : {}),
            height: info.height,
            lineHeightPx: info.lineHeightPx,
            fontSizePt: info.fontSizePt,
            ...(info.fontFamily ? { fontFamily: info.fontFamily } : {}),
          })
        }
      }
      return out
    }
  })

  const endnoteItems = $derived.by<PageNoteItem[]>(() => {
    void [endnotes, sections, section, noteRenderInfoOf, noteNo]
    return (() => {
      if (!section || endnotes.length === 0) return []
      const sec = sections[sections.length - 1]?.settings ?? section
      return endnotes.map((n, i) => {
        const no = noteNo('endnote', n.id, i)
        const info = noteRenderInfoOf(n, no, sec, 'endnote')
        return {
          no,
          id: n.id,
          text: n.text,
          ...(n.richParas ? { richParas: n.richParas } : {}),
          ...(n.noRefMark ? { noRefMark: true as const } : {}),
          height: info.height,
          lineHeightPx: info.lineHeightPx,
          fontSizePt: info.fontSizePt,
          ...(info.fontFamily ? { fontFamily: info.fontFamily } : {}),
        }
      })
    })()
  })

  const colMode = $derived.by<'none' | 'uniform' | 'mixed'>(() => {
    void [sections]
    return (() => {
      if (sections.length === 0) return 'none'
      if (!sections.some((s) => sectionColumns(s) > 1)) return 'none'
      const g0 = sectionColGeom(sections[0])
      const uniform =
        !sections.some(sectionBidi) &&
        // a same-count nextColumn boundary advances a column and a continuous one
        // balances the closed columns mid-page — whole-page CSS multicol can't
        // paint either, so such documents go through mixed mode
        !sections.some(
          (s, i) => i > 0 && (s.startType === 'nextColumn' || s.startType === 'continuous'),
        ) &&
        sections.every((s) => {
          const g = sectionColGeom(s)
          return (
            g.cols === g0.cols &&
            g.cols > 1 &&
            g.equalWidth &&
            Math.abs(g.colWidthPx - g0.colWidthPx) < 0.5 &&
            Math.abs(g.gapPx - g0.gapPx) < 0.5
          )
        })
      return uniform ? 'uniform' : 'mixed'
    })()
  })

  const colFlow = $derived.by(() => {
    void [colMode, sections]
    return (() => (colMode === 'uniform' ? sectionColGeom(sections[0]) : null))()
  })

  const hasVAlign = $derived.by(() => {
    void [sections]
    return (() =>
      sections.some((s) => s.settings.vAlign === 'center' || s.settings.vAlign === 'bottom'))()
  })

  const hasVertical = $derived.by(() => {
    void [sections]
    return (() => sections.some((s) => sectionVertical(s.settings)))()
  })

  const measureSingleFlow = $derived.by(() => {
    void [colMode, hasVAlign, hasVertical, mirrorMargins, viewMode]
    return function run<T>(pm: HTMLElement, fn: () => T): T {
      if (
        (colMode === 'none' && !hasVAlign && !hasVertical && !mirrorMargins) ||
        viewMode !== 'print'
      )
        return fn()
      pm.classList.add('measuring-columns')
      try {
        return fn()
      } finally {
        pm.classList.remove('measuring-columns')
      }
    }
  })

  const colGeomsFor = $derived.by(() => {
    void [colMode, viewMode]
    return (geoms: SectionGeom[]): SectionGeom[] => {
      if (colMode !== 'none' && viewMode === 'print') return geoms
      for (const g of geoms) if (g.cols) g.cols = undefined
      return geoms
    }
  })

  const headingPages = $derived.by(() => {
    void [
      editor,
      section,
      sections,
      delSectBreaks,
      zoom,
      blockMetaOf,
      canvasTop,
      effTopSingle,
      effBottomSingle,
      singleFirstContentH,
      hfHeightsOf,
      measureSingleFlow,
      colGeomsFor,
    ]
    return (): number[] | null => {
      if (!editor || !section) return null
      const pm = options.root()?.querySelector('.editor-scroll .ProseMirror') as HTMLElement | null
      if (!pm) return null
      const factor = zoom / 100
      const { mBlocks, slices, secs } = measureSingleFlow(pm, () => {
        const origin = pm.getBoundingClientRect().top + canvasTop * factor
        const { blocks, totalHeight, sectBreaks } = measureBlocks(pm, origin, factor)
        const live = liveSections(sections, blocks, sectBreaks, delSectBreaks)
        let s: PageSlice[]
        // same row-split mode as the canvas pass, or TOC page numbers drift
        const splitOut: SliceOutputs = { rowSplits: [] }
        if (live.length > 0) {
          assignSections(blocks, live)
          s = sliceWithLineSplit(
            blocks,
            colGeomsFor(sectionGeoms(live, hfHeightsOf(live))),
            totalHeight,
            factor,
            blockMetaOf,
            splitOut,
          )
        } else {
          const contentH = twipsToPx(section!.pageHeight) - effTopSingle - effBottomSingle
          s = sliceWithLineSplit(
            blocks,
            [
              {
                contentHeight: contentH,
                forceBreak: false,
                ...(singleFirstContentH !== undefined
                  ? { firstContentHeight: singleFirstContentH }
                  : {}),
              },
            ],
            totalHeight,
            factor,
            blockMetaOf,
            splitOut,
          )
        }
        return { mBlocks: blocks, slices: s, secs: live }
      })
      // same page-number algorithm as the footer path (w:pgNumType start offsets apply to single-section docs too)
      const nums = secs.length > 0 ? pageNumbers(slices, secs) : slices.map((_, i) => i + 1)
      const byEl = new Map(mBlocks.filter((b) => b.el).map((b) => [b.el as HTMLElement, b.top]))
      const pages: number[] = []
      for (const h of collectHeadings(editor.state.doc, editor.storage.listNumbering?.styles)) {
        const dom = editor.view.nodeDOM(h.pos) as HTMLElement | null
        const top = dom ? byEl.get(dom) : undefined
        const idx = top === undefined ? 1 : pageAt(slices, top + 1)
        pages.push(nums[Math.min(Math.max(idx, 1), nums.length) - 1] ?? idx)
      }
      return pages
    }
  })

  const paginationContext = $derived.by<PaginationContext>(() => {
    void [
      doc,
      section,
      sections,
      zoom,
      editor,
      viewMode,
      readMode,
      blockMetaOf,
      pageFootnotesOf,
      endnoteItems,
      editNote,
      canvasTop,
      effTopSingle,
      effBottomSingle,
      singleFirstContentH,
      singleHfPx,
      hfHeightsOf,
      measureSingleFlow,
      colGeomsFor,
      header,
      footer,
      hfVariants,
      titlePg,
      evenOddHf,
      mirrorMargins,
      hfState,
      hfSections,
      hfResolveAt,
      comments,
      // display-mode toggles reflow the text (No Markup hides deletions) and gate
      // the change bars, but dispatch no doc change: remeasure must follow them
      revisionDisplay,
      delSectBreaks,
      pendingWatermarkImage,
      colMode,
      hasVertical,
      watermarkDirty,
    ]
    return untrack(() => {
      return {
        scroller: scrollContainerRef.current,
        doc,
        section,
        setPageInfo,
        setLastPageNo,
        pageLayoutRef,
        zoom,
        canvasTop,
        sections,
        effTopSingle,
        effBottomSingle,
        editor,
        viewMode,
        hasVertical,
        measureSingleFlow,
        delSectBreaks,
        endnoteItems,
        hfHeightsOf,
        colGeomsFor,
        blockMetaOf,
        singleFirstContentH,
        mirrorMargins,
        locateCaretPageRef,
        dirtyRef,
        readMode,
        pageFootnotesOf,
        hfSections,
        hfResolveAt,
        pendingWatermarkImage,
        watermarkDirty,
        titlePg,
        evenOddHf,
        singleHfPx,
        colMode,
        editNote,
        comments,
        marginHandlersRef,
        setEndnotesAreaTop,
        setGapNoteIds,
        setHfMeasureEpoch,
      }
    })
  })

  $effect(() => {
    void [editor, sections, mirrorMargins]
    return untrack(() => {
      if (!editor || sections.length === 0) {
        setActiveSection(0)
        return
      }
      const locateSection = () => {
        const { $head: headPosition } = editor.state.selection
        const topIndex = headPosition.depth > 0 ? headPosition.index(0) : 0
        setActiveSection(sectionIndexAtBlock(editor.state.doc, sections, topIndex))
        if (!mirrorMargins) return
        const layout = pageLayoutRef.current
        const el = headPosition.depth > 0 ? editor.view.nodeDOM(headPosition.before(1)) : null
        // a fresh layout decoration redraws the node, so the measured element may be
        // the block's previous DOM: fall back to its data-idx identity
        const idx = el instanceof HTMLElement ? el.dataset.idx : undefined
        const block =
          layout && el
            ? layout.blocks.find(
                (b) => b.el === el || (idx !== undefined && String(b.docxIndex) === idx),
              )
            : undefined
        setCaretPageNo(
          block && layout
            ? (pageNumbers(layout.slices, layout.sections as SectionInfo[])[
                pageAt(layout.slices, block.top + 1) - 1
              ] ?? 1)
            : 1,
        )
      }
      locateCaretPageRef.current = locateSection
      locateSection()
      editor.on('selectionUpdate', locateSection)
      return () => {
        editor.off('selectionUpdate', locateSection)
      }
    })
  })

  let wordCount = $state.raw(0)
  const setWordCount = (
    value: typeof wordCount | ((previous: typeof wordCount) => typeof wordCount),
  ): void => {
    wordCount =
      typeof value === 'function'
        ? (value as (previous: typeof wordCount) => typeof wordCount)(wordCount)
        : value
  }

  let revisionCount = $state.raw(0)
  const setRevisionCount = (
    value: typeof revisionCount | ((previous: typeof revisionCount) => typeof revisionCount),
  ): void => {
    revisionCount =
      typeof value === 'function'
        ? (value as (previous: typeof revisionCount) => typeof revisionCount)(revisionCount)
        : value
  }

  $effect(() => {
    void [editor, doc, docLoading]
    return untrack(() => {
      if (!editor) return
      let timer = 0
      const refresh = () => {
        timer = 0
        setWordCount(wordCountOfDoc(editor.state.doc))
        setRevisionCount(doc ? revisionCountOfDoc(editor.state.doc) : 0)
      }
      const onUpdate = () => {
        if (!timer) timer = window.setTimeout(refresh, WORD_COUNT_THROTTLE_MS)
      }
      refresh()
      editor.on('update', onUpdate)
      return () => {
        window.clearTimeout(timer)
        editor.off('update', onUpdate)
      }
    })
  })

  const openStats = $derived.by(() => {
    void [editor, zoom, pageInfo.total]
    return () => {
      if (!editor) return
      const text = documentTextForWordCount(editor.state.doc)
      const pm = options.root()?.querySelector('.ProseMirror')
      const zoomFactor = zoom / 100
      let lines = 0
      if (pm) {
        for (const el of Array.from(pm.children) as HTMLElement[]) {
          const cs = getComputedStyle(el)
          let lh = parseFloat(cs.lineHeight)
          if (!Number.isFinite(lh) || lh <= 0) lh = (parseFloat(cs.fontSize) || 15) * 1.2
          lines += Math.max(1, Math.round(el.getBoundingClientRect().height / zoomFactor / lh))
        }
      }
      // Word's paragraph figure counts non-empty paragraphs, including those
      // inside table cells (descendants, not just top-level children)
      let paragraphs = 0
      editor.state.doc.descendants((node) => {
        if (node.isTextblock && documentTextForWordCount(node).trim() !== '') paragraphs++
        return true
      })
      setStats({
        pages: pageInfo.total,
        words: countWords(text),
        asianChars: asianCharCount(text),
        nonAsianWords: nonAsianWordCount(text),
        charsNoSpace: text.replace(/\s/g, '').length,
        charsWithSpace: text.replace(/\n/g, '').length,
        paragraphs,
        lines,
      })
    }
  })

  const runAiProofread = $derived.by(() => {
    void []
    return () => {
      if (
        disposed ||
        options.active?.() === false ||
        !doc ||
        readMode ||
        isProtected ||
        !editor.isEditable ||
        !options.aiAvailable?.()
      )
        return
      if (
        localStorage.getItem(AI_REWRITE_ACK_KEY) !== '1' &&
        !window.confirm(t('ribbonAiRewriteConfirm'))
      )
        return
      localStorage.setItem(AI_REWRITE_ACK_KEY, '1')
      launchAgent('send-preset', { presetId: 'docs.proofread' })
    }
  })

  const anyDirtyRef = {
    get current() {
      return hasUnsavedChanges
    },
  }

  let acknowledgedSave = $state.raw<DocumentSaveSnapshot | null>(null)
  const pendingSerializations: Array<{ bytes: Uint8Array; receipt: DocumentSaveReceipt }> = []
  const receipts = new WeakMap<
    DocumentSaveReceipt,
    { snapshot: DocumentSaveSnapshot; sequence: number }
  >()
  let receiptSequence = 0
  let acknowledgedSequence = 0
  function issueSaveReceipt(snapshot: DocumentSaveSnapshot): DocumentSaveReceipt {
    const receipt = Object.freeze({}) as DocumentSaveReceipt
    receipts.set(receipt, { snapshot, sequence: ++receiptSequence })
    return receipt
  }
  function snapshotFor(context: FileActionContext): DocumentSaveSnapshot {
    const sub = activeDraft
    const draft: DocumentDraftSnapshot | null =
      sub && sub.owner === context.doc?.parsed && !sub.editor.isDestroyed
        ? {
            editor: sub.editor,
            body: sub.editor.state.doc,
            dirty: !sub.editor.state.doc.eq(sub.baseline),
          }
        : null
    return captureDocumentSaveSnapshot(context, draft)
  }
  function captureSaveReceipt(): DocumentSaveReceipt | null {
    if (disposed || editor.isDestroyed || !doc) return null
    editor.view.dispatch(closeHistory(editor.state.tr))
    return issueSaveReceipt(snapshotFor(fileCtxRef.current))
  }
  const hasUnsavedChanges = $derived.by(() => {
    void editorEpoch
    const context = fileCtxRef.current
    return acknowledgedSave && acknowledgedSave.owner === context.doc?.parsed
      ? !documentSaveSnapshotsEqual(acknowledgedSave, snapshotFor(context))
      : isDocDirty(context)
  })
  async function initializeDocument(input: {
    file: Pick<OfficeFile, 'id' | 'name'>
    docxBytes: Uint8Array
    parsed: ParsedDocFull
    document?: JSONContent
    isCurrent?: () => boolean
  }): Promise<boolean> {
    const isCurrent = () => !disposed && !editor.isDestroyed && input.isCurrent?.() !== false
    if (!isCurrent()) return false
    bootHandledRef.current = true
    const generation = ++preparedGeneration
    preparedLoading = true
    editor.setEditable(false)
    try {
      protectionActions.invalidate()
      const outcome = await loadFileImpl(
        fileCtxRef.current,
        {
          path: input.file.id,
          name: input.file.name,
          hash: input.file.id,
          dataUrl: '',
        },
        { bytes: input.docxBytes, parsed: input.parsed, isCurrent },
      )
      if (outcome !== 'ok' || !isCurrent() || doc?.parsed !== input.parsed) return false
      await waitForFullContent(editor.view)
      if (!isCurrent() || doc?.parsed !== input.parsed) return false
      if (input.document) {
        const enriched = editor.schema.nodeFromJSON(input.document)
        editor
          .chain()
          .setMeta('addToHistory', false)
          .setContent(input.document, { emitUpdate: false })
          .command(({ tr }) => {
            // setContent replaces body content; document-level source identity must
            // be installed explicitly on the existing top node.
            for (const [name, value] of Object.entries(enriched.attrs))
              tr.setDocAttribute(name, value)
            return true
          })
          .run()
      }
      dirtyRef.current = false
      saveIncompleteRef.current = false
      pendingSerializations.splice(0, pendingSerializations.length)
      acknowledgedSave = snapshotFor(fileCtxRef.current)
      forceRender()
      webHost?.onDirty(false)
      return true
    } finally {
      if (generation === preparedGeneration) {
        preparedLoading = false
        if (!disposed && !editor.isDestroyed) editor.setEditable(!readMode && !isProtected)
      }
    }
  }
  async function serializeDocument() {
    if (disposed || editor.isDestroyed) throw new Error('This document is closed')
    await waitForFullContent(editor.view)
    window.dispatchEvent(new Event('ai-docs-commit-tables'))
    const current = fileCtxRef.current
    const context = current.settleFontSettings ? await current.settleFontSettings() : current
    if (disposed || editor.isDestroyed || !context.doc) throw new Error('This document is closed')
    editor.view.dispatch(closeHistory(editor.state.tr))
    const snapshot = snapshotFor(context)
    const bytes = await buildDocBytes({ ...context, settleFontSettings: undefined })
    if (disposed || editor.isDestroyed || doc?.parsed !== snapshot.owner)
      throw new Error('The document changed while saving')
    if (!bytes) throw new Error('The document is not ready to save')
    const receipt = issueSaveReceipt(snapshot)
    pendingSerializations.push({ bytes, receipt })
    if (pendingSerializations.length > 4) pendingSerializations.shift()
    return { bytes, name: context.doc.fileName, receipt }
  }
  function adoptSavedFile(
    file: Pick<OfficeFile, 'id' | 'name' | 'bytes'>,
    result: { clean?: boolean; receipt?: DocumentSaveReceipt } = {},
  ): boolean {
    if (disposed || editor.isDestroyed || !doc) return false
    const pending = [...pendingSerializations]
      .reverse()
      .find((entry) => savedBytesEqual(entry.bytes, file.bytes))
    let receipt = result.receipt ?? pending?.receipt
    let record = receipt ? receipts.get(receipt) : undefined
    if (
      !record &&
      !result.receipt &&
      !hasUnsavedChanges &&
      savedBytesEqual(doc.parsed.internal.originalBytes, file.bytes)
    ) {
      receipt = issueSaveReceipt(snapshotFor(fileCtxRef.current))
      record = receipts.get(receipt)
    }
    if (!record || record.snapshot.owner !== doc.parsed || record.sequence <= acknowledgedSequence)
      return false
    const { snapshot, sequence } = record
    acknowledgedSequence = sequence
    if (receipt) receipts.delete(receipt)
    // Acknowledgment never replaces the editor content or its undo history.
    // Accumulated patches still apply to the original parsed archive on the next save.
    acknowledgedSave = snapshot
    for (let index = pendingSerializations.length - 1; index >= 0; index--) {
      const pendingRecord = receipts.get(pendingSerializations[index].receipt)
      if (!pendingRecord || pendingRecord.sequence <= acknowledgedSequence)
        pendingSerializations.splice(index, 1)
    }
    setDoc({ ...doc, fileName: file.name, filePath: file.id, hash: file.id })
    if (
      result.clean !== false &&
      documentSaveSnapshotsEqual(snapshot, snapshotFor(fileCtxRef.current))
    ) {
      dirtyRef.current = false
      saveIncompleteRef.current = false
    }
    forceRender()
    webHost?.onDirty(hasUnsavedChanges)
    return true
  }

  $effect(() => {
    void [
      hasUnsavedChanges,
      section,
      sections,
      trailingStartType,
      pageColor,
      header,
      footer,
      hfVariants,
      sectionHfEdits,
      hfLinks,
      titlePg,
      evenOddHf,
      mirrorMargins,
      pgNumEdit,
      pendingNumbering,
      styleUpserts,
      defaultFonts,
      comments,
      watermark,
      watermarkStyle,
      watermarkPicture,
      inkAnnotations,
      footnotes,
      endnotes,
      sources,
      zoteroDocumentData,
      themeFonts,
      themeColors,
      protection,
      writeProtection,
      removePersonalInfo,
    ]
    return untrack(() => {
      webHost?.onDirty(hasUnsavedChanges)
    })
  })

  $effect(() => {
    void [editor, doc, docLoading]
    return untrack(() => {
      if (!editor || !doc || docLoading) return
      return webHost?.register(serializeDocument)
    })
  })

  $effect(() => {
    void [doc, save, autoSave]
    return untrack(() => {
      const offCheck = host.onCloseCheck?.(() => {
        host.reportCloseCheck({
          dirty: !!doc && hasUnsavedChanges,
          autoSave: autoSave && !!doc?.filePath,
          filePath: doc?.filePath ?? null,
        })
      })
      const offSave = host.onCloseSaveRequest?.(() => {
        // Closing must not report success while edits are still unpersisted, so a
        // save that raced with typing is retried until the file catches up.
        // save(false) never prompts — a pathless first save lands silently in the
        // default folder — so retrying is always safe; reporting "persisted" just
        // because the snapshot had no path yet would close over mid-save edits.
        void saveUntilPersisted({
          save: () => save(false),
          wasIncomplete: () => saveIncompleteRef.current,
          hasPath: () => true,
        }).then(
          (ok) => host.reportCloseSaveResult(ok === true),
          () => host.reportCloseSaveResult(false),
        )
      })
      return () => {
        offCheck?.()
        offSave?.()
      }
    })
  })

  $effect(() => {
    void [tornDown, autoSave, doc, editor, save]
    return untrack(() => {
      if (tornDown || !autoSave || !doc || !doc.filePath) return
      const tick = () => {
        if (!hasUnsavedChanges) return
        if (editor?.view.composing) return // don't interrupt IME input
        const active = document.activeElement as HTMLElement | null
        if (active?.closest('td[contenteditable], .doc-textbox')) return // mid in-place edit
        void save(false, true)
      }
      const id = window.setInterval(tick, 30_000)
      window.addEventListener('blur', tick)
      return () => {
        window.clearInterval(id)
        window.removeEventListener('blur', tick)
      }
    })
  })

  $effect(() => {
    void [editor, save]
    return untrack(() => {
      const handler = () => {
        const cur = fileCtxRef.current
        if (!cur.doc || cur.doc.filePath || !anyDirtyRef.current) return
        if (editor?.view.composing) return
        void save(false, true)
      }
      window.addEventListener('ai-docs-run-done', handler)
      return () => window.removeEventListener('ai-docs-run-done', handler)
    })
  })

  $effect(() => {
    void [
      save,
      openFile,
      editor,
      doc,
      updateFields,
      openStats,
      startNewComment,
      insertNote,
      insertField,
      runAiProofread,
      trackChangesForced,
    ]
    return untrack(() => {
      // editing shortcuts only fire when focus is in an editor surface (main
      // ProseMirror, textbox sub-editor, in-place table cell) or nowhere at all —
      // never while typing in the find box, AI input or other form fields
      const focusInEditor = () => {
        const el = document.activeElement
        if (!el || el === document.body) return true
        return !!(el as HTMLElement).closest('.ProseMirror, td[contenteditable]')
      }
      const handler = (e: KeyboardEvent) => {
        if (!ownsKeyboardEvent(e)) return
        const canEdit = !!editor?.isEditable && focusInEditor()
        if ((e.metaKey || e.ctrlKey) && e.key === 's') {
          e.preventDefault()
          void save(e.shiftKey)
        }
        if ((e.metaKey || e.ctrlKey) && e.key === 'o') {
          e.preventDefault()
          void openFile()
        }
        if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
          e.preventDefault()
          if (doc) {
            // bump even when the panel is already open: focus returns to the find box
            setShowFind(true)
            setFindFocusInput((n) => n + 1)
          }
        }
        // Word's replace: Ctrl+H everywhere (macOS Cmd+H is the system hide role,
        // which never reaches the renderer, so this branch is Ctrl+H there too)
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === 'h') {
          e.preventDefault()
          if (doc) {
            setShowFind(true)
            setFindFocusReplace((n) => n + 1)
          }
        }
        // Go To: ⌥⌘G on the Mac (Word for Mac), Ctrl+G elsewhere (⇧⌘G stays Word Count)
        if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          e.altKey === IS_MAC &&
          e.code === 'KeyG' &&
          doc
        ) {
          e.preventDefault()
          setShowFind(true)
          setFindFocusGoTo((n) => n + 1)
        }
        // Word dialog shortcuts: Font ⌘D / Paragraph ⌥⌘M / Hyperlink ⌘K
        if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          !e.altKey &&
          e.key === 'd' &&
          doc &&
          canEdit
        ) {
          e.preventDefault()
          setShowFontDialog(true)
        }
        if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === 'KeyM' && doc && canEdit) {
          e.preventDefault()
          setShowParaDialog(true)
        }
        if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          !e.altKey &&
          e.key === 'k' &&
          doc &&
          canEdit
        ) {
          e.preventDefault()
          setShowLinkModal(true)
        }
        if (e.key === 'F9' && e.altKey && doc && editor) {
          e.preventDefault()
          toggleAllFieldCodes(editor.view)
        } else if (e.key === 'F9' && doc && editor?.isEditable) {
          e.preventDefault()
          updateFields()
        }
        // Word alignment shortcuts
        const ALIGN_KEYS: Record<string, 'left' | 'center' | 'right' | 'justify'> = {
          l: 'left',
          e: 'center',
          r: 'right',
          j: 'justify',
        }
        if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          !e.altKey &&
          e.key in ALIGN_KEYS &&
          editor &&
          canEdit
        ) {
          e.preventDefault()
          // route into a focused textbox sub-editor, like the ribbon does
          const target = getActiveSubEditor() ?? editor
          setSelectionAlign(target, ALIGN_KEYS[e.key])
        }
        // Word line-spacing shortcuts ⌘1 / ⌘2 / ⌘5; e.code because shifted-digit
        // layouts (AZERTY) make e.key unreliable
        const SPACING_KEYS: Record<string, number> = { Digit1: 1, Digit2: 2, Digit5: 1.5 }
        if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          !e.altKey &&
          e.code in SPACING_KEYS &&
          editor &&
          canEdit
        ) {
          e.preventDefault()
          const attrs = { lineSpacing: SPACING_KEYS[e.code], lineRule: null, lineRawTwips: null }
          setParaAttrs(getActiveSubEditor() ?? editor, attrs)
        }
        // Paragraph styles ⌥⌘0 Normal / ⌥⌘1..3 headings (Ctrl+Shift+N is taken by New Window)
        const STYLE_KEYS: Record<string, 'p' | 'h1' | 'h2' | 'h3'> = {
          Digit0: 'p',
          Digit1: 'h1',
          Digit2: 'h2',
          Digit3: 'h3',
        }
        if (
          (e.metaKey || e.ctrlKey) &&
          e.altKey &&
          !e.shiftKey &&
          e.code in STYLE_KEYS &&
          editor &&
          canEdit
        ) {
          e.preventDefault()
          // textboxes have no heading nodes — same gate as the ribbon style gallery
          if (!getActiveSubEditor())
            applyParagraphStyle(editor, STYLE_KEYS[e.code], ribbonStylesRef.current)
        }
        // Word grow/shrink font ⇧⌘. / ⇧⌘, — via the ribbon closure so bursts stay coalesced
        if (
          (e.metaKey || e.ctrlKey) &&
          e.shiftKey &&
          !e.altKey &&
          (e.code === 'Period' || e.code === 'Comma') &&
          editor &&
          canEdit
        ) {
          e.preventDefault()
          ribbonActionsRef.current.stepFontSize?.(e.code === 'Period' ? 1 : -1)
        }
        // Word's one-point nudge ⌘] / ⌘[
        if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          !e.altKey &&
          (e.code === 'BracketRight' || e.code === 'BracketLeft') &&
          editor &&
          canEdit
        ) {
          e.preventDefault()
          ribbonActionsRef.current.nudgeFontSize?.(e.code === 'BracketRight' ? 1 : -1)
        }
        // Superscript / subscript. Word's own ⌘= / ⇧⌘= collide with the zoom
        // accelerators for the "=" half only, so the unshifted pair is on ⌘. / ⌘,
        // (the same keys the shifted grow/shrink pair uses).
        const vertAlign = e.shiftKey
          ? e.code === 'Equal'
            ? 'superscript'
            : null
          : e.code === 'Period'
            ? 'superscript'
            : e.code === 'Comma'
              ? 'subscript'
              : null
        if ((e.metaKey || e.ctrlKey) && !e.altKey && vertAlign && editor && canEdit) {
          e.preventDefault()
          const target = getActiveSubEditor() ?? editor
          const current = target.getAttributes('docTextStyle').vertAlign
          target
            .chain()
            .focus()
            .setMark('docTextStyle', { vertAlign: current === vertAlign ? null : vertAlign })
            .run()
        }
        // Word's Shift+F3 case ring
        if (e.shiftKey && e.key === 'F3' && editor && canEdit) {
          e.preventDefault()
          const target = getActiveSubEditor() ?? editor
          applyCase(target, nextCaseMode(selectionText(target)))
        }
        // Clear character formatting ⌃␣ (Word uses Ctrl+Space on both platforms)
        if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.code === 'Space' && canEdit) {
          e.preventDefault()
          ;(getActiveSubEditor() ?? editor)?.chain().focus().unsetAllMarks().run()
        }
        // Indent ⌃M / outdent ⌃⇧M. Ctrl-only on both
        // platforms: ⌘M minimizes the window, and indenting a paragraph on the way
        // out would be a silent edit.
        if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'KeyM' && editor && canEdit) {
          e.preventDefault()
          if (!getActiveSubEditor()) stepParagraphIndent(editor, e.shiftKey ? -1 : 1)
        }
        // Clear paragraph formatting — Word's Ctrl+Q (⌘Q quits on macOS)
        if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.code === 'KeyQ' && canEdit) {
          e.preventDefault()
          if (editor && !getActiveSubEditor()) clearParagraphFormatting(editor)
        }
        // Formatting marks: ⌘8 in Word for Mac, Ctrl+Shift+8 on Windows
        if ((e.metaKey || e.ctrlKey) && !e.altKey && e.code === 'Digit8' && doc) {
          e.preventDefault()
          setShowMarks((v) => !v)
        }
        // Track changes ⇧⌘E; forced by an editing restriction it cannot be turned off
        if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.code === 'KeyE' && doc) {
          e.preventDefault()
          if (!trackChangesForced) setTrackChanges((v) => !v)
        }
        // Word count ⇧⌘G
        if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.code === 'KeyG' && doc) {
          e.preventDefault()
          openStats()
        }
        // New comment ⌥⌘A (Word for Mac; Windows Word's Ctrl+Alt+M stays on the
        // Paragraph dialog here)
        if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === 'KeyA' && doc && canEdit) {
          e.preventDefault()
          setShowComments(true)
          startNewComment()
        }
        // Footnote ⌥⌘F, endnote ⌥⌘E on the Mac / Ctrl+Alt+D on Windows. The
        // endnote key is platform-exclusive: ⌥⌘D belongs to the macOS Dock.
        if ((e.metaKey || e.ctrlKey) && e.altKey && doc && canEdit) {
          const endnoteCode = IS_MAC ? 'KeyE' : 'KeyD'
          const note = e.code === 'KeyF' ? 'footnote' : e.code === endnoteCode ? 'endnote' : null
          if (note) {
            e.preventDefault()
            insertNote(note)
          }
        }
        // Date / time fields ⌥⇧D / ⌥⇧T
        if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && doc && canEdit) {
          const instr = e.code === 'KeyD' ? 'DATE' : e.code === 'KeyT' ? 'TIME' : null
          if (instr) {
            e.preventDefault()
            insertField(instr)
          }
        }
        // Proofread F7 (Word's spelling & grammar check)
        if (e.key === 'F7' && !e.shiftKey && doc && canEdit) {
          e.preventDefault()
          runAiProofread()
        }
      }
      window.addEventListener('keydown', handler)
      return () => window.removeEventListener('keydown', handler)
    })
  })

  $effect(() => {
    void [editor, doc]
    return untrack(() => {
      const handler = (e: Event) => {
        const detail = (e as CustomEvent<{ pos: number; latex: string; kind?: 'inline' | 'block' }>)
          .detail
        if (editor && doc && detail) setEqEditTarget({ kind: 'inline', ...detail })
      }
      window.addEventListener('ai-docs-edit-inline-math', handler)
      return () => window.removeEventListener('ai-docs-edit-inline-math', handler)
    })
  })

  $effect(() => {
    void [
      editor,
      doc,
      newFile,
      openFile,
      openRecent,
      save,
      exportPdf,
      exportHtml,
      exportImages,
      printDoc,
      zoomFit,
      openStats,
      startNewComment,
      runAiProofread,
      toggleTableGridlines,
      tableSectionWidthPx,
      updateDarkPage,
      documentCommands,
    ]
    return untrack(() => {
      return host.onMenuCommand((command, payload) => {
        const align = (value: 'left' | 'center' | 'right' | 'justify') =>
          editor && setSelectionAlign(editor, value)
        switch (command) {
          case 'new':
            void newFile()
            break
          case 'open':
            void openFile()
            break
          case 'open-path':
            if (payload) void openRecent(payload)
            break
          case 'save':
            void save(false)
            break
          case 'save-as':
            void save(true)
            break
          case 'undo':
            editor?.chain().focus().undo().run()
            break
          case 'redo':
            editor?.chain().focus().redo().run()
            break
          case 'zoom-in':
          case 'zoom-out':
          case 'zoom-100':
          case 'shortcuts':
          case 'preferences':
          case 'print':
          case 'export-html':
            void documentCommands.execute(command)
            break
          case 'zoom-set':
            if (payload) setZoom(clampDocsZoom(Number(payload)))
            break
          case 'zoom-page-width':
            zoomFit('width')
            break
          case 'zoom-whole-page':
            zoomFit('page')
            break
          case 'toggle-ai':
            setShowAi((v) => !v)
            break
          case 'toggle-dark':
            updateDarkPage(!darkPageRef.current)
            break
          case 'insert-table':
            // Word semantics: the menu opens the Insert Table dialog (custom rows/cols)
            if (editor && doc) setShowTableModal(true)
            break
          case 'insert-image':
            if (editor && doc) void pickDocumentImage()
            break
          case 'insert-page-break':
            if (editor && doc) insertPageBreakAt(editor)
            break
          case 'insert-link':
            if (editor && doc) setShowLinkModal(true)
            break
          case 'insert-equation':
            if (editor && doc) setShowEquationModal(true)
            break
          // Menu parity with the shortcuts and the right-click menu
          case 'insert-comment':
            if (editor && doc) {
              setShowComments(true)
              startNewComment()
            }
            break
          case 'font-dialog':
            if (doc) setShowFontDialog(true)
            break
          case 'paragraph-dialog':
            if (doc) setShowParaDialog(true)
            break
          case 'word-count':
            if (doc) openStats()
            break
          case 'ai-proofread':
            if (doc) runAiProofread()
            break
          case 'autocorrect-options':
            setShowAutoCorrect(true)
            break
          case 'table-gridlines':
            toggleTableGridlines()
            break
          case 'table-insert-cells':
          case 'table-delete-cells':
          case 'table-split-cells':
          case 'table-properties':
            if (!editor || !doc || !editableOrToast(editor)) break
            if (!ensureCaretInTable(editor.state, editor.view.dispatch)) {
              showToast(t('ribbonNotInTable'), 'error')
              break
            }
            tableDialogOptions = {}
            setTableDialog(
              command === 'table-insert-cells'
                ? 'insertCells'
                : command === 'table-delete-cells'
                  ? 'deleteCells'
                  : command === 'table-split-cells'
                    ? 'splitCells'
                    : 'properties',
            )
            break
          default:
            if (command.startsWith('table-')) {
              if (!editor || !doc) break
              // selecting is fine on a read-only document; everything else edits
              if (!command.startsWith('table-select-') && !editableOrToast(editor)) break
              if (!ensureCaretInTable(editor.state, editor.view.dispatch)) {
                showToast(t('ribbonNotInTable'), 'error')
                break
              }
              editor.view.focus()
              const cmd = TABLE_MENU_COMMANDS[command]?.(tableSectionWidthPx)
              if (command === 'table-distribute-rows') distributeRowsEvenly(editor.view)
              else if (cmd) cmd(editor.state, editor.view.dispatch)
            }
            break
          // menu accelerators reach the strip / textbox editor that has focus, like the ribbon
          case 'bold':
            ;(getActiveSubEditor() ?? editor)?.chain().focus().toggleMark('bold').run()
            break
          case 'italic':
            ;(getActiveSubEditor() ?? editor)?.chain().focus().toggleMark('italic').run()
            break
          case 'underline':
            ;(getActiveSubEditor() ?? editor)?.chain().focus().toggleMark('underline').run()
            break
          case 'align-left':
            align('left')
            break
          case 'align-center':
            align('center')
            break
          case 'align-right':
            align('right')
            break
          case 'align-justify':
            align('justify')
            break
          case 'page-setup':
            setRibbonTabRequest({ tab: 'layout', nonce: Date.now() })
            break
          case 'find':
            if (doc) {
              setShowFind(true)
              setFindFocusInput((n) => n + 1)
            }
            break
          case 'replace':
            if (doc) {
              setShowFind(true)
              setFindFocusReplace((n) => n + 1)
            }
            break
          case 'goto':
            if (doc) {
              setShowFind(true)
              setFindFocusGoTo((n) => n + 1)
            }
            break
          case 'export-pdf':
            void exportPdf()
            break
          case 'export-images':
            void exportImages()
            break
        }
      })
    })
  })

  const jumpToAnchor = $derived.by(() => {
    void [doc]
    return (anchor: string, tocTitle = '') => {
      let target: Element | null = null
      if (anchor && doc) {
        const block = doc.parsed.blocks.find((b) => b.originalXml?.includes(`w:name="${anchor}"`))
        if (block && block.docxIndex !== null) {
          target =
            options.root()?.querySelector(`.ProseMirror [data-idx="${block.docxIndex}"]`) ?? null
        }
      }
      const title = tocTitle.replace(/\s+/g, '')
      if (!target && title) {
        target =
          [
            ...(options
              .root()
              ?.querySelectorAll(
                '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6',
              ) ?? []),
          ].find((h) => (h.textContent ?? '').replace(/\s+/g, '') === title) ?? null
      }
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  })

  const openLink = $derived.by(() => {
    void [jumpToAnchor]
    return (href: string, tocTitle = '') => {
      const target = linkTarget(href)
      if (target?.kind === 'external') window.open(target.url)
      else if (target?.kind === 'anchor' || tocTitle) {
        jumpToAnchor(target?.kind === 'anchor' ? target.name : '', tocTitle)
      }
    }
  })

  const onDocClick = $derived.by(() => {
    void [comments, openLink, jumpToAnchor]
    return (e: DocumentMouseEvent) => {
      const commentSpan = (e.target as HTMLElement).closest('.doc-comment') as HTMLElement | null
      if (commentSpan) {
        const ids = (commentSpan.dataset.commentIds ?? '').split(' ')
        if (comments.some((c) => !c.done && ids.includes(c.id))) setShowComments(true)
      }
      const mod = e.metaKey || e.ctrlKey
      // read-only display anchors are outside contenteditable and would navigate
      // the renderer in place
      const a = (e.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null
      if (a) {
        e.preventDefault()
        if (mod) openLink(a.getAttribute('href') ?? '')
        return
      }
      if (!mod) return
      const line = (e.target as HTMLElement).closest('.doc-toc-line') as HTMLElement | null
      if (line) jumpToAnchor(line.dataset.tocAnchor ?? '', line.dataset.tocTitle ?? '')
    }
  })

  const onDocContextMenu = $derived.by(() => {
    void [readMode, isProtected, editor]
    return (e: DocumentMouseEvent) => {
      if (readMode || isProtected) return
      if (!(e.target as HTMLElement).closest('.doc-page')) return
      if (webHost) {
        // A browser shows its own menu unless prevented. Shift+right-click
        // keeps it, the only place its spelling suggestions appear.
        if (e.shiftKey && (e.clientX !== 0 || e.clientY !== 0)) return
        e.preventDefault()
      }
      // desktop: no preventDefault: Blink must still request a context menu so
      // the main process receives the misspelling data it relays to this menu
      const seq = ++ctxSeq.current
      host.claimContextMenu?.(seq)
      // keyboard-invoked (Shift+F10 / menu key): no pointer, open at the caret
      const fromKeyboard = e.clientX === 0 && e.clientY === 0
      let x = e.clientX
      let y = e.clientY
      let pos: number | null = null
      if (fromKeyboard && editor) {
        pos = editor.state.selection.head
        const c = editor.view.coordsAtPos(pos)
        x = c.left
        y = c.bottom
      }
      let imageSrc: string | null = null
      // Word behavior: right-clicking outside the selection moves the cursor there first (menu items act on the clicked block)
      if (editor) {
        // Right-clicking directly on an image / floating object selects it as a
        // node (Word shows Wrap Text / Position on a plain right-click), so the
        // context menu can offer wrap + z-order without a prior left-click.
        let protectedEl = (e.target as HTMLElement).closest(
          ".doc-protected[data-doc-protected='image'], .doc-protected.doc-img-float",
        ) as HTMLElement | null
        // behind-text pictures live under the text layer's hit box: when the
        // press hits no glyph, fall through to the picture painted below
        // (Word selects it there too)
        if (!protectedEl && !fromKeyboard) {
          const under = findFloatImageAt(x, y)
          if (under) protectedEl = under.closest('.doc-protected') as HTMLElement | null
        }
        const img = (e.target as HTMLElement).closest('img') ?? protectedEl?.querySelector('img')
        imageSrc = img?.getAttribute('src') || null
        let selectedNode = false
        if (protectedEl) {
          const dom = editor.view.nodeDOM.bind(editor.view)
          let nodePos = -1
          editor.state.doc.descendants((node, pos) => {
            if (nodePos !== -1) return false
            if (node.type.name === 'docProtected' && dom(pos) === protectedEl) nodePos = pos
            return nodePos === -1
          })
          if (nodePos !== -1) {
            const tr = editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, nodePos))
            editor.view.dispatch(tr)
            selectedNode = true
          }
        }
        if (!selectedNode && !fromKeyboard) {
          const hit = editor.view.posAtCoords({ left: x, top: y })
          if (hit) {
            pos = hit.pos
            const { from, to } = editor.state.selection
            if (hit.pos < from || hit.pos > to) {
              editor.commands.setTextSelection(hit.pos)
            }
          }
        }
      }
      const anchorEl = (e.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null
      const tocLine = (e.target as HTMLElement).closest('.doc-toc-line') as HTMLElement | null
      const link = anchorEl
        ? { href: anchorEl.getAttribute('href') ?? '' }
        : tocLine
          ? {
              href: `#${tocLine.dataset.tocAnchor ?? ''}`,
              toc: true,
              tocTitle: tocLine.dataset.tocTitle ?? '',
            }
          : null
      setCtxMenu({ x, y, seq, pos, imageSrc, link })
    }
  })

  const startGapHfEdit = (el: HTMLElement) => {
    if (readMode || isProtected || hfEditorRef.current) return
    const kind = el.dataset.hfKind as 'header' | 'footer' | undefined
    if (!kind) return
    const si = Number(el.dataset.hfSection ?? 0)
    const variant = (el.dataset.hfVariant as HfView | undefined) ?? 'default'
    const pageIdx = Number(el.dataset.hfPageIdx ?? 0)
    const page = el.dataset.hfPage ?? '1'
    const resolved = hfResolveAt(si, kind, variant)
    const value = resolved.value ?? { text: '' }
    let host = el
    let saved = Array.from(el.childNodes)
    el.replaceChildren()
    el.classList.add('page-hf-editing')
    let committed = false
    const handle = mountHfEditor(el, {
      value,
      pageNo: page,
      pageTotal: el.dataset.hfTotal ?? '1',
      spellcheck: spellcheckActive,
      onCommit: (next) => {
        committed = true
        // the ribbon may have unlinked the section since the editor opened
        commitHfAtRef.current(si, kind, variant, next, resolved.owner)
      },
      onExit: () => {
        host.classList.remove('page-hf-editing')
        if (!committed) host.replaceChildren(...saved)
        if (hfEditorRef.current === handle) hfEditorRef.current = null
        setHfEditing(null)
      },
    })
    hfEditorRef.current = handle
    setHfEditing({ kind, section: si, variant, pageIdx, owner: resolved.owner })
    // a re-pagination (Link to Previous, distance, another strip's commit) rebuilds the
    // gap widgets: the open editor moves into the strip's new element instead of dying
    const selector = `.page-gap-hf.page-hf-${kind}[data-hf-page-idx="${pageIdx}"]`
    const watch = () => {
      if (hfEditorRef.current !== handle) return
      if (!host.isConnected) {
        const next = options.root()?.querySelector<HTMLElement>(selector)
        if (!next) {
          handle.exit()
          return
        }
        saved = Array.from(next.childNodes)
        next.replaceChildren(handle.editor.view.dom)
        next.classList.add('page-hf-editing')
        host = next
        // detaching dropped the focus with the old widget
        handle.editor.view.focus()
      }
      requestAnimationFrame(watch)
    }
    requestAnimationFrame(watch)
  }

  const startGapHfEditRef = {
    get current() {
      return startGapHfEdit
    },
  }

  const commitHfAtRef = {
    get current() {
      return commitHfAt
    },
  }

  const firstPageNoText = $derived(
    formatPageNumber(sections[0]?.pageNumberStart ?? 1, sections[0]?.pageNumberFmt),
  )

  const lastPageNoText = $derived(lastPageNo?.text ?? String(pageInfo.total))

  const lastPageIdx = $derived(Math.max(0, pageInfo.total - 1))

  const openHfEditor = (kind: 'header' | 'footer', pageIdx?: number) => {
    hfEditorRef.current?.exit()
    const edge =
      pageIdx === undefined || (kind === 'header' ? pageIdx === 0 : pageIdx === lastPageIdx)
    const el = edge
      ? null
      : options
          .root()
          ?.querySelector<HTMLElement>(
            `.page-gap-hf.page-hf-${kind}[data-hf-page-idx="${pageIdx}"]`,
          )
    if (el) startGapHfEdit(el)
    else setHfAreaEditRequest({ kind, nonce: Date.now() })
  }

  const toggleEvenOddHf = (on: boolean) => {
    hfEditorRef.current?.exit()
    setEvenOddHf(on)
    setEvenOddHfDirty(true)
    setStatus(on ? t('appEvenOddOn') : t('appEvenOddOff'))
  }

  const onHfAction = (action: HfAction) => {
    const cur = hfEditing
    const sub = hfEditorRef.current?.editor
    // the ribbon button took the focus; Word keeps the caret in the strip
    const refocus = () => {
      if (hfEditorRef.current) sub?.commands.focus()
    }
    const sectionOf = (kind: 'header' | 'footer') =>
      cur?.section ?? (kind === 'header' ? 0 : lastSectionIdx)
    const variant = cur?.variant ?? 'default'
    switch (action.type) {
      case 'close':
        hfEditorRef.current?.exit()
        break
      case 'goto':
      case 'edit':
        openHfEditor(action.kind, cur?.pageIdx)
        break
      case 'remove':
        hfEditorRef.current?.exit()
        commitHfAt(sectionOf(action.kind), action.kind, variant, { text: '' })
        break
      case 'pageNumber':
        hfEditorRef.current?.exit()
        commitHfAt(sectionOf(action.kind), action.kind, variant, {
          text: PAGE_MARK,
          pageNumber: true,
          paras: [{ align: action.align, runs: [{ text: PAGE_MARK }] }],
        })
        break
      case 'pageNumberHere':
        if (sub) insertHfField(sub, 'PAGE')
        break
      case 'numPages':
        if (sub) insertHfField(sub, 'NUMPAGES')
        break
      case 'pageNumberFormat':
        openPgNumModal()
        break
      case 'removePageNumbers':
        hfEditorRef.current?.exit()
        for (const kind of ['header', 'footer'] as const) {
          const v = hfValueAt(sectionOf(kind), kind, variant)
          if (hfHasPageField(v)) commitHfAt(sectionOf(kind), kind, variant, hfWithoutPageMarks(v!))
        }
        break
      case 'field':
        if (sub) insertHfInstrField(sub, action.instr, fieldValue(action.instr))
        break
      case 'linkToPrevious':
        if (cur) setHfLink(cur.section, cur.kind, cur.variant, action.on)
        if (!action.on) refocus()
        break
      case 'distance':
        setHfDistance(cur?.section ?? activeSection, action.kind, action.twips)
        refocus()
        break
      case 'titlePg':
        toggleTitlePg(action.on)
        refocus()
        break
      case 'evenOddHf':
        toggleEvenOddHf(action.on)
        refocus()
        break
    }
  }

  const hfEditingInfo: HfEditingInfo | null = $derived(
    hfEditing
      ? {
          kind: hfEditing.kind,
          section: hfEditing.section,
          sectionCount: hfSections.length,
          variant: hfEditing.variant,
          linked: hfLinkedAt(hfEditing.section, hfEditing.kind, hfEditing.variant),
          headerDistTwips: (hfSections[hfEditing.section]?.settings ?? section)?.headerDist ?? 720,
          footerDistTwips: (hfSections[hfEditing.section]?.settings ?? section)?.footerDist ?? 720,
          titlePg,
          evenOddHf,
        }
      : null,
  )

  const hfSectionLabel = (kind: 'header' | 'footer', si: number) =>
    hfSections.length > 1
      ? t(kind === 'header' ? 'appHfHeaderSectionTag' : 'appHfFooterSectionTag', { n: si + 1 })
      : null

  const onDocDoubleClick = $derived.by(() => {
    void []
    return (e: DocumentMouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('.doc-page')) return
      const gap = target.closest('.page-gap-hf') as HTMLElement | null
      if (gap) startGapHfEditRef.current(gap)
    }
  })

  $effect(() => {
    void []
    return untrack(() => {
      return exposeLegacyWindow({
        __gladofficeControl: (req: ControlRequest) => handleDocsControl(req, editor, doc !== null),
      })
    })
  })

  $effect(() => {
    void [editor]
    return untrack(() => (editor ? installSelectionBar(editor) : undefined))
  })

  $effect(() => {
    void [editor, openRecent, save, status, exportPdf, exportHtml]
    return untrack(() => {
      return exposeLegacyWindow({
        __aidocs: {
          editor,
          openPath: (path: string) => openRecent(path),
          save: () => save(false),
          getStatus: () => status,
          exportPdfTo: (path: string) => exportPdf(path),
          exportHtmlTo: (path: string) => exportHtml(path),
        },
      })
    })
  })

  let liveStyles = $state.raw<{
    parsed: ParsedDocFull
    styles: Map<string, StyleInfo>
  } | null>(null)
  const setLiveStyles = (
    value:
      | {
          parsed: ParsedDocFull
          styles: Map<string, StyleInfo>
        }
      | null
      | ((
          previous: {
            parsed: ParsedDocFull
            styles: Map<string, StyleInfo>
          } | null,
        ) => {
          parsed: ParsedDocFull
          styles: Map<string, StyleInfo>
        } | null),
  ): void => {
    liveStyles =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                parsed: ParsedDocFull
                styles: Map<string, StyleInfo>
              } | null,
            ) => {
              parsed: ParsedDocFull
              styles: Map<string, StyleInfo>
            } | null
          )(liveStyles)
        : value
  }

  $effect(() => {
    void [doc, styleUpserts, defaultFonts, editor]
    return untrack(() => {
      const parsed = doc?.parsed
      const upserts = Object.values(styleUpserts)
      if (!parsed || upserts.length === 0) {
        setLiveStyles(null)
        return
      }
      let cancelled = false
      previewFontSettings(parsed, upserts, defaultFonts)
        .then((r) => {
          // a document switch or a save re-parse while resolving: their open path already set fresh styles
          if (cancelled || fileCtxRef.current.doc?.parsed !== parsed) return
          setLiveStyles({ parsed, styles: r.styles })
          editor.storage.listNumbering.styles = r.styles
          setDocCss(docStyleCss({ ...parsed, styles: r.styles }))
        })
        .catch(() => {})
      return () => {
        cancelled = true
      }
    })
  })

  const formatState = $derived.by(() => {
    void editorEpoch
    return computeFormatState(
      editor,
      liveStyles?.parsed === doc?.parsed ? liveStyles?.styles : doc?.parsed.styles,
      doc?.parsed.docDefaults,
    )
  })

  const ribbonStyles = $derived.by(() => {
    void [doc, liveStyles]
    return (() =>
      doc
        ? liveStyles?.parsed === doc.parsed
          ? liveStyles.styles
          : new Map(doc.parsed.styles)
        : undefined)()
  })

  const ribbonStylesRef = {
    get current() {
      return ribbonStyles
    },
  }

  const getQueueItem = $derived.by(() => {
    void []
    return (qid: string) => editQueueRef.current.find((item) => item.qid === qid)
  })

  const queueAdd = (instruction: string): void => {
    const { from, to, empty } = editor.state.selection
    if (empty || editQueueRef.current.length >= EDIT_QUEUE_MAX) return
    const qid = `q${++queueSeqRef.current}`
    addQueueAnchor(editor, qid, from, to)
    const capturedText = editor.state.doc
      .textBetween(from, to, ' ', ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80)
    setEditQueue((queue) => [...queue, { qid, instruction, capturedText }])
  }

  const queueUpdate = (qid: string, instruction: string): void =>
    setEditQueue((queue) => queue.map((i) => (i.qid === qid ? { ...i, instruction } : i)))

  const queueRemove = (qid: string): void => {
    removeQueueAnchors(editor, [qid])
    setEditQueue((queue) => queue.filter((i) => i.qid !== qid))
  }

  const queueClear = (): void => {
    clearQueueAnchors(editor)
    setEditQueue([])
  }

  const queueConsume = (qids: string[]): void => {
    removeQueueAnchors(editor, qids)
    setEditQueue((queue) => queue.filter((i) => !qids.includes(i.qid)))
  }

  const queueFocus = (qid: string): void => {
    const selection = selectionForAnchor(editor, qid)
    if (!selection) return
    editor.view.dispatch(editor.state.tr.setSelection(selection).scrollIntoView())
    editor.view.focus()
  }

  // The shell agent dock's launcher, registered by the mount (ai/mount-controller).
  type AgentLaunchIntent = 'compose' | 'send-preset' | 'send'
  type AgentLauncher = (
    intent: AgentLaunchIntent,
    extra?: { presetId?: string; instruction?: string },
  ) => boolean
  let agentLauncher: AgentLauncher | null = null
  const setAgentLauncher = (launcher: AgentLauncher | null): void => {
    agentLauncher = launcher
  }
  /** Explicit AI actions open the shell dock; nothing launches without a provider. */
  const launchAgent: AgentLauncher = (intent, extra) =>
    !!options.aiAvailable?.() && !!agentLauncher && agentLauncher(intent, extra)

  const askSendNow = (text: string): void => {
    launchAgent('send', { instruction: text })
  }

  const agentStores = createDocsAgentStores(
    () => fileCtxRef.current,
    () => reviewCtxRef.current,
    () => hfSections,
  )

  const aiCommentsAccess = $derived.by<AiCommentsAccess>(() => {
    void []
    return (() => ({
      list: () => reviewCtxRef.current.comments,
      reply: (parentId, text) =>
        replyToCommentImpl(reviewCtxRef.current, parentId, text, AI_REVISION_AUTHOR),
      resolve: (id) => {
        const ctx = reviewCtxRef.current
        if (!ctx.comments.some((c) => c.id === id)) return false
        resolveCommentImpl(ctx, id, true)
        return true
      },
      add: (range, text, meta) =>
        addCommentAtImpl(
          reviewCtxRef.current,
          range,
          text,
          meta.author ?? AI_REVISION_AUTHOR,
          meta.initials,
        ),
      remove: (id) => {
        const ctx = reviewCtxRef.current
        if (!ctx.comments.some((c) => c.id === id)) return false
        deleteCommentImpl(ctx, id)
        return true
      },
    }))()
  })

  const aiNotesMirror: { current: Record<'footnote' | 'endnote', NoteInfo[] | null> } = {
    current: {
      footnote: null,
      endnote: null,
    },
  }

  $effect(() => {
    void [footnotes, endnotes]
    return untrack(() => {
      aiNotesMirror.current = { footnote: null, endnote: null }
    })
  })

  const aiNotesAccess = $derived.by<AiNotesAccess>(() => {
    void []
    return (() => {
      const list = (kind: 'footnote' | 'endnote') =>
        aiNotesMirror.current[kind] ??
        (kind === 'footnote' ? reviewCtxRef.current.footnotes : reviewCtxRef.current.endnotes)
      const commit = (kind: 'footnote' | 'endnote', next: NoteInfo[]) => {
        aiNotesMirror.current[kind] = next
        ;(kind === 'footnote'
          ? reviewCtxRef.current.setFootnotes
          : reviewCtxRef.current.setEndnotes)(next)
        reviewCtxRef.current.setNotesDirty(true)
      }
      return {
        list,
        add: (kind, text) => {
          const id = nextNoteId(list(kind))
          commit(kind, [...list(kind), { id, text }])
          return id
        },
        remove: (kind, id) => {
          const current = list(kind)
          if (!current.some((n) => n.id === id)) return false
          commit(
            kind,
            current.filter((n) => n.id !== id),
          )
          return true
        },
        replace: (kind, id, next) => {
          const current = list(kind)
          if (!current.some((n) => n.id === id)) return false
          commit(
            kind,
            current.map((n) => (n.id === id ? next : n)),
          )
          return true
        },
        protectedMarkBlock: (kind, id) => {
          const { editor, doc } = reviewCtxRef.current
          if (!editor || !doc) return null
          return protectedNoteMarkBlock(
            editor.state.doc,
            (block) =>
              typeof block.attrs.genXml === 'string'
                ? block.attrs.genXml
                : typeof block.attrs.docxIndex === 'number'
                  ? (doc.parsed.blocks[block.attrs.docxIndex]?.originalXml ?? '')
                  : '',
            kind,
            id,
          )
        },
      }
    })()
  })

  const aiHfCtx = $derived({
    overlay: new Map<string, HeaderFooter>(),
    valueOf(kind: 'header' | 'footer', view: HfView): HeaderFooter | null {
      const pending = this.overlay.get(`${kind}:${view}`)
      if (pending) return pending
      return hfValueAt(kind === 'header' ? 0 : lastSectionIdx, kind, view)
    },
    commit: commitHf,
    titlePg,
    evenOddHf,
    multiHf,
    locked: isProtected || readMode,
  })

  const aiHfCtxRef = {
    get current() {
      return aiHfCtx
    },
  }

  const aiStyleUpsertsRef = {
    get current() {
      return styleUpserts
    },
  }

  const upsertStyleDef = $derived.by(() => {
    void []
    return (up: StyleUpsert): string | null => {
      const ctx = fileCtxRef.current
      if (!ctx.doc) return 'no document is open'
      const prev = aiStyleUpsertsRef.current[up.styleId]
      const next = {
        ...aiStyleUpsertsRef.current,
        [up.styleId]: prev
          ? {
              ...prev,
              ...up,
              pPr: up.pPr || prev.pPr ? { ...prev.pPr, ...up.pPr } : undefined,
              rPr: up.rPr || prev.rPr ? { ...prev.rPr, ...up.rPr } : undefined,
            }
          : up,
      }
      ctx.setStyleUpserts(next)
      return null
    }
  })

  const aiDocExtras = $derived.by<AiDocExtras>(() => {
    void [upsertStyleDef]
    return (() => ({
      styles: {
        list: () => {
          const ctx = fileCtxRef.current
          const out = new Map<string, AiStyleInfo>()
          for (const s of ctx.doc?.parsed.styles.values() ?? []) {
            if (s.linkedCharShell) continue
            out.set(s.styleId, {
              styleId: s.styleId,
              name: s.name,
              type: s.type,
              ...(s.basedOn ? { basedOn: s.basedOn } : {}),
              ...(s.headingLevel ? { headingLevel: s.headingLevel } : {}),
            })
          }
          const upserts = aiStyleUpsertsRef.current
          const parsed = (id: string) => ctx.doc?.parsed.styles.get(id)
          for (const up of Object.values(upserts)) {
            const cur = out.get(up.styleId)
            const headingLevel = pendingHeadingLevel(up.styleId, (id) => upserts[id], parsed)
            out.set(up.styleId, {
              styleId: up.styleId,
              name: up.name ?? cur?.name ?? up.styleId,
              type: cur?.type ?? up.type ?? 'paragraph',
              ...(up.basedOn === undefined
                ? cur?.basedOn
                  ? { basedOn: cur.basedOn }
                  : {}
                : up.basedOn
                  ? { basedOn: up.basedOn }
                  : {}),
              ...(headingLevel ? { headingLevel } : {}),
              pending: true,
            })
          }
          return [...out.values()]
        },
        upsert: upsertStyleDef,
      },
      watermark: {
        current: () => fileCtxRef.current.watermark,
        set: (spec) => {
          const ctx = fileCtxRef.current
          if (!ctx.doc) return 'no document is open'
          if (spec && 'image' in spec) {
            ctx.setWatermark(null)
            ctx.setWatermarkStyle(null)
            ctx.setWatermarkPicture(spec)
          } else if (spec) {
            const { text, ...style } = spec
            ctx.setWatermark(text)
            ctx.setWatermarkStyle(Object.keys(style).length > 0 ? style : null)
            ctx.setWatermarkPicture(null)
          } else {
            ctx.setWatermark(null)
            ctx.setWatermarkStyle(null)
            ctx.setWatermarkPicture(null)
          }
          ctx.setWatermarkDirty(true)
          return null
        },
      },
    }))()
  })

  const aiHfAccess = $derived.by<AiHeaderFooterAccess>(() => {
    void []
    return (() => ({
      read: () => {
        const ctx = aiHfCtxRef.current
        const textOf = (kind: 'header' | 'footer', view: HfView) => {
          const value = ctx.valueOf(kind, view)
          return value ? hfEditText(value) : ''
        }
        return {
          header: textOf('header', 'default'),
          footer: textOf('footer', 'default'),
          headerFirst: ctx.titlePg ? textOf('header', 'first') : null,
          footerFirst: ctx.titlePg ? textOf('footer', 'first') : null,
          headerEven: ctx.evenOddHf ? textOf('header', 'even') : null,
          footerEven: ctx.evenOddHf ? textOf('footer', 'even') : null,
          titlePg: ctx.titlePg,
          evenOddHf: ctx.evenOddHf,
          multiSection: ctx.multiHf,
        }
      },
      set: (kind, view, text) => {
        const ctx = aiHfCtxRef.current
        if (ctx.locked) return 'the document is read-only; headers/footers cannot be edited'
        if (view === 'first' && !ctx.titlePg) {
          setTitlePg(true)
          setTitlePgDirty(true)
          ctx.titlePg = true
        }
        if (view === 'even' && !ctx.evenOddHf) {
          setEvenOddHf(true)
          setEvenOddHfDirty(true)
          ctx.evenOddHf = true
        }
        const next = applyHfText(ctx.valueOf(kind, view), text)
        ctx.commit(kind, next, view)
        ctx.overlay.set(`${kind}:${view}`, next)
        return null
      },
    }))()
  })

  const aiPageCtx = $derived({
    sections: sections.map((s) => ({ ...s })),
    effective: sections.map((_s, i) => effectiveSectPrXml(i) ?? ''),
    locked: isProtected || readMode,
    isBlank: !doc,
  })

  const aiPageCtxRef = {
    get current() {
      return aiPageCtx
    },
  }

  const aiPageSetupAccess = $derived.by<AiPageSetupAccess>(() => {
    void [editor]
    return (() => ({
      list: () => {
        const ctx = aiPageCtxRef.current
        if (!editor || ctx.isBlank || ctx.sections.length === 0) return []
        const pmDoc = editor.state.doc
        const ranges = ctx.sections.map(() => ({ first: -1, last: -1 }))
        for (let i = 0; i < pmDoc.childCount; i++) {
          const r = ranges[sectionIndexAtBlock(pmDoc, ctx.sections, i)]!
          if (r.first < 0) r.first = i
          r.last = i
        }
        return ctx.sections.map((sec, i) =>
          describeSection(sec, i, Math.max(ranges[i]!.first, 0), Math.max(ranges[i]!.last, 0)),
        )
      },
      current: (index) => aiPageCtxRef.current.sections[index],
      set: (index, resolved) => {
        const ctx = aiPageCtxRef.current
        if (ctx.locked) return 'the document is read-only; the page setup cannot be changed'
        const sec = ctx.sections[index]
        if (!sec || !editor) return `section ${index} does not exist`
        const nextXml = applyResolvedPageSetup(ctx.effective[index] ?? sec.sectPrXml, resolved)
        const next: SectionInfo = {
          ...sec,
          settings: resolved.settings,
          titlePg: resolved.titlePg ?? sec.titlePg,
          ...(resolved.pgNum
            ? { pageNumberStart: resolved.pgNum.start, pageNumberFmt: resolved.pgNum.fmt }
            : {}),
        }
        if (sec.pendingBreak) {
          if (!patchPendingSectPr(editor, ctx.sections, index, nextXml))
            return `section ${index} was removed from the document`
          next.sectPrXml = nextXml
        }
        ctx.sections[index] = next
        ctx.effective[index] = nextXml
        setSections((prev) => prev.map((s, i) => (i === index ? next : s)))
        if (sec.pendingBreak) return null
        if (ctx.sections.length <= 1 || index === ctx.sections.length - 1) {
          setSection(resolved.settings)
          setSectionDirty(true)
          if (resolved.titlePg !== undefined) {
            setTitlePg(resolved.titlePg)
            setTitlePgDirty(true)
          }
          if (resolved.pgNum) setPgNumEdit(resolved.pgNum)
        } else {
          setSectionsDirty((d) => (d.includes(index) ? d : [...d, index]))
          if (resolved.pgNum) setPgNumDirtySections((d) => (d.includes(index) ? d : [...d, index]))
        }
        return null
      },
      insertBreak: (type, afterBlockIndex) => {
        const ctx = aiPageCtxRef.current
        if (ctx.locked) return 'the document is read-only; a section break cannot be inserted'
        if (!editor || ctx.isBlank) return 'no document is open'
        const pmDoc = editor.state.doc
        const ownerIdx = sectionIndexAtBlock(pmDoc, ctx.sections, Math.max(afterBlockIndex, 0))
        const owner = ctx.sections[ownerIdx]
        const copyXml = ctx.effective[ownerIdx]
        insertSectionBreakRef.current(
          type,
          afterBlockIndex,
          copyXml ? { sectPr: copyXml, sections: ctx.sections } : undefined,
        )
        if (!owner || !copyXml) return null
        // until the save re-reads the file, the new section is modelled here: it
        // owns the blocks up to the break (by docxIndex), the owner keeps the rest
        let lastDocx: number | null = null
        for (let i = Math.min(afterBlockIndex, pmDoc.childCount - 1); i >= 0; i--) {
          const di = pmDoc.child(i).attrs?.docxIndex as number | null | undefined
          if (di !== null && di !== undefined) {
            lastDocx = di
            break
          }
        }
        const created: SectionInfo = {
          ...owner,
          pendingBreak: true,
          sectPrXml: copyXml,
          lastBlockIndex: lastDocx ?? owner.firstBlockIndex - 1,
        }
        // the remainder starts with the chosen type; a pending owner's sectPr was
        // patched in place by insertSectionBreak, the others get it written on save
        const remainderXml = applySectionStartType(copyXml, type)
        const ownerNext: SectionInfo = {
          ...owner,
          firstBlockIndex: created.lastBlockIndex + 1,
          startType: type,
          ...(owner.pendingBreak ? { sectPrXml: remainderXml } : {}),
        }
        ctx.sections.splice(ownerIdx, 0, created)
        ctx.sections[ownerIdx + 1] = ownerNext
        ctx.effective.splice(ownerIdx, 0, copyXml)
        ctx.effective[ownerIdx + 1] = remainderXml
        setSections((prev) => {
          const next = [...prev]
          next.splice(ownerIdx, 0, created)
          if (next[ownerIdx + 1]) {
            next[ownerIdx + 1] = {
              ...next[ownerIdx + 1]!,
              firstBlockIndex: ownerNext.firstBlockIndex,
              startType: type,
            }
          }
          return next
        })
        const shift = (d: number[]) => d.map((i) => (i >= ownerIdx ? i + 1 : i))
        setSectionsDirty(shift)
        setPgNumDirtySections(shift)
        return null
      },
    }))()
  })

  const ribbonActions = $derived({
    allocateNumId: (kind: 'bullet' | 'ordered') => allocateListNumId(kind),
    createListDef: (levels: CustomNumberingLevel[]) => {
      setListRecentsEpoch((n) => n + 1)
      return createCustomListDef(levels)
    },
    onListDialog: (kind: ListDialogKind) => setListDialog(kind),
    onParagraphDialog: () => setShowParaDialog(true),
    onPasteDefaults: () => setShowAutoCorrect(true),
    onTableDialog: (
      kind: TableDialogKind,
      initialTab?: TablePropertiesTab,
      returnFocus?: HTMLElement,
    ) => {
      if (
        editor &&
        editableOrToast(editor) &&
        ensureCaretInTable(editor.state, editor.view.dispatch)
      ) {
        tableDialogOptions = { initialTab, returnFocus }
        setTableDialog(kind)
      }
    },
    onToggleTableGridlines: toggleTableGridlines,
    onOpen: () => void openFile(),
    onSave: () => void save(false),
    onSaveAs: () => void save(true),
    onToggleAi: () => setShowAi((v) => !v),
    onSection: (next: SectionSettings) => {
      // layout applies to the cursor's section; the final section's sectPr goes through SaveOptions.section (also drives canvas geometry)
      setSections((prev) =>
        prev.map((s, i) => (i === activeSection ? { ...s, settings: next } : s)),
      )
      if (sections.length <= 1 || activeSection === sections.length - 1) {
        setSection(next)
        setSectionDirty(true)
      } else {
        setSectionsDirty((d) => (d.includes(activeSection) ? d : [...d, activeSection]))
        setStatus(t('appSectionSettingsApplied', { n: activeSection + 1 }))
      }
    },
    onPaperSizeAll: (
      portraitW: number,
      portraitH: number,
      orientation: SectionSettings['orientation'],
    ) => {
      const sized = (s: SectionSettings): SectionSettings =>
        orientation === 'landscape'
          ? { ...s, orientation, pageWidth: portraitH, pageHeight: portraitW }
          : { ...s, orientation, pageWidth: portraitW, pageHeight: portraitH }
      setSections((prev) => prev.map((s) => ({ ...s, settings: sized(s.settings) })))
      if (section) {
        setSection(sized(section))
        setSectionDirty(true)
      }
      const earlier = sections.slice(0, -1).map((_, i) => i)
      if (earlier.length > 0) setSectionsDirty((d) => [...new Set([...d, ...earlier])])
    },
    onMirrorMargins: (on: boolean) => {
      if (on === mirrorMargins) return
      setMirrorMargins(on)
      setMirrorMarginsDirty(true)
    },
    onInsertSectionBreak: (type: 'nextPage' | 'continuous' | 'evenPage' | 'oddPage') =>
      insertSectionBreak(type),
    onPageColor: (next: string | null) => {
      setPageColor(next)
      setPageColorDirty(true)
    },
    onWatermark: (next: string | null) => {
      setWatermark(next)
      setWatermarkDirty(true)
      setWatermarkStyle(null)
      setWatermarkPicture(null)
      setStatus(next ? t('appWatermarkSet', { text: next }) : t('appWatermarkRemoved'))
    },
    onThemeFonts: (fonts: ThemeFonts) => {
      setThemeFonts(fonts)
      setThemeFontsDirty(true)
      setStatus(t('appThemeFontsChanged'))
    },
    onThemeColors: (colors: ThemeColors) => {
      setThemeColors(colors)
      setThemeColorsDirty(true)
      setStatus(t('appThemeColorsApplied', { name: colors.name ?? '' }))
    },
    onInkTool: setInkTool,
    onInkPen: setInkPen,
    onInkHighlighter: setInkHighlighter,
    onInkClearAll: clearInks,
    onInsertNote: insertNote,
    onAddSource: (source: SourceInfo) => {
      setSources((prev) => [...prev, source])
      setSourcesDirty(true)
      setStatus(t('appSourceAdded', { title: source.title }))
    },
    headingPages,
    onZoom: setZoom,
    onZoomFit: zoomFit,
    onZoomDialog: () => setShowZoomDialog(true),
    onDarkPage: updateDarkPage,
    // Word's Editor / Translate start working as soon as they're clicked
    onAiPreset: (presetId: string) => {
      launchAgent('send-preset', { presetId })
    },
    onHeader: (next: HeaderFooter) => commitHfAt(0, 'header', headerAreaView, next),
    onPageNumFormat: openPgNumModal,
    onInsertField: insertField,
    onFooter: (next: HeaderFooter) => commitHfAt(lastSectionIdx, 'footer', footerAreaView, next),
    onHfAction: (action: HfAction) => onHfAction(action),
    onHfEdit: (kind: 'header' | 'footer') => openHfEditor(kind),
    onShowMarks: setShowMarks,
    onShowRuler: setShowRuler,
    onShowNav: setShowNav,
    onShowComments: () => setShowComments(true),
    onNewComment: startNewComment,
    onDeleteComment: () => deleteCommentAtCaretImpl(reviewCtxRef.current),
    onDeleteAllComments: (resolvedOnly: boolean) =>
      deleteAllCommentsImpl(reviewCtxRef.current, resolvedOnly),
    onGotoComment: (dir: 1 | -1) => gotoCommentImpl(reviewCtxRef.current, dir),
    onTrackChanges: setTrackChanges,
    onSpellcheck: (on: boolean) => {
      if (largeDocSpellOff) setLargeDocSpellOff(false)
      setSpellcheck(on)
    },
    onRevisionDisplay: (mode: RevisionDisplayMode) => {
      markupPickedRef.current = true
      setRevisionDisplay(mode)
    },
    onAcceptRevision: (all: boolean) => handleRevision('accept', all),
    onRejectRevision: (all: boolean) => handleRevision('reject', all),
    onGotoRevision: (dir: 1 | -1) => {
      if (!editor) return
      const target = nextRevision(editor, dir)
      if (!target) return
      // Word: navigating onto a change hidden by the current view shows All
      // Markup; the view switch must commit before the scroll can find the text
      if (revisionHiddenIn(revisionDisplayRef.current, target.kind)) {
        setRevisionDisplay('all')
        window.setTimeout(() => selectRevision(editor, target), 0)
      } else selectRevision(editor, target)
    },
    onProtectDoc: () => {
      protectionActions.invalidate()
      setShowProtectDialog(true)
    },
    onCompare: () => void compareWithFile(),
    onViewMode: setViewMode,
    onReadMode: setReadMode,
    onShowGrid: setShowGrid,
    onSplitView: setSplitView,
    onPagePreview: () => setShowPagePreview(true),
  })

  const closeCommentsPanel = $derived.by(() => {
    void [cancelNewComment]
    return () => {
      setShowComments(false)
      cancelNewComment()
    }
  })

  const marginHandlersRef = {
    get current(): MarginHandlers {
      return {
        onChangeBar: (pos) => {
          setRevisionDisplay('all')
          if (!editor) return
          // the bar sits on the change's own line, so it is already in view: just
          // select it; row / cell bars carry a node position, so snap to the nearest text
          const { doc, tr } = editor.state
          const resolvedPosition = doc.resolve(Math.min(pos, doc.content.size))
          editor.view.dispatch(
            tr.setSelection(TextSelection.near(resolvedPosition, 1)).setMeta(TRACK_IGNORE, true),
          )
        },
        onCommentBalloon: (id) => {
          setShowComments(true)
          setCommentFocus({ id, nonce: Date.now() })
        },
      }
    },
  }

  const hasDoc = $derived(!!doc)

  let histState = $state.raw({ canUndo: false, canRedo: false })
  const setHistState = (
    value: typeof histState | ((previous: typeof histState) => typeof histState),
  ): void => {
    histState =
      typeof value === 'function'
        ? (value as (previous: typeof histState) => typeof histState)(histState)
        : value
  }

  $effect(() => {
    void [editor, doc?.parsed]
    return untrack(() => {
      if (!editor) return
      const refresh = ({ transaction }: { transaction?: { docChanged: boolean } } = {}) => {
        setHistState({ canUndo: editor.can().undo(), canRedo: editor.can().redo() })
        if (transaction?.docChanged) setDocVersion((v) => v + 1)
      }
      refresh()
      editor.on('transaction', refresh)
      return () => {
        editor.off('transaction', refresh)
      }
    })
  })

  const paperW = $derived(canvasBox ? paperWidthPx(sections, canvasSection) : 0)

  const pageLeftOf = (set: SectionSettings) => pageLeftPx(set, paperW)

  const mixedPaper = $derived(
    viewMode === 'print' && !readMode && sections.some((s) => pageLeftOf(s.settings) > 0.5),
  )

  const lastSection = $derived(sections[sections.length - 1]?.settings ?? section)

  const lastBox = $derived(lastSection ? sectionPageBox(lastSection) : null)

  const firstPageMargins = $derived(
    canvasSection
      ? pageMargins(canvasSection, sections[0]?.pageNumberStart ?? 1, mirrorMargins)
      : null,
  )

  const lastPageMargins = $derived(
    lastSection ? pageMargins(lastSection, lastPageNo?.num ?? 1, mirrorMargins) : null,
  )

  const edgeFooterStyle = $derived(
    lastBox &&
      canvasBox &&
      lastPageMargins &&
      (paperW - lastBox.width > 0.5 ||
        Math.abs(lastBox.contentWidth - canvasBox.contentWidth) > 0.5 ||
        mirrorMargins)
      ? {
          width: `${lastBox.contentWidth}px`,
          left: `${pageLeftOf(lastSection!) + twipsToPx(lastPageMargins.left)}px`,
          transform: 'none',
          bottom: `${lastBox.footerDist}px`,
        }
      : undefined,
  )

  const edgeHeaderStyle = $derived(
    canvasBox &&
      canvasSection &&
      firstPageMargins &&
      (paperW - canvasBox.width > 0.5 || mirrorMargins)
      ? {
          width: `${canvasBox.contentWidth}px`,
          left: `${pageLeftOf(canvasSection) + twipsToPx(firstPageMargins.left)}px`,
          transform: 'none',
        }
      : undefined,
  )

  const rulerBase = $derived(sections[activeSection]?.settings ?? section)

  const rulerSwap = $derived(mirrorMargins && caretPageNo % 2 === 0)

  const rulerSection = $derived(
    rulerBase && rulerSwap
      ? { ...rulerBase, marginLeft: rulerBase.marginRight, marginRight: rulerBase.marginLeft }
      : rulerBase,
  )

  const docZoomStyle = $derived({
    zoom: zoom / 100,
    '--page-w': canvasBox ? `${paperW}px` : undefined,
    '--page-h': canvasBox ? `${canvasBox.height}px` : undefined,
    '--section-content-w': canvasBox ? `${canvasBox.contentWidth}px` : undefined,
    '--page-pad': canvasSection
      ? `${canvasTop}px ${twipsToPx(canvasSection.marginRight)}px ${canvasBottom}px ${twipsToPx(canvasSection.marginLeft)}px`
      : undefined,
    '--header-dist': canvasBox ? `${canvasBox.headerDist}px` : undefined,
    '--footer-dist': canvasBox ? `${canvasBox.footerDist}px` : undefined,
    '--page-bg': pageColor ? `#${pageColor}` : undefined,
    '--page-cols': colFlow && viewMode === 'print' ? colFlow.cols : undefined,
    // end-of-document footnote area sits on the last page's sheet
    '--last-page-w': mixedPaper && lastBox ? `${lastBox.width}px` : undefined,
    '--last-page-x': mixedPaper && lastSection ? `${pageLeftOf(lastSection)}px` : undefined,
  } as CSSProperties)

  const workspaceClass = $derived(
    [
      'workspace',
      darkPage && !pageColor ? 'page-dark' : '',
      darkPage && !themeDark ? 'workspace-dark' : '',
    ]
      .filter(Boolean)
      .join(' '),
  )

  const docZoomClass = $derived(
    [
      'doc-zoom',
      showMarks ? 'show-marks' : '',
      `view-${viewMode}`,
      showGrid ? 'show-grid' : '',
      tableGridlines ? 'show-table-gridlines' : '',
    ].join(' '),
  )
  return {
    webHost,
    serializeDocument,
    captureSaveReceipt,
    initializeDocument,
    pickDocumentImage,
    adoptSavedFile,
    get disposed() {
      return disposed
    },
    control: (request: ControlRequest) => handleDocsControl(request, editor, doc !== null),
    get twipsToPx() {
      return twipsToPx
    },
    get docThemeCss() {
      return docThemeCss
    },
    get docBodyFont() {
      return docBodyFont
    },
    get EMPTY_BLOCKS() {
      return EMPTY_BLOCKS
    },
    get commentThreadAtCaretImpl() {
      return commentThreadAtCaretImpl
    },
    get wordRangeAtCaret() {
      return wordRangeAtCaret
    },
    get isImageFileDrag() {
      return isImageFileDrag
    },
    get imageFilesFromDataTransfer() {
      return imageFilesFromDataTransfer
    },
    get insertImageFilesAtCoords() {
      return insertImageFilesAtCoords
    },
    get setParaAttrs() {
      return setParaAttrs
    },
    get hfHasVisibleContent() {
      return hfHasVisibleContent
    },
    get hfStripGeom() {
      return hfStripGeom
    },
    get setFieldInstr() {
      return setFieldInstr
    },

    get lang() {
      return lang
    },
    get addPictureBullet() {
      return addPictureBullet
    },
    get currentListValue() {
      return currentListValue
    },
    get hasPreviousList() {
      return hasPreviousList
    },
    get setNumberingValueImpl() {
      return setNumberingValueImpl
    },
    get customLevelFromNumberingLevel() {
      return customLevelFromNumberingLevel
    },
    get editListLevelImpl() {
      return editListLevelImpl
    },
    get hfWithPhantom() {
      return hfWithPhantom
    },
    get hfLayoutResolved() {
      return hfLayoutResolved
    },
    get resolveHf() {
      return resolveHf
    },
    get setPageGaps() {
      return setPageGaps
    },
    get syncCutOverlays() {
      return syncCutOverlays
    },
    get syncPageBorders() {
      return syncPageBorders
    },
    get syncLineNumbers() {
      return syncLineNumbers
    },
    get syncPageSheets() {
      return syncPageSheets
    },
    get clearMarginAnnotations() {
      return clearMarginAnnotations
    },
    get clearFloatShifts() {
      return clearFloatShifts
    },
    get doc() {
      return doc
    },
    get setDoc() {
      return setDoc
    },
    get protectionContextRef() {
      return protectionContextRef
    },
    get protectionLifetime() {
      return protectionLifetime
    },
    get protectionActions() {
      return protectionActions
    },
    get docLoading() {
      return docLoading
    },
    get setDocLoading() {
      return setDocLoading
    },
    get bootPendingRef() {
      return bootPendingRef
    },
    get bootHandledRef() {
      return bootHandledRef
    },
    get docPwdPrompt() {
      return docPwdPrompt
    },
    get setDocPwdPrompt() {
      return setDocPwdPrompt
    },
    get showProtectDialog() {
      return showProtectDialog
    },
    get setShowProtectDialog() {
      return setShowProtectDialog
    },
    get modifyPwdPrompt() {
      return modifyPwdPrompt
    },
    get setModifyPwdPrompt() {
      return setModifyPwdPrompt
    },
    get _recent() {
      return _recent
    },
    get setRecent() {
      return setRecent
    },
    get settings() {
      return settings
    },
    get setSettings() {
      return setSettings
    },
    get showAi() {
      return showAi
    },
    get setShowAi() {
      return setShowAi
    },
    get spellcheck() {
      return spellcheck
    },
    get setSpellcheck() {
      return setSpellcheck
    },
    get largeDocSpellOff() {
      return largeDocSpellOff
    },
    get setLargeDocSpellOff() {
      return setLargeDocSpellOff
    },
    get spellcheckActive() {
      return spellcheckActive
    },
    get spellcheckActiveRef() {
      return spellcheckActiveRef
    },
    get aiPanelKey() {
      return aiPanelKey
    },
    get setAiPanelKey() {
      return setAiPanelKey
    },
    get ribbonTabRequest() {
      return ribbonTabRequest
    },
    get setRibbonTabRequest() {
      return setRibbonTabRequest
    },
    get status() {
      return status
    },
    get setStatus() {
      return setStatus
    },
    get zoom() {
      return zoom
    },
    get setZoom() {
      return setZoom
    },
    get scrollContainerRef() {
      return scrollContainerRef
    },
    get themeDark() {
      return themeDark
    },
    get docThemeDark() {
      return docThemeDark
    },
    get darkPage() {
      return darkPage
    },
    get setDarkPage() {
      return setDarkPage
    },
    get darkPageRef() {
      return darkPageRef
    },
    get updateDarkPage() {
      return updateDarkPage
    },
    get section() {
      return section
    },
    get setSection() {
      return setSection
    },
    get sections() {
      return sections
    },
    get setSections() {
      return setSections
    },
    get sectionDirty() {
      return sectionDirty
    },
    get setSectionDirty() {
      return setSectionDirty
    },
    get activeSection() {
      return activeSection
    },
    get setActiveSection() {
      return setActiveSection
    },
    get caretPageNo() {
      return caretPageNo
    },
    get setCaretPageNo() {
      return setCaretPageNo
    },
    get locateCaretPageRef() {
      return locateCaretPageRef
    },
    get sectionsDirty() {
      return sectionsDirty
    },
    get setSectionsDirty() {
      return setSectionsDirty
    },
    get trailingStartType() {
      return trailingStartType
    },
    get setTrailingStartType() {
      return setTrailingStartType
    },
    get pageColor() {
      return pageColor
    },
    get setPageColor() {
      return setPageColor
    },
    get pageColorDirty() {
      return pageColorDirty
    },
    get setPageColorDirty() {
      return setPageColorDirty
    },
    get header() {
      return header
    },
    get setHeader() {
      return setHeader
    },
    get headerDirty() {
      return headerDirty
    },
    get setHeaderDirty() {
      return setHeaderDirty
    },
    get footer() {
      return footer
    },
    get setFooter() {
      return setFooter
    },
    get footerDirty() {
      return footerDirty
    },
    get setFooterDirty() {
      return setFooterDirty
    },
    get hfVariants() {
      return hfVariants
    },
    get setHfVariants() {
      return setHfVariants
    },
    get hfVariantsDirty() {
      return hfVariantsDirty
    },
    get setHfVariantsDirty() {
      return setHfVariantsDirty
    },
    get titlePg() {
      return titlePg
    },
    get setTitlePg() {
      return setTitlePg
    },
    get titlePgDirty() {
      return titlePgDirty
    },
    get setTitlePgDirty() {
      return setTitlePgDirty
    },
    get evenOddHf() {
      return evenOddHf
    },
    get setEvenOddHf() {
      return setEvenOddHf
    },
    get evenOddHfDirty() {
      return evenOddHfDirty
    },
    get setEvenOddHfDirty() {
      return setEvenOddHfDirty
    },
    get mirrorMargins() {
      return mirrorMargins
    },
    get setMirrorMargins() {
      return setMirrorMargins
    },
    get mirrorMarginsDirty() {
      return mirrorMarginsDirty
    },
    get setMirrorMarginsDirty() {
      return setMirrorMarginsDirty
    },
    get pageInfo() {
      return pageInfo
    },
    get setPageInfo() {
      return setPageInfo
    },
    get lastPageNo() {
      return lastPageNo
    },
    get setLastPageNo() {
      return setLastPageNo
    },
    get pgNumModal() {
      return pgNumModal
    },
    get setPgNumModal() {
      return setPgNumModal
    },
    get pgNumEdit() {
      return pgNumEdit
    },
    get setPgNumEdit() {
      return setPgNumEdit
    },
    get pgNumDirtySections() {
      return pgNumDirtySections
    },
    get setPgNumDirtySections() {
      return setPgNumDirtySections
    },
    get pendingNumbering() {
      return pendingNumbering
    },
    get setPendingNumbering() {
      return setPendingNumbering
    },
    get numberingDirty() {
      return numberingDirty
    },
    get sectionHfEdits() {
      return sectionHfEdits
    },
    get setSectionHfEdits() {
      return setSectionHfEdits
    },
    get hfLinks() {
      return hfLinks
    },
    get setHfLinks() {
      return setHfLinks
    },
    get hfEditing() {
      return hfEditing
    },
    get setHfEditing() {
      return setHfEditing
    },
    get hfEditingRef() {
      return hfEditingRef
    },
    get edgeHfTarget() {
      return edgeHfTarget
    },
    get docVersion() {
      return docVersion
    },
    get setDocVersion() {
      return setDocVersion
    },
    get hfEditorRef() {
      return hfEditorRef
    },
    get hfAreaEditRequest() {
      return hfAreaEditRequest
    },
    get setHfAreaEditRequest() {
      return setHfAreaEditRequest
    },
    get multiHf() {
      return multiHf
    },
    get areaView() {
      return areaView
    },
    get headerAreaView() {
      return headerAreaView
    },
    get footerAreaView() {
      return footerAreaView
    },
    get commitHf() {
      return commitHf
    },
    get toggleTitlePg() {
      return toggleTitlePg
    },
    get showMarks() {
      return showMarks
    },
    get setShowMarks() {
      return setShowMarks
    },
    get showRuler() {
      return showRuler
    },
    get setShowRuler() {
      return setShowRuler
    },
    get showNav() {
      return showNav
    },
    get setShowNav() {
      return setShowNav
    },
    get closeNav() {
      return closeNav
    },
    get viewMode() {
      return viewMode
    },
    get setViewMode() {
      return setViewMode
    },
    get readMode() {
      return readMode
    },
    get setReadModeState() {
      return setReadModeState
    },
    get setReadMode() {
      return setReadMode
    },
    get showGrid() {
      return showGrid
    },
    get setShowGrid() {
      return setShowGrid
    },
    get splitView() {
      return splitView
    },
    get setSplitView() {
      return setSplitView
    },
    get showPagePreview() {
      return showPagePreview
    },
    get setShowPagePreview() {
      return setShowPagePreview
    },
    get splitHtml() {
      return splitHtml
    },
    get setSplitHtml() {
      return setSplitHtml
    },
    get showFind() {
      return showFind
    },
    get setShowFind() {
      return setShowFind
    },
    get imageDragOver() {
      return imageDragOver
    },
    get setImageDragOver() {
      return setImageDragOver
    },
    get findFocusInput() {
      return findFocusInput
    },
    get setFindFocusInput() {
      return setFindFocusInput
    },
    get findFocusReplace() {
      return findFocusReplace
    },
    get setFindFocusReplace() {
      return setFindFocusReplace
    },
    get findFocusGoTo() {
      return findFocusGoTo
    },
    get setFindFocusGoTo() {
      return setFindFocusGoTo
    },
    get paginationContext() {
      return paginationContext
    },
    get pageLayoutRef() {
      return pageLayoutRef
    },
    get showShortcuts() {
      return showShortcuts
    },
    get setShowShortcuts() {
      return setShowShortcuts
    },
    get showAutoCorrect() {
      return showAutoCorrect
    },
    get setShowAutoCorrect() {
      return setShowAutoCorrect
    },
    get showPreferences() {
      return showPreferences
    },
    get setShowPreferences() {
      return setShowPreferences
    },
    get ribbonActionsRef() {
      return ribbonActionsRef
    },
    get showComments() {
      return showComments
    },
    get setShowComments() {
      return setShowComments
    },
    get showStylesPane() {
      return showStylesPane
    },
    get setShowStylesPane() {
      return setShowStylesPane
    },
    get commentFocus() {
      return commentFocus
    },
    get setCommentFocus() {
      return setCommentFocus
    },
    get defaultFonts() {
      return defaultFonts
    },
    get setDefaultFonts() {
      return setDefaultFonts
    },
    get fontSettingsVersionRef() {
      return fontSettingsVersionRef
    },
    get fontSettingsPendingRef() {
      return fontSettingsPendingRef
    },
    get styleUpserts() {
      return styleUpserts
    },
    get setStyleUpserts() {
      return setStyleUpserts
    },
    get comments() {
      return comments
    },
    get setCommentsState() {
      return setCommentsState
    },
    get commentsLiveRef() {
      return commentsLiveRef
    },
    get setComments() {
      return setComments
    },
    get commentsDirty() {
      return commentsDirty
    },
    get setCommentsDirty() {
      return setCommentsDirty
    },
    get watermark() {
      return watermark
    },
    get setWatermark() {
      return setWatermark
    },
    get watermarkDirty() {
      return watermarkDirty
    },
    get setWatermarkDirty() {
      return setWatermarkDirty
    },
    get watermarkStyle() {
      return watermarkStyle
    },
    get setWatermarkStyle() {
      return setWatermarkStyle
    },
    get watermarkPicture() {
      return watermarkPicture
    },
    get setWatermarkPicture() {
      return setWatermarkPicture
    },
    get pendingWatermarkImage() {
      return pendingWatermarkImage
    },
    get inkAnnotations() {
      return inkAnnotations
    },
    get setInkAnnotations() {
      return setInkAnnotations
    },
    get inksDirty() {
      return inksDirty
    },
    get setInksDirty() {
      return setInksDirty
    },
    get inkTool() {
      return inkTool
    },
    get setInkTool() {
      return setInkTool
    },
    get inkPen() {
      return inkPen
    },
    get setInkPen() {
      return setInkPen
    },
    get inkHighlighter() {
      return inkHighlighter
    },
    get setInkHighlighter() {
      return setInkHighlighter
    },
    get footnotes() {
      return footnotes
    },
    get setFootnotes() {
      return setFootnotes
    },
    get gapNoteIds() {
      return gapNoteIds
    },
    get setGapNoteIds() {
      return setGapNoteIds
    },
    get endnotes() {
      return endnotes
    },
    get setEndnotes() {
      return setEndnotes
    },
    get endnotesAreaTop() {
      return endnotesAreaTop
    },
    get setEndnotesAreaTop() {
      return setEndnotesAreaTop
    },
    get notesDirty() {
      return notesDirty
    },
    get setNotesDirty() {
      return setNotesDirty
    },
    get sources() {
      return sources
    },
    get setSources() {
      return setSources
    },
    get sourcesDirty() {
      return sourcesDirty
    },
    get setSourcesDirty() {
      return setSourcesDirty
    },
    get zoteroDocumentData() {
      return zoteroDocumentData
    },
    get setZoteroDocumentDataState() {
      return setZoteroDocumentDataState
    },
    get zoteroDocumentDataDirty() {
      return zoteroDocumentDataDirty
    },
    get setZoteroDocumentDataDirty() {
      return setZoteroDocumentDataDirty
    },
    get zoteroDocumentDataRef() {
      return zoteroDocumentDataRef
    },
    get setZoteroDocumentData() {
      return setZoteroDocumentData
    },
    get themeFonts() {
      return themeFonts
    },
    get setThemeFonts() {
      return setThemeFonts
    },
    get themeFontsDirty() {
      return themeFontsDirty
    },
    get setThemeFontsDirty() {
      return setThemeFontsDirty
    },
    get themeColors() {
      return themeColors
    },
    get setThemeColors() {
      return setThemeColors
    },
    get themeColorsDirty() {
      return themeColorsDirty
    },
    get setThemeColorsDirty() {
      return setThemeColorsDirty
    },
    get commentComposing() {
      return commentComposing
    },
    get setCommentComposing() {
      return setCommentComposing
    },
    get trackChanges() {
      return trackChanges
    },
    get setTrackChanges() {
      return setTrackChanges
    },
    get revisionDisplay() {
      return revisionDisplay
    },
    get setRevisionDisplay() {
      return setRevisionDisplay
    },
    get markupPickedRef() {
      return markupPickedRef
    },
    get revisionDisplayRef() {
      return revisionDisplayRef
    },
    get delSectBreaks() {
      return delSectBreaks
    },
    get protection() {
      return protection
    },
    get setProtection() {
      return setProtection
    },
    get protectionDirty() {
      return protectionDirty
    },
    get setProtectionDirty() {
      return setProtectionDirty
    },
    get writeProtection() {
      return writeProtection
    },
    get setWriteProtection() {
      return setWriteProtection
    },
    get writeProtectionDirty() {
      return writeProtectionDirty
    },
    get setWriteProtectionDirty() {
      return setWriteProtectionDirty
    },
    get removePersonalInfo() {
      return removePersonalInfo
    },
    get setRemovePersonalInfo() {
      return setRemovePersonalInfo
    },
    get removePersonalInfoDirty() {
      return removePersonalInfoDirty
    },
    get setRemovePersonalInfoDirty() {
      return setRemovePersonalInfoDirty
    },
    get modifyUnlocked() {
      return modifyUnlocked
    },
    get setModifyUnlocked() {
      return setModifyUnlocked
    },
    get compareResult() {
      return compareResult
    },
    get setCompareResult() {
      return setCompareResult
    },
    get desktopAutoSave() {
      return desktopAutoSave
    },
    get setAutoSave() {
      return setAutoSave
    },
    get autoSave() {
      return autoSave
    },
    get tornDown() {
      return tornDown
    },
    get setTornDown() {
      return setTornDown
    },
    get aiPreset() {
      return aiPreset
    },
    get setAiPreset() {
      return setAiPreset
    },
    get editQueue() {
      return editQueue
    },
    get setEditQueue() {
      return setEditQueue
    },
    get editQueueRef() {
      return editQueueRef
    },
    get queueSeqRef() {
      return queueSeqRef
    },
    get docCss() {
      return docCss
    },
    get setDocCss() {
      return setDocCss
    },
    get liveDocCjk() {
      return liveDocCjk
    },
    get setLiveDocCjk() {
      return setLiveDocCjk
    },
    get hfMeasureEpoch() {
      return hfMeasureEpoch
    },
    get setHfMeasureEpoch() {
      return setHfMeasureEpoch
    },
    get parsedDocCjk() {
      return parsedDocCjk
    },
    get liveLineFactor() {
      return liveLineFactor
    },
    get stats() {
      return stats
    },
    get setStats() {
      return setStats
    },
    get showLinkModal() {
      return showLinkModal
    },
    get setShowLinkModal() {
      return setShowLinkModal
    },
    get fieldEdit() {
      return fieldEdit
    },
    get setFieldEdit() {
      return setFieldEdit
    },
    get showTableModal() {
      return showTableModal
    },
    get setShowTableModal() {
      return setShowTableModal
    },
    get showZoomDialog() {
      return showZoomDialog
    },
    get setShowZoomDialog() {
      return setShowZoomDialog
    },
    get showEquationModal() {
      return showEquationModal
    },
    get setShowEquationModal() {
      return setShowEquationModal
    },
    get eqEditTarget() {
      return eqEditTarget
    },
    get setEqEditTarget() {
      return setEqEditTarget
    },
    get ctxMenu() {
      return ctxMenu
    },
    get setCtxMenu() {
      return setCtxMenu
    },
    get ctxSeq() {
      return ctxSeq
    },
    get viewImage() {
      return viewImage
    },
    get setViewImage() {
      return setViewImage
    },
    get saveImageAs() {
      return saveImageAs
    },
    get formatDialogOwner() {
      return formatDialogOwner
    },
    get showFontDialog() {
      return showFontDialog
    },
    get setShowFontDialog() {
      return setShowFontDialog
    },
    get showParaDialog() {
      return showParaDialog
    },
    get setShowParaDialog() {
      return setShowParaDialog
    },
    get tableDialogOptions() {
      return tableDialogOptions
    },
    get tableDialog() {
      return tableDialog
    },
    get setTableDialog() {
      return setTableDialog
    },
    get tableGridlines() {
      return tableGridlines
    },
    get setTableGridlines() {
      return setTableGridlines
    },
    get toggleTableGridlines() {
      return toggleTableGridlines
    },
    get tableSection() {
      return tableSection
    },
    get tableSectionWidthPx() {
      return tableSectionWidthPx
    },
    get forceRender() {
      return forceRender
    },
    get dirtyRef() {
      return dirtyRef
    },
    get saveInFlightRef() {
      return saveInFlightRef
    },
    get saveIncompleteRef() {
      return saveIncompleteRef
    },
    get editorRef() {
      return editorRef
    },
    get zoteroControllerRef() {
      return zoteroControllerRef
    },
    get editor() {
      void editorEpoch
      return editor
    },
    get hfSectionsMemoRef() {
      return hfSectionsMemoRef
    },
    get hfSections() {
      return hfSections
    },
    get hfState() {
      return hfState
    },
    get hfResolveAt() {
      return hfResolveAt
    },
    get hfValueAt() {
      return hfValueAt
    },
    get hfLinkedAt() {
      return hfLinkedAt
    },
    get lastSectionIdx() {
      return lastSectionIdx
    },
    get shownHeader() {
      return shownHeader
    },
    get shownFooter() {
      return shownFooter
    },
    get headerOwner() {
      return headerOwner
    },
    get footerOwner() {
      return footerOwner
    },
    get headerOwnerKey() {
      return headerOwnerKey
    },
    get footerOwnerKey() {
      return footerOwnerKey
    },
    get hfImagesOf() {
      return hfImagesOf
    },
    get commitHfAt() {
      return commitHfAt
    },
    get setHfLink() {
      return setHfLink
    },
    get setHfDistance() {
      return setHfDistance
    },
    get spellcheckWasOn() {
      return spellcheckWasOn
    },
    get respellKickBusy() {
      return respellKickBusy
    },
    get respellNonce() {
      return respellNonce
    },
    get setRespellNonce() {
      return setRespellNonce
    },
    get respellNonceSeen() {
      return respellNonceSeen
    },
    get spellDiag() {
      return spellDiag
    },
    get zoomAnchorRef() {
      return zoomAnchorRef
    },
    get scrollPosRef() {
      return scrollPosRef
    },
    get prevZoomRef() {
      return prevZoomRef
    },
    get editRestriction() {
      return editRestriction
    },
    get writeLocked() {
      return writeLocked
    },
    get isProtected() {
      return isProtected
    },
    get commentsAllowed() {
      return commentsAllowed
    },
    get trackChangesForced() {
      return trackChangesForced
    },
    get pendingMixedExportRef() {
      return pendingMixedExportRef
    },
    get pendingExportTick() {
      return pendingExportTick
    },
    get setPendingExportTick() {
      return setPendingExportTick
    },
    get showPrintDialog() {
      return showPrintDialog
    },
    get setShowPrintDialog() {
      return setShowPrintDialog
    },
    get printAutoOpenedPreviewRef() {
      return printAutoOpenedPreviewRef
    },
    get fileCtxRef() {
      return fileCtxRef
    },
    get loadFile() {
      return loadFile
    },
    get resetFile() {
      return resetFile
    },
    get commitOpenedFile() {
      return commitOpenedFile
    },
    get openFile() {
      return openFile
    },
    get newFile() {
      return newFile
    },
    get openRecent() {
      return openRecent
    },
    get save() {
      return save
    },
    get pendingSectionSaveRef() {
      return pendingSectionSaveRef
    },
    get effectiveSectPrXml() {
      return effectiveSectPrXml
    },
    get insertSectionBreak() {
      return insertSectionBreak
    },
    get insertSectionBreakRef() {
      return insertSectionBreakRef
    },
    get numIdFloorRef() {
      return numIdFloorRef
    },
    get numberingCtxRef() {
      return numberingCtxRef
    },
    get createCustomListDef() {
      return createCustomListDef
    },
    get allocateListNumId() {
      return allocateListNumId
    },
    get restartNumbering() {
      return restartNumbering
    },
    get continueNumbering() {
      return continueNumbering
    },
    get listDialog() {
      return listDialog
    },
    get setListDialog() {
      return setListDialog
    },
    get listRecentsEpoch() {
      return listRecentsEpoch
    },
    get setListRecentsEpoch() {
      return setListRecentsEpoch
    },
    get recentLists() {
      return recentLists
    },
    get documentLists() {
      return documentLists
    },
    get applyDefinedList() {
      return applyDefinedList
    },
    get changeListLevel() {
      return changeListLevel
    },
    get listTarget() {
      return listTarget
    },
    get fieldValue() {
      return fieldValue
    },
    get insertField() {
      return insertField
    },
    get updateFields() {
      return updateFields
    },
    get openPgNumModal() {
      return openPgNumModal
    },
    get pgNumSectionIndex() {
      return pgNumTarget?.index ?? activeSection
    },
    get pgNumFormatWritable() {
      void editorEpoch
      return pgNumTargetIsCurrent()
    },
    get applyPgNumFormat() {
      return applyPgNumFormat
    },
    get exportPdf() {
      return exportPdf
    },
    get exportHtml() {
      return exportHtml
    },
    get exportImages() {
      return exportImages
    },
    get printDoc() {
      return printDoc
    },
    get documentCommands() {
      return documentCommands
    },
    get headlessExportStartedRef() {
      return headlessExportStartedRef
    },
    get closePrintDialog() {
      return closePrintDialog
    },
    get notePrompt() {
      return notePrompt
    },
    get setNotePrompt() {
      return setNotePrompt
    },
    get reviewCtxRef() {
      void editorEpoch
      return reviewCtxRef
    },
    get insertNote() {
      return insertNote
    },
    get editNote() {
      return editNote
    },
    get submitNote() {
      return submitNote
    },
    get deleteNote() {
      return deleteNote
    },
    get cancelNewComment() {
      return cancelNewComment
    },
    get startNewComment() {
      return startNewComment
    },
    get submitNewComment() {
      return submitNewComment
    },
    get replyToComment() {
      return replyToComment
    },
    get editComment() {
      return editComment
    },
    get resolveComment() {
      return resolveComment
    },
    get deleteComment() {
      return deleteComment
    },
    get handleRevision() {
      return handleRevision
    },
    get addInk() {
      return addInk
    },
    get removeInks() {
      return removeInks
    },
    get clearInks() {
      return clearInks
    },
    get compareWithFile() {
      return compareWithFile
    },
    get markupExtra() {
      return markupExtra
    },
    get rawFitWidth() {
      return rawFitWidth
    },
    get lastFitRef() {
      return lastFitRef
    },
    get zoomLiveRef() {
      return zoomLiveRef
    },
    get fitZoomFor() {
      return fitZoomFor
    },
    get zoomFit() {
      return zoomFit
    },
    get preReadZoomRef() {
      return preReadZoomRef
    },
    get noteStyleOf() {
      return noteStyleOf
    },
    get noteRenderInfoOf() {
      return noteRenderInfoOf
    },
    get noteNo() {
      return noteNo
    },
    get footnoteBandsOf() {
      return footnoteBandsOf
    },
    get gridPitchPt() {
      return gridPitchPt
    },
    get mixedGridPitchPt() {
      return mixedGridPitchPt
    },
    get charSpacePt() {
      return charSpacePt
    },
    get hfPhantom() {
      return hfPhantom
    },
    get singleHfPx() {
      return singleHfPx
    },
    get effTopSingle() {
      return effTopSingle
    },
    get effBottomSingle() {
      return effBottomSingle
    },
    get canvasSection() {
      return canvasSection
    },
    get canvasBox() {
      return canvasBox
    },
    get canvasTop() {
      return canvasTop
    },
    get canvasBottom() {
      return canvasBottom
    },
    get singleFirstContentH() {
      return singleFirstContentH
    },
    get hfHeightsOf() {
      return hfHeightsOf
    },
    get defaultParaStyle() {
      return defaultParaStyle
    },
    get blockByDocxIndex() {
      return blockByDocxIndex
    },
    get blockMetaOf() {
      return blockMetaOf
    },
    get pageFootnotesOf() {
      return pageFootnotesOf
    },
    get endnoteItems() {
      return endnoteItems
    },
    get colMode() {
      return colMode
    },
    get colFlow() {
      return colFlow
    },
    get hasVAlign() {
      return hasVAlign
    },
    get hasVertical() {
      return hasVertical
    },
    get measureSingleFlow() {
      return measureSingleFlow
    },
    get colGeomsFor() {
      return colGeomsFor
    },
    get headingPages() {
      return headingPages
    },
    get wordCount() {
      return wordCount
    },
    get setWordCount() {
      return setWordCount
    },
    get revisionCount() {
      return revisionCount
    },
    get setRevisionCount() {
      return setRevisionCount
    },
    get openStats() {
      return openStats
    },
    get runAiProofread() {
      return runAiProofread
    },
    get anyDirtyRef() {
      return anyDirtyRef
    },
    get hasUnsavedChanges() {
      return hasUnsavedChanges
    },
    get jumpToAnchor() {
      return jumpToAnchor
    },
    get openLink() {
      return openLink
    },
    get onDocClick() {
      return onDocClick
    },
    get onDocContextMenu() {
      return onDocContextMenu
    },
    get startGapHfEdit() {
      return startGapHfEdit
    },
    get startGapHfEditRef() {
      return startGapHfEditRef
    },
    get commitHfAtRef() {
      return commitHfAtRef
    },
    get firstPageNoText() {
      return firstPageNoText
    },
    get lastPageNoText() {
      return lastPageNoText
    },
    get lastPageIdx() {
      return lastPageIdx
    },
    get openHfEditor() {
      return openHfEditor
    },
    get toggleEvenOddHf() {
      return toggleEvenOddHf
    },
    get onHfAction() {
      return onHfAction
    },
    get hfEditingInfo() {
      return hfEditingInfo
    },
    get hfSectionLabel() {
      return hfSectionLabel
    },
    get onDocDoubleClick() {
      return onDocDoubleClick
    },
    get liveStyles() {
      return liveStyles
    },
    get setLiveStyles() {
      return setLiveStyles
    },
    get formatState() {
      return formatState
    },
    get ribbonStyles() {
      return ribbonStyles
    },
    get ribbonStylesRef() {
      return ribbonStylesRef
    },
    get getQueueItem() {
      return getQueueItem
    },
    get queueAdd() {
      return queueAdd
    },
    get queueUpdate() {
      return queueUpdate
    },
    get queueRemove() {
      return queueRemove
    },
    get queueClear() {
      return queueClear
    },
    get queueConsume() {
      return queueConsume
    },
    get queueFocus() {
      return queueFocus
    },
    get askSendNow() {
      return askSendNow
    },
    get launchAgent() {
      return launchAgent
    },
    get setAgentLauncher() {
      return setAgentLauncher
    },
    get agentStores() {
      return agentStores
    },
    get aiCommentsAccess() {
      return aiCommentsAccess
    },
    get aiNotesMirror() {
      return aiNotesMirror
    },
    get aiNotesAccess() {
      return aiNotesAccess
    },
    get aiHfCtx() {
      return aiHfCtx
    },
    get aiHfCtxRef() {
      return aiHfCtxRef
    },
    get aiStyleUpsertsRef() {
      return aiStyleUpsertsRef
    },
    get upsertStyleDef() {
      return upsertStyleDef
    },
    get aiDocExtras() {
      return aiDocExtras
    },
    get aiHfAccess() {
      return aiHfAccess
    },
    get aiPageCtx() {
      return aiPageCtx
    },
    get aiPageCtxRef() {
      return aiPageCtxRef
    },
    get aiPageSetupAccess() {
      return aiPageSetupAccess
    },
    get ribbonActions() {
      return ribbonActions
    },
    get closeCommentsPanel() {
      return closeCommentsPanel
    },
    get marginHandlersRef() {
      return marginHandlersRef
    },
    get hasDoc() {
      return hasDoc
    },
    get histState() {
      return histState
    },
    get setHistState() {
      return setHistState
    },
    get paperW() {
      return paperW
    },
    get pageLeftOf() {
      return pageLeftOf
    },
    get mixedPaper() {
      return mixedPaper
    },
    get lastSection() {
      return lastSection
    },
    get lastBox() {
      return lastBox
    },
    get firstPageMargins() {
      return firstPageMargins
    },
    get lastPageMargins() {
      return lastPageMargins
    },
    get edgeFooterStyle() {
      return edgeFooterStyle
    },
    get edgeHeaderStyle() {
      return edgeHeaderStyle
    },
    get rulerBase() {
      return rulerBase
    },
    get rulerSwap() {
      return rulerSwap
    },
    get rulerSection() {
      return rulerSection
    },
    get docZoomStyle() {
      return docZoomStyle
    },
    get workspaceClass() {
      return workspaceClass
    },
    get docZoomClass() {
      return docZoomClass
    },
  }
}
export type DocumentController = ReturnType<typeof createDocumentController>
