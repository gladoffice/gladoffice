// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Document lifecycle: open/new (full state reset from a parsed docx), the
 * serialization (PM doc → save plan → docx bytes) the shell captures on save,
 * print, and the PDF, page-image and HTML exports. The controller passes a
 * FileActionContext built fresh per call so state never goes stale.
 */
import type { Editor } from '@tiptap/core'
import { focusDocumentStart } from './document-initial-focus'
import {
  applyPageNumType,
  applySectionSettings,
  applyTitlePg,
  applySectionStartType,
  findChartWorkbookPath,
  parseChartPartXml,
  parseDocx,
  patchChartPartXml,
  patchChartWorkbookXlsxBase64,
  readDocxPartBase64,
  readPageColor,
  readSections,
  readSectionSettings,
  saveDocx,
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
import {
  EMPTY_PENDING_NUMBERING,
  hfVariantsFromParsed,
  type DocState,
  type HfVariantKey,
  type HfVariantsState,
  type PendingNumbering,
} from './doc-state'
import { hfSaveOptions } from './hf-sections'
import { savePass } from './model3d-open'
import { docStyleCss } from './doc-style-css'
import type { CompareEntry } from '@gladoffice/docs-core/editor/compare'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { setLazyMediaHashes } from '@gladoffice/docs-core/editor/extensions'
import {
  cancelPhasedContent,
  isPhasedContentPending,
  waitForFullContent,
} from '@gladoffice/docs-core/phased-content'
import { buildInkImages, type InkAnnotation, type InkTool } from '@gladoffice/docs-core/editor/ink'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { resetCrossDocEditState } from './doc-dirty'
import { altChunkNumbering, pruneUnreferencedNumbering } from './numbering-actions'
import { applySectPrRewrites, type SectPrRewrite } from './sectpr-rewrite'
import { setDocFontTable } from '@gladoffice/docs-core/line-metrics'
import { adoptEmbeddedFonts } from './embedded-fonts'
import { showToast } from '@gladoffice/ui/toast-bus'
import {
  resetEditorHistory,
  applyDocLayoutSettings,
  fileLifecycle,
  blankDocxBytes,
  noteDocumentSwapped,
} from './file-load'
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
  host: Pick<DocsHost, 'exportFile' | 'onFontReport'>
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
  setAiPanelKey: StateSetter<number>
  setDocCss: (css: string) => void
  /** true while a phased open streams the document tail (editor stays read-only) */
  setDocLoading: (loading: boolean) => void
  /** Read Mode toggle: a very large document opens in it */
  setReadMode: (readMode: boolean) => void
  /** a large document opens with check-as-you-type spelling off */
  setLargeDocSpellOff: (off: boolean) => void
  setShowPagePreview: (show: boolean) => void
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
  /** another document starts without the bodies kept for Undo of a deleted comment */
  forgetDeletedComments?: () => void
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
    const bytes = await blankDocxBytes()
    const parsed = await parseDocx(bytes)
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
    ctx.setHfVariants(hfVariantsFromParsed(parsed))
    ctx.setHfVariantsDirty([])
    resetCrossDocEditState(ctx)
    ctx.setShowComments(false)
    ctx.forgetDeletedComments?.()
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

/** Serialize the current editor/document state to .docx bytes; no dialogs, no state changes. */
export async function buildDocBytes(
  ctx: FileActionContext,
  options: { embedFonts?: boolean } = {},
): Promise<Uint8Array | null> {
  const lifecycle = fileLifecycle(ctx.editor)
  const generation = lifecycle.docGeneration
  if (ctx.settleFontSettings) ctx = await ctx.settleFontSettings()
  if (lifecycle.docGeneration !== generation || ctx.editor?.isDestroyed) return null
  const { doc, editor } = ctx
  if (!doc || !editor) return null
  const pmJson = editor.getJSON() as PmNode
  const plan = pmDocToSavePlan(pmJson, doc.parsed.blocks, doc.parsed.extras.elements)
  // chart data edits patch the chart's own zip part, not the body XML
  const partXml: Record<string, string> = {}
  const partBinary: Record<string, string> = {}
  for (const { partPath, patch } of plan.chartPatches) {
    const originalPart = doc.parsed.extras.chartParts[partPath]
    if (originalPart) {
      const patchedXml = patchChartPartXml(originalPart, patch)
      partXml[partPath] = patchedXml
      // Also update the embedded workbook so Word's "Edit Data" shows correct data
      const wbPath = await findChartWorkbookPath(doc.parsed.internal.originalBytes, partPath)
      if (wbPath) {
        const existingBase64 = await readDocxPartBase64(doc.parsed.internal.originalBytes, wbPath)
        if (existingBase64) {
          const display = parseChartPartXml(patchedXml, partPath)
          if (display) {
            const namedSeries = display.series.map((s, i) => ({
              name: s.name ?? `Series${i + 1}`,
              values: s.values as (number | null)[],
            }))
            const updated = await patchChartWorkbookXlsxBase64(
              existingBase64,
              display.categories,
              namedSeries,
            )
            if (updated) partBinary[wbPath] = updated
          }
        }
      }
    }
  }
  // Ink must be passed whenever any annotation exists (not only when
  // dirty): a regenerated anchor paragraph loses its ink run, and the
  // engine re-injects the full layer from this list.
  const inks =
    ctx.inksDirty || ctx.inkAnnotations.length > 0
      ? buildInkImages(ctx.inkAnnotations, plan.saveBlockIndexByDocx)
      : undefined
  // page-setup edits for non-final sections: rewrite the sectPr inside their section-break paragraphs (the final section uses options.section)
  let saveBlocks = plan.saveBlocks
  const dirtySectionIdxs = [...new Set([...ctx.sectionsDirty, ...ctx.pgNumDirtySections])]
  if (dirtySectionIdxs.length > 0) {
    const rewrites = new Map<number, SectPrRewrite>()
    for (const si of dirtySectionIdxs) {
      const sec = ctx.sections[si]
      if (!sec || si === ctx.sections.length - 1) continue
      const blk = doc.parsed.blocks.find((b) => b.docxIndex === sec.lastBlockIndex)
      if (!blk?.originalXml || !sec.sectPrXml) continue
      let sectPr = applySectionSettings(sec.sectPrXml, sec.settings)
      sectPr = applySectionStartType(sectPr, sec.startType)
      sectPr = applyTitlePg(sectPr, sec.titlePg)
      // touch w:pgNumType only when the page-number format was edited (avoids dropping unmodeled attrs like chapStyle)
      if (ctx.pgNumDirtySections.includes(si)) {
        sectPr = applyPageNumType(sectPr, sec.pageNumberFmt, sec.pageNumberStart)
      }
      rewrites.set(sec.lastBlockIndex, {
        from: sec.sectPrXml,
        to: sectPr,
        originalXml: blk.originalXml,
      })
    }
    saveBlocks = applySectPrRewrites(saveBlocks, plan.saveBlockIndexByDocx, rewrites)
  }
  const hfOptions = hfSaveOptions({
    sections: ctx.sections,
    edits: ctx.sectionHfEdits,
    links: ctx.hfLinks,
  })
  const bytes = await saveDocx(doc.parsed, saveBlocks, {
    section: ctx.sectionDirty && ctx.section ? ctx.section : undefined,
    sectionStartType: ctx.trailingStartType ?? undefined,
    pgNumType: ctx.pgNumEdit ?? undefined,
    ...hfOptions,
    numbering:
      ctx.numberingDirty || plan.materializedNumIds?.length
        ? altChunkNumbering(
            ctx.numberingDirty
              ? pruneUnreferencedNumbering(ctx.pendingNumbering, pmJson)
              : EMPTY_PENDING_NUMBERING,
            doc.parsed.numbering,
            plan.materializedNumIds ?? [],
          )
        : undefined,
    defaultFonts: ctx.defaultFonts,
    styleUpserts:
      Object.keys(ctx.styleUpserts).length > 0 ? Object.values(ctx.styleUpserts) : undefined,
    pageColor: ctx.pageColorDirty ? ctx.pageColor : undefined,
    titlePg: ctx.titlePgDirty ? ctx.titlePg : undefined,
    evenAndOddHeaders: ctx.evenOddHfDirty ? ctx.evenOddHf : undefined,
    mirrorMargins: ctx.mirrorMarginsDirty ? ctx.mirrorMargins : undefined,
    partXml: Object.keys(partXml).length > 0 ? partXml : undefined,
    partBinary: Object.keys(partBinary).length > 0 ? partBinary : undefined,
    comments: ctx.commentsDirty ? ctx.comments : undefined,
    protection: ctx.protectionDirty ? ctx.protection : undefined,
    writeProtection: ctx.writeProtectionDirty ? ctx.writeProtection : undefined,
    removePersonalInfo: ctx.removePersonalInfoDirty ? ctx.removePersonalInfo : undefined,
    inks,
    watermark: ctx.watermarkDirty
      ? (ctx.watermarkPicture ??
        (ctx.watermark ? { text: ctx.watermark, ...(ctx.watermarkStyle ?? {}) } : null))
      : undefined,
    footnotes: ctx.notesDirty ? ctx.footnotes : undefined,
    endnotes: ctx.notesDirty ? ctx.endnotes : undefined,
    sources: ctx.sourcesDirty ? ctx.sources : undefined,
    themeFonts: ctx.themeFontsDirty && ctx.themeFonts ? ctx.themeFonts : undefined,
    themeColors: ctx.themeColorsDirty && ctx.themeColors ? ctx.themeColors : undefined,
  })
  // 3D pictures as Word 365's am3d:model3d (docs/spec/docs-model3d.md, Storage in DOCX)
  const withModels = await savePass(bytes, pmJson)
  // the last step: what Word would refuse or repair is fixed (architecture.md, Office compatibility on save)
  const { repairPackage } = await import('@gladoffice/ooxml-repair')
  const fixed = await repairPackage(withModels, 'docx')
  // the Info chosen in this session (docs/spec/document-info.md, Editors)
  const repaired = ctx.docInfo
    ? await (
        await import('@gladoffice/ooxml-repair/doc-info-write')
      ).writeDocInfo(fixed, 'docx', ctx.docInfo)
    : fixed
  if (options.embedFonts === false) return repaired
  // the fonts the document's setting embeds (docs/spec/font-embedding.md, 5)
  const { applyDocsFontEmbedding } = await import('./font-embed-save')
  return (await applyDocsFontEmbedding(repaired, doc.parsed, ctx.fontEmbedding ?? null)).bytes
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
  if (isPhasedContentPending(ctx.editor?.view)) {
    void waitForFullContent(ctx.editor?.view).then(() => printDoc(ctx))
    return
  }
  if (!document.querySelector('.pagination-preview')) {
    ctx.printAutoOpenedPreviewRef.current = true
    ctx.setShowPagePreview(true)
  }
  ctx.setShowPrintDialog(true)
}
