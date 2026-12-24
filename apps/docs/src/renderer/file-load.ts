// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import { focusDocumentStart } from './document-initial-focus'
import { history } from '@tiptap/pm/history'
import {
  buildBlankDocx,
  readPageColor,
  readSections,
  readSectionSettings,
  type Block,
  type CommentInfo,
  type ParsedDocFull,
} from '@gladoffice/docx-engine'
import { defaultPaper } from '@gladoffice/platform/region-settings'
import type { DocsOpenFile } from '../web/host'
import { hfVariantsFromParsed } from './doc-state'
import { trailingTitlePg } from '@gladoffice/docs-core/editor/hf-sections'
import { parseDocxOffThread } from './parse-off-thread'
import { withModel3d } from './model3d-open'
import { PHASED_APPEND } from '@gladoffice/docs-core/editor/streaming-tail-guard'
import { docTextLength, docWeight, openTierFor } from './large-document'
import { blocksHaveRevisions } from '@gladoffice/docs-core/editor/revision-view'
import { docStyleCss, whenDocCssFontsLoad } from './doc-style-css'
import { setNoteNumFmts } from '@gladoffice/docs-core/note-format'
import { pmDocOptions, pmDocSource, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { TABLE_TRAILING_SKIP, setLazyMediaHashes } from '@gladoffice/docs-core/editor/extensions'
import { TRACK_IGNORE } from '@gladoffice/docs-core/editor/revisions'
import { setContentPhased, type PhasedContentHost } from '@gladoffice/docs-core/phased-content'
import { annotationsFromParsed } from '@gladoffice/docs-core/editor/ink'
import { t, getLang } from '@gladoffice/docs-core/i18n/locale'
import { carryDocSeen } from '@gladoffice/docs-core/ai/tools/tool-helpers'
import { resetCrossDocEditState } from './doc-dirty'
import { checkMissingFonts, collectDocFonts } from '@gladoffice/docs-core/font-check'
import { setDocFontTable } from '@gladoffice/docs-core/line-metrics'
import { adoptEmbeddedFonts } from './embedded-fonts'
import { loadGladOfficeFonts, gladofficeFamily } from './gladoffice-fonts'
import { defaultEastAsiaFontFor } from '@gladoffice/docs-core/font-list'
import { showToast } from '@gladoffice/ui/toast-bus'
import type { FileActionContext } from './file-actions'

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

export function resetEditorHistory(editor: Editor): void {
  const plugin = editor.state.plugins.find((p) =>
    String((p as unknown as { key: string }).key).startsWith('history$'),
  )
  if (!plugin) return
  editor.unregisterPlugin('history')
  editor.registerPlugin(history((plugin.spec as { config?: object }).config))
}

/** doc-level layout inputs living outside CSS: default tab grid + hyphenation lang */
export function applyDocLayoutSettings(editor: Editor, parsed: ParsedDocFull): void {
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
export function fileLifecycle(owner: object | null | undefined): FileLifecycle {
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
      withModel3d(parsed, pmDocSource(parsed.blocks, readSections(parsed), pmDocOptions(parsed))),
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
    ctx.setTitlePg(trailingTitlePg(parsed))
    ctx.setTitlePgDirty(false)
    ctx.setEvenOddHf(parsed.evenAndOddHeaders ?? false)
    ctx.setEvenOddHfDirty(false)
    ctx.setMirrorMargins(parsed.mirrorMargins ?? false)
    ctx.setMirrorMarginsDirty(false)
    ctx.setShowComments(hasUnanchoredComments(parsed.comments, parsed.blocks))
    ctx.setReadMode(tier === 'readOnly')
    ctx.setLargeDocSpellOff(tier !== 'normal')
    ctx.forgetDeleted?.()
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
    ctx.setFontEmbedding?.(null)
    ctx.setDocInfo?.(null)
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
    } else {
      ctx.setStatus(t('appOpenedFile', { name: result.name }))
    }
    // fonts drawn in another face: the shell's notice (docs/spec/fonts.md), resolved after open
    if (missing.length && ctx.host.onFontReport)
      void import('./font-report')
        .then(({ docFontReport }) => {
          const fonts = docFontReport(missing)
          if (fonts.length && isCurrent()) ctx.host.onFontReport?.(fonts)
        })
        .catch(() => {})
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

/** A new document is on the default paper, as Word's follows the regional settings. */
export function blankDocxBytes(): Promise<Uint8Array> {
  return buildBlankDocx({
    eastAsiaFont: defaultEastAsiaFontFor(getLang()),
    paperSize: defaultPaper(),
    wordDefaults: true,
  })
}

/** A different document was loaded: work started for the previous one must not land. */
export function noteDocumentSwapped(editor?: Editor | null): void {
  const lifecycle = fileLifecycle(editor)
  lifecycle.docGeneration++
}

export function currentDocGeneration(editor: Editor): number {
  return fileLifecycle(editor).docGeneration
}
