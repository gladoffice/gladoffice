// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Document lifecycle: open/new (full state reset from a parsed docx), print, and the
 * PDF, page-image and HTML exports; the save's serialization is doc-bytes.ts. The controller passes a
 * FileActionContext built fresh per call so state never goes stale.
 */
import type { Editor } from '@tiptap/core'
import { focusDocumentStart } from './document-initial-focus'
import {
  readPageColor,
  readSections,
  readSectionSettings,
  type CommentInfo,
  type DocProtection,
  type DefaultFonts,
  type HeaderFooter,
  type NoteInfo,
  type SectionInfo,
  type SectionSettings,
  type SourceInfo,
  type StyleUpsert,
  type ThemeColors,
  type ThemeFonts,
  type WriteProtection,
  type PictureWatermarkSpec,
  type WatermarkSpec,
} from '@gladoffice/docx-engine'
import type { DocsHost, ExportedFile } from '../web/host'
import type { FontEmbedSetting } from '@gladoffice/platform/font-embed'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import type { RevisionDisplayMode } from '@gladoffice/docs-core/editor/revision-view'
import {
  type DocState,
  type HfVariantKey,
  type HfVariantsState,
  type PendingNumbering,
} from './doc-state'
import { hfDocStrips } from '@gladoffice/docs-core/editor/hf-sections'
import { docStyleCss } from './doc-style-css'
import type { CompareEntry } from '@gladoffice/docs-core/editor/compare'
import { blocksToPmDoc, pmDocOptions } from '@gladoffice/docs-core/editor/convert'
import { setLazyMediaHashes } from '@gladoffice/docs-core/editor/extensions'
import {
  cancelPhasedContent,
  isContentHeld,
  isPhasedContentPending,
  waitForFullContent,
} from '@gladoffice/docs-core/phased-content'
import type { InkAnnotation, InkTool } from '@gladoffice/docs-core/editor/ink'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { resetCrossDocEditState } from './doc-dirty'
import { setDocFontTable } from '@gladoffice/docs-core/line-metrics'
import { adoptEmbeddedFonts } from './embedded-fonts'
import { showToast } from '@gladoffice/ui/toast-bus'
import {
  resetEditorHistory,
  applyDocLayoutSettings,
  fileLifecycle,
  noteDocumentSwapped,
} from './file-load'
import { parseBlankOffThread } from './parse-off-thread'
import type { PdfExportKind } from './file-export'
export {
  hasUnanchoredComments,
  appendStreamedNodes,
  loadFile,
  noteDocumentSwapped,
  currentDocGeneration,
} from './file-load'
export {
  exportPdf,
  runUserExport,
  exportImages,
  exportFile,
  exportEpub,
  exportHtml,
} from './file-export'
export type { PdfExportKind, DocsExportFormat } from './file-export'

/** Receives the rendered PDF instead of the shell's export (Export Pages as Images). */
export type PdfTake = (pdf: Uint8Array) => void
/**
 * Receives an export instead of the shell's export (the workspace control's export,
 * docs/spec/agent-rpc.md): true once it took the file.
 */
export type ExportTake = (file: ExportedFile) => Promise<boolean>
/** Each page done of a long export; it keeps the workspace control's call alive. */
export type ExportProgress = (done: number, total: number) => void
/** An export waiting for the pagination preview to mount; resolve settles the caller's exportPdf promise. */
export type PendingPdfExport = {
  take?: PdfTake
  onPage?: ExportProgress
  /** whose words the progress uses: a PDF's or the page images' */
  kind?: PdfExportKind
  /** the export opened the preview: it closes it again when it settles */
  openedPreview?: boolean
  /** the headings as the PDF's bookmarks (docs-pdf-export.md, Bookmarks) */
  bookmarks?: boolean
  resolve: (ok: boolean) => void
}

type StateSetter<T> = (value: T | ((previous: T) => T)) => void

/** The App state the file actions need; built fresh per call. */
export interface FileActionContext {
  host: Pick<DocsHost, 'exportFile' | 'onFontReport' | 'onBusy'>
  editor: Editor | null
  doc: DocState | null
  dirtyRef: { current: boolean }
  pendingMixedExportRef: { current: PendingPdfExport | false }
  /** re-arms the deferred-export effect even when the preview is already open */
  bumpPendingExportTick: () => void
  /** the print dialog auto-opened the pagination preview: closing the dialog closes it again */
  printAutoOpenedPreviewRef: { current: boolean }
  setShowPrintDialog: (show: boolean) => void
  setStatus: (status: string) => void
  /** a PDF or page-image export of the user's runs (docs/spec/docs-pdf-export.md, Progress) */
  setExportBusy?: (busy: boolean) => void
  setDoc: StateSetter<DocState | null>
  /** which of `doc.sources` the document goes on from */
  source: number
  setSource: (index: number) => void
  setAiPanelKey: StateSetter<number>
  setDocCss: (css: string) => void
  /** true while a phased open streams the document tail (editor stays read-only) */
  setDocLoading: (loading: boolean) => void
  /** Read Mode toggle: a very large document opens in it */
  setReadMode: (readMode: boolean) => void
  /** a large document opens with check-as-you-type spelling off */
  setLargeDocSpellOff: (off: boolean) => void
  setShowPagePreview: (show: boolean) => void
  /** Review's markup view, which an export may ask to change (docs-pdf-export.md, Markup) */
  revisionDisplay?: RevisionDisplayMode
  setRevisionDisplay?: (mode: RevisionDisplayMode) => void
  section: SectionSettings | null
  sectionDirty: boolean
  sections: SectionInfo[]
  sectionsDirty: number[]
  trailingStartType: SectionInfo['startType'] | null
  setSection: (value: SectionSettings | null) => void
  setSections: (value: SectionInfo[]) => void
  setSectionDirty: (dirty: boolean) => void
  setSectionsDirty: (value: number[]) => void
  setTrailingStartType: (value: SectionInfo['startType'] | null) => void
  pageColor: string | null
  pageColorDirty: boolean
  setPageColor: (value: string | null) => void
  setPageColorDirty: (dirty: boolean) => void
  header: HeaderFooter | null
  headerDirty: boolean
  footer: HeaderFooter | null
  footerDirty: boolean
  setHeader: (value: HeaderFooter | null) => void
  setHeaderDirty: (dirty: boolean) => void
  setFooter: (value: HeaderFooter | null) => void
  setFooterDirty: (dirty: boolean) => void
  hfVariants: HfVariantsState
  hfVariantsDirty: HfVariantKey[]
  setHfVariants: (value: HfVariantsState) => void
  setHfVariantsDirty: (value: HfVariantKey[]) => void
  sectionHfEdits: Record<string, HeaderFooter>
  setSectionHfEdits: (value: Record<string, HeaderFooter>) => void
  /** Link to Previous switched on per `${sectionIdx}:${kind}` */
  hfLinks: Record<string, true>
  setHfLinks: (value: Record<string, true>) => void
  titlePg: boolean
  titlePgDirty: boolean
  evenOddHf: boolean
  evenOddHfDirty: boolean
  mirrorMargins: boolean
  mirrorMarginsDirty: boolean
  setTitlePg: (value: boolean) => void
  setTitlePgDirty: (dirty: boolean) => void
  setEvenOddHf: (value: boolean) => void
  setEvenOddHfDirty: (dirty: boolean) => void
  setMirrorMargins: (on: boolean) => void
  setMirrorMarginsDirty: (dirty: boolean) => void
  pgNumEdit: { fmt?: string; start?: number } | null
  pgNumDirtySections: number[]
  setPgNumEdit: (value: { fmt?: string; start?: number } | null) => void
  setPgNumDirtySections: (value: number[]) => void
  pendingNumbering: PendingNumbering
  numberingDirty: boolean
  setPendingNumbering: (value: PendingNumbering) => void
  defaultFonts?: DefaultFonts
  setDefaultFonts?: (fonts: DefaultFonts | undefined) => void
  fontSettingsVersionRef?: { current: number }
  settleFontSettings?: () => Promise<FileActionContext>
  styleUpserts: Record<string, StyleUpsert>
  setStyleUpserts: (value: Record<string, StyleUpsert>) => void
  comments: CommentInfo[]
  commentsDirty: boolean
  setComments: (value: CommentInfo[]) => void
  setCommentsDirty: (dirty: boolean) => void
  /** another document starts without the bodies kept for Undo of a deleted comment or note */
  forgetDeleted?: () => void
  setShowComments: (show: boolean) => void
  setCommentComposing: (composing: boolean) => void
  watermark: string | null
  watermarkDirty: boolean
  setWatermark: (value: string | null) => void
  setWatermarkDirty: (dirty: boolean) => void
  /** face/color/layout of an AI-set watermark (null = Word's default look); text lives in `watermark` */
  watermarkStyle: Omit<WatermarkSpec, 'text'> | null
  setWatermarkStyle: (value: Omit<WatermarkSpec, 'text'> | null) => void
  /** pending picture watermark (AI-set); replaces any text watermark on save */
  watermarkPicture: PictureWatermarkSpec | null
  setWatermarkPicture: (value: PictureWatermarkSpec | null) => void
  inkAnnotations: InkAnnotation[]
  inksDirty: boolean
  setInkAnnotations: (value: InkAnnotation[]) => void
  setInksDirty: (dirty: boolean) => void
  setInkTool: (tool: InkTool) => void
  footnotes: NoteInfo[]
  endnotes: NoteInfo[]
  notesDirty: boolean
  setFootnotes: (value: NoteInfo[]) => void
  setEndnotes: (value: NoteInfo[]) => void
  setNotesDirty: (dirty: boolean) => void
  sources: SourceInfo[]
  sourcesDirty: boolean
  setSources: (value: SourceInfo[]) => void
  setSourcesDirty: (dirty: boolean) => void
  themeFonts: ThemeFonts | null
  themeFontsDirty: boolean
  themeColors: ThemeColors | null
  themeColorsDirty: boolean
  setThemeFonts: (value: ThemeFonts | null) => void
  setThemeFontsDirty: (dirty: boolean) => void
  setThemeColors: (value: ThemeColors | null) => void
  setThemeColorsDirty: (dirty: boolean) => void
  setTrackChanges: (on: boolean) => void
  protection: DocProtection | null
  protectionDirty: boolean
  setProtection: (value: DocProtection | null) => void
  setProtectionDirty: (dirty: boolean) => void
  writeProtection: WriteProtection | null
  writeProtectionDirty: boolean
  setWriteProtection: (value: WriteProtection | null) => void
  setWriteProtectionDirty: (dirty: boolean) => void
  removePersonalInfo: boolean
  removePersonalInfoDirty: boolean
  setRemovePersonalInfo: (value: boolean) => void
  setRemovePersonalInfoDirty: (dirty: boolean) => void
  /** the font embedding chosen in this session; null = the file's own (font-embedding.md, 1) */
  fontEmbedding?: FontEmbedSetting | null
  setFontEmbedding?: (value: FontEmbedSetting | null) => void
  /** the Info chosen in this session; null = the file's own (docs/spec/document-info.md) */
  docInfo?: DocInfo | null
  setDocInfo?: (value: DocInfo | null) => void
  /** document (re)loaded: App resets the modify-password session state and prompts when one is set */
  onWriteProtectionLoaded: (wp: WriteProtection | null) => void
  /** document opened: Word shows a document with tracked changes in Simple Markup */
  onRevisionsLoaded: (hasRevisions: boolean) => void
  setCompareResult: (value: { otherName: string; entries: CompareEntry[] } | null) => void
}

/** new document from the built-in blank template (AI can then generate into it) */
export async function newFile(ctx: FileActionContext): Promise<boolean | undefined> {
  if (!ctx.editor) return
  const lifecycle = fileLifecycle(ctx.editor)
  const generation = ++lifecycle.openGeneration
  try {
    const parsed = await parseBlankOffThread()
    if (ctx.editor.isDestroyed || generation !== lifecycle.openGeneration) return
    setLazyMediaHashes([])
    const adopted = await adoptEmbeddedFonts(parsed.embeddedFonts)
    if (!adopted || ctx.editor.isDestroyed || generation !== lifecycle.openGeneration) return
    setDocFontTable(parsed.fontTable)
    ctx.editor.storage.listNumbering.styles = parsed.styles
    ctx.editor.storage.listNumbering.docDefaults = parsed.docDefaults
    ctx.editor.storage.listNumbering.defs = parsed.numbering
    applyDocLayoutSettings(ctx.editor, parsed)
    // a tail still streaming for the previous document must never land in this one
    cancelPhasedContent(ctx.editor?.view)
    ctx.editor.commands.setContent(
      blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as never,
    )
    resetEditorHistory(ctx.editor)
    focusDocumentStart(ctx.editor)
    noteDocumentSwapped(ctx.editor)
    ctx.setDoc({ parsed, filePath: null, fileName: t('appUntitledDocx'), hash: '', isBlank: true })
    // a very large document opened in Read Mode must not leave it on for the new one
    ctx.setReadMode(false)
    ctx.setLargeDocSpellOff(false)
    ctx.setAiPanelKey((k) => k + 1)
    ctx.setDocCss(docStyleCss(parsed))
    ctx.setSection(readSectionSettings(parsed))
    ctx.setSections(readSections(parsed))
    ctx.setSectionDirty(false)
    ctx.setPageColor(readPageColor(parsed))
    ctx.setPageColorDirty(false)
    ctx.setHeader(null)
    ctx.setHeaderDirty(false)
    ctx.setFooter(null)
    ctx.setFooterDirty(false)
    ctx.setHfVariants(hfDocStrips(parsed).variants)
    ctx.setHfVariantsDirty([])
    resetCrossDocEditState(ctx)
    ctx.setShowComments(false)
    ctx.forgetDeleted?.()
    ctx.setComments([])
    ctx.setCommentsDirty(false)
    ctx.setWatermark(null)
    ctx.setWatermarkDirty(false)
    ctx.setWatermarkPicture(null)
    ctx.setInkAnnotations([])
    ctx.setInksDirty(false)
    ctx.setInkTool('select')
    ctx.setFootnotes(parsed.footnotes)
    ctx.setEndnotes(parsed.endnotes)
    ctx.setNotesDirty(false)
    ctx.setSources([])
    ctx.setSourcesDirty(false)
    ctx.setThemeFonts(parsed.themeFonts ?? null)
    ctx.setThemeFontsDirty(false)
    ctx.setThemeColors(parsed.themeColors ?? null)
    ctx.setThemeColorsDirty(false)
    ctx.setCommentComposing(false)
    ctx.setTrackChanges(false)
    ctx.setProtection(null)
    ctx.setProtectionDirty(false)
    ctx.setWriteProtection(null)
    ctx.setWriteProtectionDirty(false)
    ctx.setRemovePersonalInfo(false)
    ctx.setRemovePersonalInfoDirty(false)
    ctx.setFontEmbedding?.(null)
    ctx.setDocInfo?.(null)
    ctx.onWriteProtectionLoaded(null)
    ctx.setCompareResult(null)
    ctx.dirtyRef.current = false
    // The web edition hides AI until a provider is configured; the usual hint
    // points at the AI pane, so say nothing rather than send readers to it.
    ctx.setStatus(
      document.documentElement.dataset.gladofficeAi === 'off' ? '' : t('appNewDocCreated'),
    )
    return true
  } catch (err) {
    if (ctx.editor.isDestroyed || generation !== lifecycle.openGeneration) return
    const message = t('appNewFailed', { error: String(err) })
    ctx.setStatus(message)
    showToast(message, 'error', err)
    return false
  }
}

/**
 * Print via the pagination preview so each printed sheet is exactly one editor page
 * (WYSIWYG). Printing the continuous canvas instead would let Chromium auto-paginate:
 * middle pages lose the per-page top/bottom margins and the breaks drift from the
 * editor. Opens the Word-style print dialog (preview + range); the pagination
 * preview is mounted (visually hidden behind the dialog) as its print source.
 */
export function printDoc(ctx: FileActionContext): void {
  if (!ctx.doc) return
  // the print sheet prints the live preview pages: needs the whole document mounted
  if (isPhasedContentPending(ctx.editor?.view) || isContentHeld(ctx.editor?.view)) {
    void waitForFullContent(ctx.editor?.view).then(() => printDoc(ctx))
    return
  }
  if (!document.querySelector('.pagination-preview')) {
    ctx.printAutoOpenedPreviewRef.current = true
    ctx.setShowPagePreview(true)
  }
  ctx.setShowPrintDialog(true)
}
