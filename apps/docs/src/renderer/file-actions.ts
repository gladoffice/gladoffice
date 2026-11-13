// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Document lifecycle: open/new (full state reset from a parsed docx), the
 * serialization (PM doc → save plan → docx bytes) the shell captures on save,
 * print, and the PDF, page-image and HTML exports. The controller passes a
 * FileActionContext built fresh per call so state never goes stale.
 */
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import type { Editor } from '@tiptap/core'
import { focusDocumentStart } from './document-initial-focus'
import { isPlatformCancellation } from '@gladoffice/platform'
import { history } from '@tiptap/pm/history'
import {
  applyPageNumType,
  applySectionSettings,
  applyTitlePg,
  applySectionStartType,
  buildBlankDocx,
  paperSizeForLocale,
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
  type Block,
  type CommentInfo,
  type DocProtection,
  type DefaultFonts,
  type HeaderFooter,
  type NoteInfo,
  type ParsedDocFull,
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
import type { DocsHost, DocsOpenFile, ExportedFile } from '../web/host'
import {
  EMPTY_PENDING_NUMBERING,
  hfVariantsFromParsed,
  type DocState,
  type HfVariantKey,
  type HfVariantsState,
  type PendingNumbering,
} from './doc-state'
import { hfSaveOptions } from './hf-sections'
import { parseDocxOffThread } from './parse-off-thread'
import { savePass, withModel3d } from './model3d-open'
import { PHASED_APPEND } from '@gladoffice/docs-core/editor/streaming-tail-guard'
import { docTextLength, docWeight, openTierFor } from './large-document'
import { blocksHaveRevisions } from '@gladoffice/docs-core/editor/revision-view'
import { docStyleCss, whenDocCssFontsLoad } from './doc-style-css'
import { setNoteNumFmts } from '@gladoffice/docs-core/note-format'
import type { CompareEntry } from '@gladoffice/docs-core/editor/compare'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { TABLE_TRAILING_SKIP, setLazyMediaHashes } from '@gladoffice/docs-core/editor/extensions'
import { TRACK_IGNORE } from '@gladoffice/docs-core/editor/revisions'
import {
  cancelPhasedContent,
  isPhasedContentPending,
  setContentPhased,
  waitForFullContent,
  type PhasedContentHost,
} from '@gladoffice/docs-core/phased-content'
import {
  annotationsFromParsed,
  buildInkImages,
  type InkAnnotation,
  type InkTool,
} from '@gladoffice/docs-core/editor/ink'
import { t, getLang } from '@gladoffice/docs-core/i18n/locale'
import { carryDocSeen } from '@gladoffice/docs-core/ai/tools'
import { resetCrossDocEditState } from './doc-dirty'
import { altChunkNumbering, pruneUnreferencedNumbering } from './numbering-actions'
import { applySectPrRewrites, type SectPrRewrite } from './sectpr-rewrite'
import { checkMissingFonts, collectDocFonts } from '@gladoffice/docs-core/font-check'
import { setDocFontTable } from '@gladoffice/docs-core/line-metrics'
import { adoptEmbeddedFonts } from './embedded-fonts'
import { documentFonts, loadGladOfficeFonts, gladofficeFamily } from './gladoffice-fonts'
import { defaultEastAsiaFontFor } from '@gladoffice/docs-core/font-list'
import { showToast } from '@gladoffice/docs-core/components/toast-bus'
import { buildStandaloneHtml, htmlExportFiles } from './html-export'
import { pictureFonts } from '@gladoffice/fonts/picture'

/** Receives the rendered PDF instead of the shell's export (Export Pages as Images). */
export type PdfTake = (pdf: Uint8Array) => void
/**
 * Receives an export instead of the shell's export (the workspace control's export,
 * docs/spec/agent-rpc.md): true once it took the file.
 */
type ExportTake = (file: ExportedFile) => Promise<boolean>
/** Each page done of a long export; it keeps the workspace control's call alive. */
export type ExportProgress = (done: number, total: number) => void
/** An export waiting for the pagination preview to mount; resolve settles the caller's exportPdf promise. */
export type PendingPdfExport = {
  take?: PdfTake
  onPage?: ExportProgress
  /** whose words the progress uses: a PDF's or the page images' */
  kind?: PdfExportKind
  resolve: (ok: boolean) => void
}

type StateSetter<T> = (value: T | ((previous: T) => T)) => void

/** The App state the file actions need; built fresh per call. */
export interface FileActionContext {
  host: Pick<DocsHost, 'exportFile'>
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
  /** document (re)loaded: App resets the modify-password session state and prompts when one is set */
  onWriteProtectionLoaded: (wp: WriteProtection | null) => void
  /** document opened: Word shows a document with tracked changes in Simple Markup */
  onRevisionsLoaded: (hasRevisions: boolean) => void
  setCompareResult: (value: { otherName: string; entries: CompareEntry[] } | null) => void
}

/** Drop the undo stack: undo across an open/reparse boundary resurrects stale
 *  docxIndex anchors (corrupting the next save) or the previous document. */
/**
 * Comments with no anchor anywhere in the body (no marked run, no range
 * markers, no reference in any block's XML) have neither a click target nor a
 * margin bubble; open the panel so they are visible at all.
 */
export function hasUnanchoredComments(comments: CommentInfo[], blocks: Block[]): boolean {
  if (comments.length === 0) return false
  const anchored = new Set<string>()
  for (const b of blocks) {
    for (const id of [...(b.commentStarts ?? []), ...(b.commentEnds ?? [])]) anchored.add(id)
    for (const r of b.runs ?? []) for (const id of r.commentIds ?? []) anchored.add(id)
    for (const row of b.table?.rows ?? [])
      for (const cell of row)
        for (const p of cell.richParas ?? [])
          for (const r of p.runs) for (const id of r.commentIds ?? []) anchored.add(id)
    // bare w:commentReference on a text-less run never becomes a mark, but the
    // margin bubble overlay anchors it to the block (margin-annotations.ts)
    if (b.originalXml) {
      for (const m of b.originalXml.matchAll(
        /<w:comment(?:Reference|RangeStart)\b[^>]*w:id="([^"]+)"/g,
      ))
        anchored.add(m[1])
    }
  }
  return comments.some(
    (c) => !c.done && !anchored.has(c.id) && !(c.parentId && anchored.has(c.parentId)),
  )
}

function resetEditorHistory(editor: Editor): void {
  const plugin = editor.state.plugins.find((p) =>
    String((p as unknown as { key: string }).key).startsWith('history$'),
  )
  if (!plugin) return
  editor.unregisterPlugin('history')
  editor.registerPlugin(history((plugin.spec as { config?: object }).config))
}

/** doc-level layout inputs living outside CSS: default tab grid + hyphenation lang */
function applyDocLayoutSettings(editor: Editor, parsed: ParsedDocFull): void {
  setNoteNumFmts({ footnote: parsed.footnoteProps, endnote: parsed.endnoteProps })
  editor.storage.tabStops.defaultTabStopTwips = parsed.defaultTabStopTwips ?? null
  editor.storage.listNumbering.defaultTabTwips = parsed.defaultTabStopTwips ?? 720
  editor.storage.listNumbering.indentNotTabStop = parsed.indentNotNumberingTabStop === true
  // Word 2013+ justified lines pull words up by shrinking spaces; legacy
  // compatibility modes (and new blank docs) never do
  editor.storage.justifyShrink.enabled = (parsed.compatibilityMode ?? 0) >= 15
  editor.storage.cjkPunctShrink.enabled = parsed.compressPunctuation === true
  editor.storage.cjkPunctShrink.hangPunct = parsed.compressPunctuation !== true
  editor.storage.cjkPunctShrink.legacyLayout = (parsed.compatibilityMode ?? 0) < 15
  editor.storage.cjkPunctShrink.docEastAsiaLang = parsed.docDefaults?.eastAsiaLang ?? null
  // Chromium only hyphenates under an explicit lang (the app shell is zh-CN);
  // scoped to autoHyphenation docs so CJK font fallback is untouched elsewhere
  const lang = parsed.autoHyphenation ? parsed.docDefaults?.lang : undefined
  if (lang) editor.view.dom.setAttribute('lang', lang)
  else editor.view.dom.removeAttribute('lang')
}

/**
 * 'ok' loaded; 'canceled' dialog dismissed / no editor; 'password' the password
 * prompt took over (App resumes via loadFile once decrypted); 'failed' parse or
 * load error — the boot path reports it to the host as a failed open (or, with no
 * host to take it, falls back to a blank document) instead of leaving the tab on
 * "Opening…" forever.
 */
type LoadFileOutcome = 'ok' | 'canceled' | 'failed' | 'superseded'

/** appends a streamed tail chunk at the document end, outside undo history and the AI freshness baseline */
export function appendStreamedNodes(editor: Editor, nodes: PmNode[]): void {
  const before = editor.state.doc
  const tr = editor.state.tr.insert(
    before.content.size,
    nodes.map((n) => editor.schema.nodeFromJSON(n)),
  )
  tr.setMeta('addToHistory', false)
  tr.setMeta(PHASED_APPEND, true)
  // forced Track Changes must not record the streamed tail as insertions
  tr.setMeta(TRACK_IGNORE, true)
  tr.setMeta(TABLE_TRAILING_SKIP, true)
  editor.view.dispatch(tr)
  carryDocSeen(editor, before)
}

/** binds the phased content streamer to the editor and App state behind ctx */
function phasedHostFor(
  ctx: FileActionContext,
  isCurrent: () => boolean = () => true,
): PhasedContentHost {
  return {
    owner: ctx.editor?.view,
    // the remount after a refused chunk replaces the whole document: it must
    // pass the streaming tail guard like the appends do, and like them it is
    // not an edit to undo
    setContent: (doc) =>
      ctx.editor
        ?.chain()
        .setMeta('addToHistory', false)
        .setMeta(TRACK_IGNORE, true)
        .setMeta(TABLE_TRAILING_SKIP, true)
        .setMeta(PHASED_APPEND, true)
        .setContent(doc as never)
        .run(),
    appendNodes: (nodes) => {
      if (ctx.editor) appendStreamedNodes(ctx.editor, nodes)
    },
    isDestroyed: () => !isCurrent() || !ctx.editor || ctx.editor.isDestroyed,
    resetHistory: () => {
      if (ctx.editor) resetEditorHistory(ctx.editor)
    },
    setLoading: ctx.setDocLoading,
    getDirty: () => ctx.dirtyRef.current,
    setDirty: (dirty) => {
      ctx.dirtyRef.current = dirty
    },
  }
}

/** bumped when a document replacement starts; a slower one still parsing must not land */
interface FileLifecycle {
  openGeneration: number
  docGeneration: number
}
const legacyFileOwner = {}
const fileLifecycles = new WeakMap<object, FileLifecycle>()
function fileLifecycle(owner: object | null | undefined): FileLifecycle {
  const key = owner ?? legacyFileOwner
  let state = fileLifecycles.get(key)
  if (!state) {
    state = { openGeneration: 0, docGeneration: 0 }
    fileLifecycles.set(key, state)
  }
  return state
}

export async function loadFile(
  ctx: FileActionContext,
  result: DocsOpenFile,
  prepared?: {
    parsed?: ParsedDocFull
    isCurrent?: () => boolean
    /** Takes the failure message instead of the status line and toast (a failed tab open). */
    onFailed?: (message: string) => void
  },
): Promise<LoadFileOutcome> {
  if (!ctx.editor) return 'canceled'
  const isCurrent = () => prepared?.isCurrent?.() !== false
  if (!isCurrent()) return 'superseded'
  const lifecycle = fileLifecycle(ctx.editor)
  const generation = ++lifecycle.openGeneration
  const fail = (message: string) => {
    if (prepared?.onFailed) return prepared.onFailed(message)
    ctx.setStatus(message)
    showToast(message, 'error')
  }
  try {
    const bytes = result.bytes
    // a 0-byte .docx (touch, failed download) is not a corrupt archive but an
    // empty document: open the blank template under the file's own path
    const parsed =
      prepared?.parsed ??
      (await parseDocxOffThread(bytes.byteLength === 0 ? await blankDocxBytes() : bytes, {
        owned: true,
      }))
    if (!isCurrent() || ctx.editor.isDestroyed || generation !== lifecycle.openGeneration)
      return 'superseded'
    const tier = openTierFor(docWeight(parsed.blocks))
    if (tier === 'refuse') {
      const msg = t('appDocTooLargeBlocks', {
        name: result.name,
        blocks: parsed.blocks.length,
        chars: docTextLength(parsed.blocks),
      })
      // like a parse failure: the open fails
      fail(msg)
      return 'failed'
    }
    setLazyMediaHashes(parsed.extras.lazyMediaHashes)
    // before setContent: blockAttrs/marks bake fontTable-driven factors and chains into the DOM
    const adopted = await adoptEmbeddedFonts(parsed.embeddedFonts)
    if (
      !adopted ||
      !isCurrent() ||
      ctx.editor.isDestroyed ||
      generation !== lifecycle.openGeneration
    )
      return 'superseded'
    setDocFontTable(parsed.fontTable)
    ctx.editor.storage.listNumbering.styles = parsed.styles
    ctx.editor.storage.listNumbering.docDefaults = parsed.docDefaults
    ctx.editor.storage.listNumbering.defs = parsed.numbering
    applyDocLayoutSettings(ctx.editor, parsed)
    setContentPhased(
      phasedHostFor(ctx, isCurrent),
      withModel3d(parsed, blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed))),
    )
    resetEditorHistory(ctx.editor)
    if (tier !== 'readOnly') focusDocumentStart(ctx.editor)
    noteDocumentSwapped(ctx.editor)
    ctx.setDoc({
      parsed,
      filePath: result.path,
      fileName: result.name,
      hash: result.hash,
    })
    ctx.onRevisionsLoaded(blocksHaveRevisions(parsed.blocks))
    ctx.setAiPanelKey((k) => k + 1)
    ctx.setDocCss(docStyleCss(parsed))
    // strut metrics read before a bundled CJK face loaded: measure again after it
    whenDocCssFontsLoad(() => {
      if (isCurrent()) ctx.setDocCss(docStyleCss(parsed))
    })
    ctx.setSection(readSectionSettings(parsed))
    ctx.setSections(readSections(parsed))
    ctx.setSectionDirty(false)
    ctx.setPageColor(readPageColor(parsed))
    ctx.setPageColorDirty(false)
    ctx.setHeader(
      parsed.headerText || parsed.headerHasPageNumber || parsed.headerParas?.length
        ? {
            text: parsed.headerText ?? '',
            pageNumber: parsed.headerHasPageNumber,
            paras: parsed.headerParas ?? undefined,
          }
        : null,
    )
    ctx.setHeaderDirty(false)
    ctx.setFooter(
      parsed.footerText || parsed.footerHasPageNumber || parsed.footerParas?.length
        ? {
            text: parsed.footerText ?? '',
            pageNumber: parsed.footerHasPageNumber,
            paras: parsed.footerParas ?? undefined,
          }
        : null,
    )
    ctx.setFooterDirty(false)
    ctx.setHfVariants(hfVariantsFromParsed(parsed))
    ctx.setHfVariantsDirty([])
    resetCrossDocEditState(ctx)
    ctx.setTitlePg(parsed.titlePg ?? false)
    ctx.setTitlePgDirty(false)
    ctx.setEvenOddHf(parsed.evenAndOddHeaders ?? false)
    ctx.setEvenOddHfDirty(false)
    ctx.setMirrorMargins(parsed.mirrorMargins ?? false)
    ctx.setMirrorMarginsDirty(false)
    ctx.setShowComments(hasUnanchoredComments(parsed.comments, parsed.blocks))
    ctx.setReadMode(tier === 'readOnly')
    ctx.setLargeDocSpellOff(tier !== 'normal')
    ctx.forgetDeletedComments?.()
    ctx.setComments(parsed.comments)
    ctx.setCommentsDirty(false)
    ctx.setWatermark(parsed.watermarkText ?? null)
    ctx.setWatermarkDirty(false)
    ctx.setWatermarkStyle(null)
    ctx.setWatermarkPicture(null)
    ctx.setInkAnnotations(annotationsFromParsed(parsed.inks))
    ctx.setInksDirty(false)
    ctx.setInkTool('select')
    ctx.setFootnotes(parsed.footnotes)
    ctx.setEndnotes(parsed.endnotes)
    ctx.setNotesDirty(false)
    ctx.setSources(parsed.sources)
    ctx.setSourcesDirty(false)
    ctx.setThemeFonts(parsed.themeFonts ?? null)
    ctx.setThemeFontsDirty(false)
    ctx.setThemeColors(parsed.themeColors ?? null)
    ctx.setThemeColorsDirty(false)
    ctx.setCommentComposing(false)
    ctx.setTrackChanges(false)
    ctx.setProtection(parsed.protection)
    ctx.setProtectionDirty(false)
    ctx.setWriteProtection(parsed.writeProtection)
    ctx.setWriteProtectionDirty(false)
    ctx.setRemovePersonalInfo(parsed.removePersonalInfo)
    ctx.setRemovePersonalInfoDirty(false)
    ctx.onWriteProtectionLoaded(parsed.writeProtection)
    ctx.setCompareResult(null)
    ctx.dirtyRef.current = false
    const fonts = collectDocFonts(parsed)
    // GladOffice fonts are always available: never in the notice, and loaded now
    const missing = checkMissingFonts(fonts).filter((m) => !gladofficeFamily(m.name))
    loadGladOfficeFonts(fonts)
    // one status line per open: the Read Mode explanation outranks the rest
    if (tier === 'readOnly') {
      ctx.setStatus(t('appDocLargeReadOnly', { blocks: parsed.blocks.length }))
    } else if (tier === 'lite') {
      ctx.setStatus(t('appDocLargeSpellOff', { blocks: parsed.blocks.length }))
    } else if (missing.length > 0) {
      const names = missing
        .slice(0, 3)
        .map((m) => (m.substitute ? `${m.name} → ${m.substitute}` : m.name))
        .join(', ')
      ctx.setStatus(t('appFontsMissing', { names: missing.length > 3 ? `${names}…` : names }))
    } else {
      ctx.setStatus(t('appOpenedFile', { name: result.name }))
    }
    // pictures linked from outside show a placeholder (docs/spec/editors.md, Linked pictures)
    if (parsed.extras.linkedPictures) showToast(t('appLinkedPicturesNotLoaded'), 'info')
    return 'ok'
  } catch (err) {
    if (!isCurrent() || ctx.editor.isDestroyed || generation !== lifecycle.openGeneration)
      return 'superseded'
    // visible failure: the status-bar line alone is easy to miss under the start screen;
    // a failed tab open shows the shell's failure panel, worded for the user
    fail(
      prepared?.onFailed ? t('appDocsInvalidPackage') : t('appOpenFailed', { error: String(err) }),
    )
    return 'failed'
  }
}

/** Word derives the new-document paper size from the regional locale. */
function blankDocxBytes(): Promise<Uint8Array> {
  return buildBlankDocx({
    eastAsiaFont: defaultEastAsiaFontFor(getLang()),
    paperSize: paperSizeForLocale(navigator.language),
  })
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
export async function buildDocBytes(ctx: FileActionContext): Promise<Uint8Array | null> {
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
  return repairPackage(withModels, 'docx')
}

/** A different document was loaded: work started for the previous one must not land. */
export function noteDocumentSwapped(editor?: Editor | null): void {
  const lifecycle = fileLifecycle(editor)
  lifecycle.docGeneration++
}

export function currentDocGeneration(editor: Editor): number {
  return fileLifecycle(editor).docGeneration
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

const SOURCE_SUFFIX = /\.(?:docx|docm|dotx|dotm|md|markdown|txt|html?|doc|odt|rtf)$/i
const fileStem = (name: string) => name.replace(SOURCE_SUFFIX, '')

/** One export's owner: false once the editor closed or another document replaced this one. */
function exportOwner(editor: Editor | null): () => boolean {
  const lifecycle = fileLifecycle(editor)
  const generation = lifecycle.docGeneration
  const openGeneration = lifecycle.openGeneration
  return () =>
    !editor?.isDestroyed &&
    lifecycle.docGeneration === generation &&
    lifecycle.openGeneration === openGeneration
}

/** What a preview render is for: its progress names that export (docs-pdf-export.md, Progress). */
export type PdfExportKind = 'pdf' | 'images'

const BUSY_KEY = { pdf: 'appExportingPdf', images: 'appExportingImages' } as const
const PAGE_KEY = { pdf: 'appExportingPdfPage', images: 'appExportingImagesPage' } as const

/** The preview's sheets rendered into one PDF, handed to `take` or to the shell's export. */
async function exportPreviewPdf(
  ctx: FileActionContext,
  fileName: string,
  sheets: HTMLElement[],
  take: PdfTake | undefined,
  onPage: ExportProgress | undefined,
  kind: PdfExportKind,
): Promise<boolean> {
  const owned = exportOwner(ctx.editor)
  // closing the preview removes its sheets, which cancels the export
  const isCurrent = () => owned() && sheets.every((sheet) => sheet.isConnected)
  const sizes = sheets.map((page) => `${page.style.width}x${page.style.height}`)
  const groups = sizes.filter((size, i) => i === 0 || size !== sizes[i - 1]).length
  const name = `${fileStem(fileName)}.pdf`
  try {
    const { renderSheets } = await import('../web/pdf-export/render')
    const fonts = ctx.editor ? documentFonts(ctx.editor) : []
    const { bytes, substituted } = await renderSheets(sheets, isCurrent, fonts, (n, total) => {
      if (owned()) ctx.setStatus(t(PAGE_KEY[kind], { n, total }))
      onPage?.(n, total)
    })
    // the fonts drawn in a similar face for want of their bytes (docs/spec/fonts.md, Exports)
    const notice = substituted.length
      ? ` ${t('appExportPdfFontsSubstituted', { fonts: substituted.join(', ') })}`
      : ''
    // closed or replaced while rendering: nothing to report to another document
    if (!owned()) return false
    if (!isCurrent()) {
      ctx.setStatus(t('appExportPdfCanceled'))
      return false
    }
    if (take) {
      take(bytes)
      return true
    }
    const ok = await ctx.host.exportFile({ name, bytes, mimeType: 'application/pdf' })
    if (!owned()) return false
    ctx.setStatus(
      ok
        ? (groups > 1
            ? t('appExportedPdfMixed', { path: name, n: groups })
            : t('appExportedPdf', { path: name })) + notice
        : t('appExportPdfCanceled'),
    )
    return ok
  } catch (error) {
    if (!owned()) return false
    const cancelled =
      !isCurrent() ||
      isPlatformCancellation(error) ||
      (error instanceof Error && error.name === 'PdfExportCancelled')
    ctx.setStatus(
      cancelled
        ? t('appExportPdfCanceled')
        : t('appExportPdfFailed', {
            error: error instanceof Error ? error.message : String(error),
          }),
    )
    return false
  }
}

/** Park the export until the preview mounts; the controller effect re-runs it and settles the promise. */
function deferExportToPreview(
  ctx: FileActionContext,
  take: PdfTake | undefined,
  onPage: ExportProgress | undefined,
  kind: PdfExportKind,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const prev = ctx.pendingMixedExportRef.current
    if (prev) prev.resolve(false)
    ctx.pendingMixedExportRef.current = { take, ...(onPage ? { onPage } : {}), kind, resolve }
    ctx.setShowPagePreview(true)
    ctx.bumpPendingExportTick()
  })
}

// Concurrent exports would trample each other's pv-print-skip classes; while one
// is rendering, further calls report busy. A parked deferral must not hold the
// flag (its resume call has to get through), so the defer path returns without
// await: the finally runs at return time and the flag clears while it is parked.
let printJobActive = false

/**
 * Every sheet of the pagination preview at its own paper size, rendered in one pass
 * so each face is embedded once; a closed preview opens first. Resolves true only
 * when the PDF reached its destination (the shell's export, or `take`).
 */
export async function exportPdf(
  ctx: FileActionContext,
  take?: PdfTake,
  onPage?: ExportProgress,
  kind: PdfExportKind = 'pdf',
): Promise<boolean> {
  const { doc } = ctx
  if (!doc) return false
  const owned = exportOwner(ctx.editor)
  // feedback at once, painted before any heavy work (shell.md, Long actions)
  ctx.setStatus(t(BUSY_KEY[kind]))
  await nextPaint()
  await waitForFullContent(ctx.editor?.view)
  if (!owned()) return false
  if (printJobActive) return false
  printJobActive = true
  try {
    const pages = [...document.querySelectorAll<HTMLElement>('.pagination-preview .pv-page')]
    if (pages.length === 0) return deferExportToPreview(ctx, take, onPage, kind)
    const sheets = pages.filter((page) => !page.classList.contains('pv-print-skip'))
    // every sheet marked for a print job still in flight: busy, not a fresh preview
    if (sheets.length === 0) return false
    return await exportPreviewPdf(ctx, doc.fileName, sheets, take, onPage, kind)
  } finally {
    printJobActive = false
  }
}

// The user's PDF or page-image export in flight: another request joins it
// (docs/spec/docs-pdf-export.md, Progress). One per editor frame, as `printJobActive`.
let userExport: Promise<boolean> | null = null

/**
 * File › Export PDF, File › Export Pages as Images and the preview's Export PDF: shows
 * the export busy at once, and joins the export already running instead of starting
 * another one or returning silently.
 */
export function runUserExport(ctx: FileActionContext, kind: PdfExportKind): Promise<boolean> {
  if (userExport) return userExport
  ctx.setExportBusy?.(true)
  const promise = (kind === 'pdf' ? exportPdf(ctx) : exportImages(ctx)).finally(() => {
    if (userExport === promise) userExport = null
    ctx.setExportBusy?.(false)
  })
  userExport = promise
  return promise
}

/** PNG resolution of "Export as Images" (2x the 96 dpi screen page) */
const IMAGE_EXPORT_DPI = 192

/**
 * Export Pages as Images: the PDF export renders in memory, PDF.js draws each page
 * into a PNG, and one destination gets the PNG (one page) or a ZIP of all pages.
 * Resolves true only when that file was written (or `take` took it).
 */
export async function exportImages(
  ctx: FileActionContext,
  take?: ExportTake,
  onPage?: ExportProgress,
): Promise<boolean> {
  const { doc, editor } = ctx
  if (!doc) return false
  const isCurrent = exportOwner(editor)
  ctx.setStatus(t('appExportingImages'))
  const fail = (error: string) => {
    if (isCurrent()) {
      const message = t('appExportImagesFailed', { error })
      ctx.setStatus(message)
      showToast(message, 'error')
    }
    return false
  }
  let pdf: Uint8Array | undefined
  const rendered = await exportPdf(
    ctx,
    (bytes) => {
      pdf = bytes
    },
    onPage,
    'images',
  )
  if (!rendered || !pdf) return false
  const stem = fileStem(doc.fileName)
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const { default: workerUrl } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
    const task = pdfjs.getDocument({ data: pdf, useWasm: false })
    const pdfDoc = await task.promise
    try {
      const count = pdfDoc.numPages
      ctx.setStatus(t('appExportImagesProgress', { count }))
      const pad = count >= 100 ? 3 : 2
      const canvas = document.createElement('canvas')
      const images: { name: string; bytes: Uint8Array }[] = []
      for (let i = 1; i <= count; i++) {
        const page = await pdfDoc.getPage(i)
        const viewport = page.getViewport({ scale: IMAGE_EXPORT_DPI / 72 })
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        await page.render({ canvas, viewport }).promise
        page.cleanup()
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
        if (!blob) return fail('PNG encoding failed')
        images.push({
          name: `${stem}-${String(i).padStart(pad, '0')}.png`,
          bytes: new Uint8Array(await blob.arrayBuffer()),
        })
        if (!isCurrent()) return false
        onPage?.(i, count)
      }
      const file =
        images.length === 1
          ? { ...images[0]!, mimeType: 'image/png' }
          : {
              name: `${stem}-pages.zip`,
              bytes: await zipFiles(images),
              mimeType: 'application/zip',
            }
      const ok = await (take ?? ctx.host.exportFile)(file)
      if (!isCurrent()) return false
      ctx.setStatus(
        ok ? t('appExportImagesDone', { count, dir: file.name }) : t('appExportImagesCanceled'),
      )
      return ok
    } finally {
      await task.destroy()
    }
  } catch (err) {
    if (isPlatformCancellation(err)) {
      if (isCurrent()) ctx.setStatus(t('appExportImagesCanceled'))
      return false
    }
    return fail(String(err))
  }
}

/** What File › Export writes: a PDF, the pages as images, or a standalone HTML page. */
export type DocsExportFormat = 'pdf' | 'images' | 'html'

/**
 * One Export menu file through its own export, handed back instead of written (the
 * workspace control's export, docs/spec/agent-rpc.md); null when it did not finish
 * (another export running, the preview closed, the document replaced).
 */
export async function exportFile(
  ctx: FileActionContext,
  format: DocsExportFormat,
  onPage?: ExportProgress,
): Promise<ExportedFile | null> {
  let file = null as ExportedFile | null
  const take: ExportTake = async (taken) => {
    file = taken
    return true
  }
  if (format === 'pdf') {
    const name = `${fileStem(ctx.doc?.fileName ?? '')}.pdf`
    const taken = await exportPdf(
      ctx,
      (bytes) => {
        file = { name, bytes, mimeType: 'application/pdf' }
      },
      onPage,
    )
    if (taken && file) ctx.setStatus(t('appExportedPdf', { path: name }))
  } else if (format === 'images') await exportImages(ctx, take, onPage)
  else await exportHtml(ctx, take)
  return file
}

async function zipFiles(
  files: { name: string; bytes: string | Uint8Array }[],
): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  for (const file of files) zip.file(file.name, file.bytes)
  return zip.generateAsync({ type: 'uint8array' })
}

/**
 * File › Export › EPUB (docs/spec/viewers.md, Docs and Markdown export to EPUB): the
 * document's content through `@gladoffice/ebook/html-epub`, loaded on use. Resolves true
 * only when the file reached its destination.
 */
export async function exportEpub(
  ctx: Pick<FileActionContext, 'doc' | 'editor' | 'setStatus' | 'host'>,
): Promise<boolean> {
  const { doc, editor } = ctx
  if (!doc || !editor || editor.isDestroyed) return false
  const isCurrent = exportOwner(editor)
  // feedback at once, painted before the document is read (shell.md, Long actions)
  ctx.setStatus(t('appExportingEpub'))
  await nextPaint()
  await waitForFullContent(editor.view)
  if (!isCurrent()) return false
  // the content's markup now: later edits do not change this export
  const html = (editor.view.dom as HTMLElement).innerHTML
  const title = fileStem(doc.fileName)
  const name = `${title}.epub`
  try {
    const [{ htmlToEpub }, { documentLanguage }] = await Promise.all([
      import('@gladoffice/ebook/html-epub'),
      import('@gladoffice/templates/detect-lang'),
    ])
    const { lang } = documentLanguage(
      editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n'),
      getLang(),
    )
    const bytes = await htmlToEpub(html, { title, language: lang })
    if (!isCurrent()) return false
    const ok = await ctx.host.exportFile({ name, bytes, mimeType: 'application/epub+zip' })
    if (!isCurrent()) return false
    ctx.setStatus(ok ? t('appExportedEpub', { path: name }) : t('appExportEpubCanceled'))
    return ok
  } catch (error) {
    if (!isCurrent()) return false
    ctx.setStatus(
      isPlatformCancellation(error)
        ? t('appExportEpubCanceled')
        : t('appExportEpubFailed', { error: String(error) }),
    )
    return false
  }
}

/** Resolves true only when the HTML file reached its destination (or `take` took it). */
export async function exportHtml(
  ctx: Pick<FileActionContext, 'doc' | 'editor' | 'setStatus' | 'host'>,
  take?: ExportTake,
  format: 'single' | 'folder' = 'single',
): Promise<boolean> {
  const { doc, editor } = ctx
  if (!doc || !editor || editor.isDestroyed) return false
  const isCurrent = exportOwner(editor)
  // feedback at once, painted before the document is read (shell.md, Long actions)
  ctx.setStatus(t('appExportingHtml'))
  await nextPaint()
  const [{ documentLanguage }] = await Promise.all([
    import('@gladoffice/templates/detect-lang'),
    waitForFullContent(editor.view),
  ])
  if (!isCurrent()) return false
  const root = editor.view.dom as HTMLElement
  const textWidthPx = Number.parseFloat(
    getComputedStyle(root).getPropertyValue('--section-content-w'),
  )
  const html = buildStandaloneHtml(root, {
    title: fileStem(doc.fileName),
    // the language of the document's text, else the interface's (docs/spec/editors.md)
    ...documentLanguage(
      editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n'),
      getLang(),
    ),
    textWidthPx: Number.isFinite(textWidthPx) ? textWidthPx : root.clientWidth,
    styles: doc.parsed.styles,
  })
  const name =
    format === 'folder' ? `${fileStem(doc.fileName)}-html.zip` : `${fileStem(doc.fileName)}.html`
  try {
    const fonts = await pictureFonts()(root)
    if (!isCurrent()) return false
    if (fonts && /url\(\s*["']?(?!data:)[^"')\s]/i.test(fonts.cssText))
      throw new Error(t('appExportHtmlFontUnavailable'))
    const files = await htmlExportFiles(html, fonts ? fonts.cssText : '', format)
    if (!isCurrent()) return false
    const bytes =
      format === 'single'
        ? new TextEncoder().encode(files.get('index.html') as string)
        : await zipFiles([...files].map(([name, bytes]) => ({ name, bytes })))
    if (!isCurrent()) return false
    const ok = await (take ?? ctx.host.exportFile)({
      name,
      bytes,
      mimeType: format === 'single' ? 'text/html' : 'application/zip',
    })
    if (!isCurrent()) return false
    ctx.setStatus(ok ? t('appExportedHtml', { path: name }) : t('appExportHtmlCanceled'))
    return ok
  } catch (error) {
    if (!isCurrent()) return false
    ctx.setStatus(
      isPlatformCancellation(error)
        ? t('appExportHtmlCanceled')
        : t('appExportHtmlFailed', { error: String(error) }),
    )
    return false
  }
}
