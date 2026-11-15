// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { untrack } from 'svelte'
import { captureDocumentSaveSnapshot } from './document-save-snapshot'
import type { Lang } from '@gladoffice/i18n'
import type { DocsHost } from '../web/host'
import { applyParagraphStyle } from './style-actions'
import { setParaAttrs, clearParagraphFormatting } from './paragraph-actions'
type CSSProperties = Record<string, string | number | undefined>
import { TextSelection } from '@tiptap/pm/state'
import { toggleAllFieldCodes } from '@gladoffice/docs-core/editor/field-codes'
import { type Block, type SectionSettings } from '@gladoffice/docx-engine'
import { paperWidthPx, pageLeftPx, sectionPageBox } from '@gladoffice/docs-core/pagination'
import { pageMargins } from '@gladoffice/docs-core/page-margins'
import { type MarginHandlers } from '@gladoffice/docs-core/editor/margin-annotations'
import { applyCase, nextCaseMode, selectionText } from '@gladoffice/docs-core/editor/case-transform'
import { stepParagraphIndent } from '@gladoffice/docs-core/editor/indent'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { setSelectionAlign } from '@gladoffice/docs-core/editor/direction'
import { TRACK_IGNORE } from '@gladoffice/docs-core/editor/revisions'
import { createSettingsEditReporter } from './settings-edits'
import {
  exportFile as exportFileImpl,
  type DocsExportFormat,
  type ExportProgress,
} from './file-actions'
import { twipsToPx } from './units'
import { createDocumentState } from './document-state.svelte'
import { createDocumentEditor } from './document-editor.svelte'
import { createDocumentHf } from './document-hf.svelte'
import { createDocumentFile } from './document-file.svelte'
import { createDocumentSections } from './document-sections.svelte'
import { createDocumentActions } from './document-actions.svelte'
import { createDocumentLayout } from './document-layout.svelte'
import { createDocumentStylesAgent } from './document-styles-agent.svelte'
import { createDocumentLifecycle } from './document-lifecycle.svelte'
import { createDocumentEvents } from './document-events.svelte'
import { createDocumentRibbonActions } from './document-ribbon-actions.svelte'
import { createDocumentPanels } from './document-panels.svelte'
const IS_MAC = navigator.platform.toLowerCase().includes('mac')
export const EMPTY_BLOCKS: Block[] = []
export interface DocumentControllerOptions {
  host: DocsHost
  lang: () => Lang
  root: () => HTMLElement | null
  aiAvailable?: () => boolean
  active?: () => boolean
}
/**
 * One open document's state and actions. The parts live in document-*.svelte.ts and are
 * created here in their original order (state, panels, editor, headers and footers, file,
 * sections, actions, layout, lifecycle, events, styles and agent, ribbon actions); a part
 * reads what a later part creates through its `late` getters, only when it runs.
 */
export function createDocumentController(options: DocumentControllerOptions) {
  const st = createDocumentState(options, {
    get fileCtxRef() {
      return fileCtxRef
    },
    get writeProtection() {
      return panels.writeProtection
    },
    get dirtyRef() {
      return dirtyRef
    },
    get setWriteProtection() {
      return setWriteProtection
    },
    get setWriteProtectionDirty() {
      return setWriteProtectionDirty
    },
    get setModifyUnlocked() {
      return setModifyUnlocked
    },
    get setProtection() {
      return setProtection
    },
    get setProtectionDirty() {
      return setProtectionDirty
    },
    get setRemovePersonalInfo() {
      return setRemovePersonalInfo
    },
    get setRemovePersonalInfoDirty() {
      return setRemovePersonalInfoDirty
    },
  })
  const {
    host,
    ownsKeyboardEvent,
    protectionActions,
    setDocLoading,
    setModifyPwdPrompt,
    setSpellcheck,
    setRibbonTabRequest,
    setStatus,
    setZoom,
    scrollContainerRef,
    setPgNumModal,
    setHfEditing,
    edgeHfTarget,
    setDocVersion,
    hfEditorRef,
    setHfAreaEditRequest,
    setShowMarks,
    setShowNav,
    setViewMode,
    setSplitView,
    setShowPagePreview,
    closePagePreview,
    setShowFind,
    setImageDragOver,
    setFindFocusInput,
    setFindFocusReplace,
    setFindFocusGoTo,
    pageLayoutRef,
  } = st

  const panels = createDocumentPanels(st, {
    get editor() {
      return editor
    },
    get shownHeader() {
      return hf.shownHeader
    },
    get shownFooter() {
      return hf.shownFooter
    },
    get lastPageIdx() {
      return events.lastPageIdx
    },
  })
  const {
    setShowShortcuts,
    setShowAutoCorrect,
    setShowPreferences,
    ribbonActionsRef,
    setShowComments,
    setShowStylesPane,
    setCommentFocus,
    setWatermark,
    setTrackChanges,
    setRevisionDisplay,
    setProtection,
    setProtectionDirty,
    setWriteProtection,
    setWriteProtectionDirty,
    setRemovePersonalInfo,
    setRemovePersonalInfoDirty,
    setModifyUnlocked,
    setCompareResult,
    setStats,
    setShowLinkModal,
    setFieldEdit,
    setShowTableModal,
    setShowZoomDialog,
    setShowEquationModal,
    setEqEditTarget,
    setCtxMenu,
    setViewImage,
    setShowFontDialog,
    setShowParaDialog,
    setTableDialog,
    dirtyRef,
  } = panels

  const ed = createDocumentEditor(options, panels, st, {
    get isProtected() {
      return file.isProtected
    },
  })
  const { editor, pickDocumentImage } = ed

  const hf = createDocumentHf(options, ed, st, panels)
  const { hfLinkedAt, hfImagesOf, commitHfAt, scrollPosRef } = hf

  const file = createDocumentFile(panels, ed, st, {
    get adoptOpenedBaseline() {
      return adoptOpenedBaseline
    },
  })
  const { fileCtxRef, save } = file

  const sect = createDocumentSections(st, ed, panels, file)
  const { numberingCtxRef, setListDialog, pgNumTargetIsCurrent } = sect

  const actions = createDocumentActions(options, file, panels, st, ed)
  const {
    exportPdfForUser,
    setNotePrompt,
    reviewCtxRef,
    submitNote,
    deleteNote,
    cancelNewComment,
    startNewComment,
    submitNewComment,
    replyToComment,
    editComment,
    resolveComment,
    deleteComment,
    addInk,
    removeInks,
  } = actions

  const layout = createDocumentLayout(options, panels, st, hf, ed, actions, {
    get marginHandlersRef() {
      return marginHandlersRef
    },
  })

  const life = createDocumentLifecycle(options, ed, st, panels, file, {
    get launchAgent() {
      return launchAgent
    },
  })
  const {
    captureSaveReceipt,
    adoptOpenedBaseline,
    initializeDocument,
    serializeDocument,
    adoptSavedFile,
  } = life
  // each settings change outside the body text is an edit for the shell's recovery copy
  const reportSettingsEdit = createSettingsEditReporter(() => host.onDirty(true))
  $effect(() => {
    const { owner, values } = captureDocumentSaveSnapshot(fileCtxRef.current)
    const dirty = life.hasUnsavedChanges
    untrack(() => reportSettingsEdit(owner, values, dirty))
  })

  $effect(() => {
    void [editor, st.doc, st.docLoading]
    return untrack(() => {
      if (!editor || !st.doc || st.docLoading) return
      return host.ready()
    })
  })

  $effect(() => {
    void [
      editor,
      st.doc,
      sect.updateFields,
      life.openStats,
      startNewComment,
      actions.insertNote,
      sect.insertField,
      life.runAiProofread,
      file.trackChangesForced,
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
      // Dialog shortcuts run before ProseMirror's platform editing keymap.
      const dialogShortcut = (e: KeyboardEvent) => {
        if (
          !ownsKeyboardEvent(e) ||
          !st.doc ||
          !editor?.isEditable ||
          !focusInEditor() ||
          !(e.metaKey || e.ctrlKey) ||
          e.shiftKey
        )
          return
        const open =
          !e.altKey && e.key === 'd'
            ? () => setShowFontDialog(true)
            : e.altKey && e.code === 'KeyM'
              ? () => setShowParaDialog(true)
              : !e.altKey && e.key === 'k'
                ? () => setShowLinkModal(true)
                : null
        if (!open) return
        e.preventDefault()
        e.stopPropagation()
        open()
      }
      const handler = (e: KeyboardEvent) => {
        if (!ownsKeyboardEvent(e)) return
        const canEdit = !!editor?.isEditable && focusInEditor()
        // Ctrl+Alt+F is Insert Footnote
        if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key === 'f') {
          e.preventDefault()
          if (st.doc) {
            // bump even when the panel is already open: focus returns to the find box
            setShowFind(true)
            setFindFocusInput((n) => n + 1)
          }
        }
        // Word's replace: Ctrl+H everywhere (macOS Cmd+H is the system hide role,
        // which never reaches the renderer, so this branch is Ctrl+H there too)
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === 'h') {
          e.preventDefault()
          if (st.doc) {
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
          st.doc
        ) {
          e.preventDefault()
          setShowFind(true)
          setFindFocusGoTo((n) => n + 1)
        }
        if (e.key === 'F9' && e.altKey && st.doc && editor) {
          e.preventDefault()
          toggleAllFieldCodes(editor.view)
        } else if (e.key === 'F9' && st.doc && editor?.isEditable) {
          e.preventDefault()
          sect.updateFields()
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
            applyParagraphStyle(editor, STYLE_KEYS[e.code], ribbonStylesRef.current, (up) =>
              agent.upsertStyleDef(up),
            )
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
        if ((e.metaKey || e.ctrlKey) && !e.altKey && e.code === 'Digit8' && st.doc) {
          e.preventDefault()
          setShowMarks((v) => !v)
        }
        // Track changes ⇧⌘E; forced by an editing restriction it cannot be turned off
        if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.code === 'KeyE' && st.doc) {
          e.preventDefault()
          if (!file.trackChangesForced) setTrackChanges((v) => !v)
        }
        // Word count ⇧⌘G
        if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.code === 'KeyG' && st.doc) {
          e.preventDefault()
          life.openStats()
        }
        // New comment ⌥⌘A (Word for Mac; Windows Word's Ctrl+Alt+M stays on the
        // Paragraph dialog here)
        if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === 'KeyA' && st.doc && canEdit) {
          e.preventDefault()
          setShowComments(true)
          startNewComment()
        }
        // Footnote ⌥⌘F, endnote ⌥⌘E on the Mac / Ctrl+Alt+D on Windows. The
        // endnote key is platform-exclusive: ⌥⌘D belongs to the macOS Dock.
        if ((e.metaKey || e.ctrlKey) && e.altKey && st.doc && canEdit) {
          const endnoteCode = IS_MAC ? 'KeyE' : 'KeyD'
          const note = e.code === 'KeyF' ? 'footnote' : e.code === endnoteCode ? 'endnote' : null
          if (note) {
            e.preventDefault()
            actions.insertNote(note)
          }
        }
        // Date / time fields ⌥⇧D / ⌥⇧T
        if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && st.doc && canEdit) {
          const instr = e.code === 'KeyD' ? 'DATE' : e.code === 'KeyT' ? 'TIME' : null
          if (instr) {
            e.preventDefault()
            sect.insertField(instr)
          }
        }
        // Proofread F7 (Word's spelling & grammar check)
        if (e.key === 'F7' && !e.shiftKey && st.doc && canEdit) {
          e.preventDefault()
          life.runAiProofread()
        }
      }
      window.addEventListener('keydown', dialogShortcut, true)
      window.addEventListener('keydown', handler)
      return () => {
        window.removeEventListener('keydown', dialogShortcut, true)
        window.removeEventListener('keydown', handler)
      }
    })
  })

  $effect(() => {
    void [editor, st.doc]
    return untrack(() => {
      const handler = (e: Event) => {
        const detail = (e as CustomEvent<{ pos: number; latex: string; kind?: 'inline' | 'block' }>)
          .detail
        if (editor && st.doc && detail) setEqEditTarget({ kind: 'inline', ...detail })
      }
      window.addEventListener('ai-docs-edit-inline-math', handler)
      return () => window.removeEventListener('ai-docs-edit-inline-math', handler)
    })
  })

  const events = createDocumentEvents(options, st, panels, file, ed, hf, sect, actions)
  const { hfSectionLabel } = events

  const agent = createDocumentStylesAgent(options, st, panels, ed, file, actions, hf)
  const {
    ribbonStylesRef,
    queueAdd,
    queueUpdate,
    queueRemove,
    queueClear,
    queueConsume,
    setAgentLauncher,
    launchAgent,
    askSendNow,
    agentStores,
  } = agent

  const ribbon = createDocumentRibbonActions(
    sect,
    panels,
    ed,
    file,
    agent,
    st,
    actions,
    layout,
    hf,
    events,
  )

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

  const hasDoc = $derived(!!st.doc)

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
    void [editor, st.doc?.parsed]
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

  const paperW = $derived(layout.canvasBox ? paperWidthPx(st.sections, layout.canvasSection) : 0)

  const pageLeftOf = (set: SectionSettings) => pageLeftPx(set, paperW)

  const mixedPaper = $derived(
    st.viewMode === 'print' &&
      !st.readMode &&
      st.sections.some((s) => pageLeftOf(s.settings) > 0.5),
  )

  const lastSection = $derived(st.sections[st.sections.length - 1]?.settings ?? st.section)

  const lastBox = $derived(lastSection ? sectionPageBox(lastSection) : null)

  const firstPageMargins = $derived(
    layout.canvasSection
      ? pageMargins(layout.canvasSection, st.sections[0]?.pageNumberStart ?? 1, st.mirrorMargins)
      : null,
  )

  const lastPageMargins = $derived(
    lastSection ? pageMargins(lastSection, st.lastPageNo?.num ?? 1, st.mirrorMargins) : null,
  )

  const edgeFooterStyle = $derived(
    lastBox &&
      layout.canvasBox &&
      lastPageMargins &&
      (paperW - lastBox.width > 0.5 ||
        Math.abs(lastBox.contentWidth - layout.canvasBox.contentWidth) > 0.5 ||
        st.mirrorMargins)
      ? {
          width: `${lastBox.contentWidth}px`,
          left: `${pageLeftOf(lastSection!) + twipsToPx(lastPageMargins.left)}px`,
          transform: 'none',
          bottom: `${lastBox.footerDist}px`,
        }
      : undefined,
  )

  const edgeHeaderStyle = $derived(
    layout.canvasBox &&
      layout.canvasSection &&
      firstPageMargins &&
      (paperW - layout.canvasBox.width > 0.5 || st.mirrorMargins)
      ? {
          width: `${layout.canvasBox.contentWidth}px`,
          left: `${pageLeftOf(layout.canvasSection) + twipsToPx(firstPageMargins.left)}px`,
          transform: 'none',
        }
      : undefined,
  )

  const rulerBase = $derived(st.sections[st.activeSection]?.settings ?? st.section)

  const rulerSwap = $derived(st.mirrorMargins && st.caretPageNo % 2 === 0)

  const rulerSection = $derived(
    rulerBase && rulerSwap
      ? { ...rulerBase, marginLeft: rulerBase.marginRight, marginRight: rulerBase.marginLeft }
      : rulerBase,
  )

  const docZoomStyle = $derived({
    zoom: st.zoom / 100,
    '--page-w': layout.canvasBox ? `${paperW}px` : undefined,
    '--page-h': layout.canvasBox ? `${layout.canvasBox.height}px` : undefined,
    '--section-content-w': layout.canvasBox ? `${layout.canvasBox.contentWidth}px` : undefined,
    '--page-pad': layout.canvasSection
      ? `${layout.canvasTop}px ${twipsToPx(layout.canvasSection.marginRight)}px ${layout.canvasBottom}px ${twipsToPx(layout.canvasSection.marginLeft)}px`
      : undefined,
    '--header-dist': layout.canvasBox ? `${layout.canvasBox.headerDist}px` : undefined,
    '--footer-dist': layout.canvasBox ? `${layout.canvasBox.footerDist}px` : undefined,
    '--page-bg': st.pageColor ? `#${st.pageColor}` : undefined,
    // end-of-document footnote area sits on the last page's sheet
    '--last-page-w': mixedPaper && lastBox ? `${lastBox.width}px` : undefined,
    '--last-page-x': mixedPaper && lastSection ? `${pageLeftOf(lastSection)}px` : undefined,
  } as CSSProperties)

  const workspaceClass = $derived(
    [
      'workspace',
      st.darkPage && !st.pageColor ? 'page-dark' : '',
      st.darkPage && !st.themeDark ? 'workspace-dark' : '',
    ]
      .filter(Boolean)
      .join(' '),
  )

  const docZoomClass = $derived(
    [
      'doc-zoom',
      st.showMarks ? 'show-marks' : '',
      `view-${st.viewMode}`,
      st.showGrid ? 'show-grid' : '',
      panels.tableGridlines ? 'show-table-gridlines' : '',
    ].join(' '),
  )
  return {
    serializeDocument,
    captureSaveReceipt,
    /** File › Export's file for the workspace control (docs/spec/agent-rpc.md). */
    exportFile: (format: DocsExportFormat, onPage?: ExportProgress) =>
      exportFileImpl(fileCtxRef.current, format, onPage),
    initializeDocument,
    pickDocumentImage,
    adoptSavedFile,
    get disposed() {
      return st.disposed
    },

    get lang() {
      return st.lang
    },
    get doc() {
      return st.doc
    },
    get protectionActions() {
      return protectionActions
    },
    get docLoading() {
      return st.docLoading
    },
    get setDocLoading() {
      return setDocLoading
    },
    get showProtectDialog() {
      return st.showProtectDialog
    },
    get modifyPwdPrompt() {
      return st.modifyPwdPrompt
    },
    get setModifyPwdPrompt() {
      return setModifyPwdPrompt
    },
    get setSpellcheck() {
      return setSpellcheck
    },
    get spellcheckActive() {
      return st.spellcheckActive
    },
    get aiPanelKey() {
      return st.aiPanelKey
    },
    get ribbonTabRequest() {
      return st.ribbonTabRequest
    },
    get setRibbonTabRequest() {
      return setRibbonTabRequest
    },
    get status() {
      return st.status
    },
    get setStatus() {
      return setStatus
    },
    get zoom() {
      return st.zoom
    },
    get setZoom() {
      return setZoom
    },
    get scrollContainerRef() {
      return scrollContainerRef
    },
    get themeDark() {
      return st.themeDark
    },
    get docThemeDark() {
      return st.docThemeDark
    },
    get darkPage() {
      return st.darkPage
    },
    get section() {
      return st.section
    },
    get sections() {
      return st.sections
    },
    get activeSection() {
      return st.activeSection
    },
    get pageColor() {
      return st.pageColor
    },
    get header() {
      return st.header
    },
    get footer() {
      return st.footer
    },
    get hfVariants() {
      return st.hfVariants
    },
    get titlePg() {
      return st.titlePg
    },
    get evenOddHf() {
      return st.evenOddHf
    },
    get mirrorMargins() {
      return st.mirrorMargins
    },
    get pageInfo() {
      return st.pageInfo
    },
    get pgNumModal() {
      return st.pgNumModal
    },
    get setPgNumModal() {
      return setPgNumModal
    },
    get sectionHfEdits() {
      return st.sectionHfEdits
    },
    get hfEditing() {
      return st.hfEditing
    },
    get setHfEditing() {
      return setHfEditing
    },
    get edgeHfTarget() {
      return edgeHfTarget
    },
    get hfEditorRef() {
      return hfEditorRef
    },
    get hfAreaEditRequest() {
      return st.hfAreaEditRequest
    },
    get setHfAreaEditRequest() {
      return setHfAreaEditRequest
    },
    get multiHf() {
      return st.multiHf
    },
    get headerAreaView() {
      return st.headerAreaView
    },
    get footerAreaView() {
      return st.footerAreaView
    },
    get showMarks() {
      return st.showMarks
    },
    get showRuler() {
      return st.showRuler
    },
    get showNav() {
      return st.showNav
    },
    get setShowNav() {
      return setShowNav
    },
    get closeNav() {
      return st.closeNav
    },
    get viewMode() {
      return st.viewMode
    },
    get setViewMode() {
      return setViewMode
    },
    get readMode() {
      return st.readMode
    },
    get setReadMode() {
      return st.setReadMode
    },
    get showGrid() {
      return st.showGrid
    },
    get splitView() {
      return st.splitView
    },
    get setSplitView() {
      return setSplitView
    },
    get showPagePreview() {
      return st.showPagePreview
    },
    get setShowPagePreview() {
      return setShowPagePreview
    },
    get splitHtml() {
      return st.splitHtml
    },
    get showFind() {
      return st.showFind
    },
    get setShowFind() {
      return setShowFind
    },
    get imageDragOver() {
      return st.imageDragOver
    },
    get setImageDragOver() {
      return setImageDragOver
    },
    get findFocusInput() {
      return st.findFocusInput
    },
    get setFindFocusInput() {
      return setFindFocusInput
    },
    get findFocusReplace() {
      return st.findFocusReplace
    },
    get setFindFocusReplace() {
      return setFindFocusReplace
    },
    get findFocusGoTo() {
      return st.findFocusGoTo
    },
    get setFindFocusGoTo() {
      return setFindFocusGoTo
    },
    get paginationContext() {
      return layout.paginationContext
    },
    get pageLayoutRef() {
      return pageLayoutRef
    },
    get showShortcuts() {
      return panels.showShortcuts
    },
    get setShowShortcuts() {
      return setShowShortcuts
    },
    get showAutoCorrect() {
      return panels.showAutoCorrect
    },
    get setShowAutoCorrect() {
      return setShowAutoCorrect
    },
    get showPreferences() {
      return panels.showPreferences
    },
    get setShowPreferences() {
      return setShowPreferences
    },
    get ribbonActionsRef() {
      return ribbonActionsRef
    },
    get showComments() {
      return panels.showComments
    },
    get showStylesPane() {
      return panels.showStylesPane
    },
    get setShowStylesPane() {
      return setShowStylesPane
    },
    get commentFocus() {
      return panels.commentFocus
    },
    get styleUpserts() {
      return panels.styleUpserts
    },
    get comments() {
      return panels.comments
    },
    get setComments() {
      return panels.setComments
    },
    get watermark() {
      return panels.watermark
    },
    get setWatermark() {
      return setWatermark
    },
    get watermarkDirty() {
      return panels.watermarkDirty
    },
    get pendingWatermarkImage() {
      return panels.pendingWatermarkImage
    },
    get inkAnnotations() {
      return panels.inkAnnotations
    },
    get inkTool() {
      return panels.inkTool
    },
    get inkPen() {
      return panels.inkPen
    },
    get inkHighlighter() {
      return panels.inkHighlighter
    },
    get footnotes() {
      return panels.footnotes
    },
    get gapNoteIds() {
      return panels.gapNoteIds
    },
    get endnotes() {
      return panels.endnotes
    },
    get endnotesAreaTop() {
      return panels.endnotesAreaTop
    },
    get sources() {
      return panels.sources
    },
    get themeFonts() {
      return panels.themeFonts
    },
    get themeColors() {
      return panels.themeColors
    },
    get commentComposing() {
      return panels.commentComposing
    },
    get trackChanges() {
      return panels.trackChanges
    },
    get setTrackChanges() {
      return setTrackChanges
    },
    get revisionDisplay() {
      return panels.revisionDisplay
    },
    get delSectBreaks() {
      return panels.delSectBreaks
    },
    get protection() {
      return panels.protection
    },
    get setProtection() {
      return setProtection
    },
    get writeProtection() {
      return panels.writeProtection
    },
    get removePersonalInfo() {
      return panels.removePersonalInfo
    },
    get modifyUnlocked() {
      return panels.modifyUnlocked
    },
    get compareResult() {
      return panels.compareResult
    },
    get setCompareResult() {
      return setCompareResult
    },
    get editQueue() {
      return panels.editQueue
    },
    get docCss() {
      return panels.docCss
    },
    get liveLineFactor() {
      return panels.liveLineFactor
    },
    get stats() {
      return panels.stats
    },
    get setStats() {
      return setStats
    },
    get showLinkModal() {
      return panels.showLinkModal
    },
    get setShowLinkModal() {
      return setShowLinkModal
    },
    get fieldEdit() {
      return panels.fieldEdit
    },
    get setFieldEdit() {
      return setFieldEdit
    },
    get showTableModal() {
      return panels.showTableModal
    },
    get setShowTableModal() {
      return setShowTableModal
    },
    get showZoomDialog() {
      return panels.showZoomDialog
    },
    get setShowZoomDialog() {
      return setShowZoomDialog
    },
    get showEquationModal() {
      return panels.showEquationModal
    },
    get setShowEquationModal() {
      return setShowEquationModal
    },
    get eqEditTarget() {
      return panels.eqEditTarget
    },
    get setEqEditTarget() {
      return setEqEditTarget
    },
    get ctxMenu() {
      return panels.ctxMenu
    },
    get setCtxMenu() {
      return setCtxMenu
    },
    get viewImage() {
      return panels.viewImage
    },
    get setViewImage() {
      return setViewImage
    },
    get saveImageAs() {
      return panels.saveImageAs
    },
    get formatDialogOwner() {
      return panels.formatDialogOwner
    },
    get showFontDialog() {
      return panels.showFontDialog
    },
    get setShowFontDialog() {
      return setShowFontDialog
    },
    get showParaDialog() {
      return panels.showParaDialog
    },
    get setShowParaDialog() {
      return setShowParaDialog
    },
    get tableDialogOptions() {
      return panels.tableDialogOptions
    },
    get tableDialog() {
      return panels.tableDialog
    },
    get setTableDialog() {
      return setTableDialog
    },
    get tableGridlines() {
      return panels.tableGridlines
    },
    get tableSectionWidthPx() {
      return panels.tableSectionWidthPx
    },
    get editor() {
      void panels.editorEpoch
      return editor
    },
    get hfState() {
      return hf.hfState
    },
    get hfResolveAt() {
      return hf.hfResolveAt
    },
    get hfLinkedAt() {
      return hfLinkedAt
    },
    get lastSectionIdx() {
      return hf.lastSectionIdx
    },
    get shownHeader() {
      return hf.shownHeader
    },
    get shownFooter() {
      return hf.shownFooter
    },
    get headerOwnerKey() {
      return hf.headerOwnerKey
    },
    get footerOwnerKey() {
      return hf.footerOwnerKey
    },
    get hfImagesOf() {
      return hfImagesOf
    },
    get commitHfAt() {
      return commitHfAt
    },
    get scrollPosRef() {
      return scrollPosRef
    },
    get isProtected() {
      return file.isProtected
    },
    get commentsAllowed() {
      return file.commentsAllowed
    },
    get trackChangesForced() {
      return file.trackChangesForced
    },
    get showPrintDialog() {
      return file.showPrintDialog
    },
    get fileCtxRef() {
      return fileCtxRef
    },
    get resetFile() {
      return file.resetFile
    },
    get save() {
      return save
    },
    get numberingCtxRef() {
      return numberingCtxRef
    },
    get restartNumbering() {
      return sect.restartNumbering
    },
    get continueNumbering() {
      return sect.continueNumbering
    },
    get listDialog() {
      return sect.listDialog
    },
    get setListDialog() {
      return setListDialog
    },
    get recentLists() {
      return sect.recentLists
    },
    get documentLists() {
      return sect.documentLists
    },
    get applyDefinedList() {
      return sect.applyDefinedList
    },
    get changeListLevel() {
      return sect.changeListLevel
    },
    get listTarget() {
      return sect.listTarget
    },
    get fieldValue() {
      return sect.fieldValue
    },
    get updateFields() {
      return sect.updateFields
    },
    get pgNumSectionIndex() {
      return st.pgNumTarget?.index ?? st.activeSection
    },
    get pgNumFormatWritable() {
      void panels.editorEpoch
      return pgNumTargetIsCurrent()
    },
    get applyPgNumFormat() {
      return sect.applyPgNumFormat
    },
    get exportPdf() {
      return exportPdfForUser
    },
    get exportBusy() {
      return st.exportBusy
    },
    get previewHidden() {
      return st.previewHidden
    },
    get closePagePreview() {
      return closePagePreview
    },
    get documentCommands() {
      return actions.documentCommands
    },
    get closePrintDialog() {
      return actions.closePrintDialog
    },
    get notePrompt() {
      return actions.notePrompt
    },
    get setNotePrompt() {
      return setNotePrompt
    },
    get reviewCtxRef() {
      void panels.editorEpoch
      return reviewCtxRef
    },
    get editNote() {
      return actions.editNote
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
    get addInk() {
      return addInk
    },
    get removeInks() {
      return removeInks
    },
    get fitZoomFor() {
      return layout.fitZoomFor
    },
    get zoomFit() {
      return layout.zoomFit
    },
    get noteNo() {
      return layout.noteNo
    },
    get gridPitchPt() {
      return layout.gridPitchPt
    },
    get mixedGridPitchPt() {
      return layout.mixedGridPitchPt
    },
    get charSpacePt() {
      return layout.charSpacePt
    },
    get hfPhantom() {
      return layout.hfPhantom
    },
    get canvasSection() {
      return layout.canvasSection
    },
    get canvasBox() {
      return layout.canvasBox
    },
    get canvasTop() {
      return layout.canvasTop
    },
    get blockMetaOf() {
      return layout.blockMetaOf
    },
    get pageFootnotesOf() {
      return layout.pageFootnotesOf
    },
    get endnoteItems() {
      return layout.endnoteItems
    },
    get colMode() {
      return layout.colMode
    },
    get wordCount() {
      return life.wordCount
    },
    get revisionCount() {
      return life.revisionCount
    },
    get openStats() {
      return life.openStats
    },
    get runAiProofread() {
      return life.runAiProofread
    },
    get hasUnsavedChanges() {
      return life.hasUnsavedChanges
    },
    get openLink() {
      return events.openLink
    },
    get onDocClick() {
      return events.onDocClick
    },
    get onDocContextMenu() {
      return events.onDocContextMenu
    },
    get firstPageNoText() {
      return events.firstPageNoText
    },
    get lastPageNoText() {
      return events.lastPageNoText
    },
    /** the edge header's STYLEREF results (page 1), undefined = cached text */
    get headerFieldText() {
      const m = panels.edgeFieldTexts.header
      return m.size > 0 ? (instr: string) => m.get(instr) ?? null : undefined
    },
    /** the edge footer's STYLEREF results (last page) */
    get footerFieldText() {
      const m = panels.edgeFieldTexts.footer
      return m.size > 0 ? (instr: string) => m.get(instr) ?? null : undefined
    },
    get lastPageIdx() {
      return events.lastPageIdx
    },
    get hfEditingInfo() {
      return events.hfEditingInfo
    },
    get hfSectionLabel() {
      return hfSectionLabel
    },
    get onDocDoubleClick() {
      return events.onDocDoubleClick
    },
    get formatState() {
      return agent.formatState
    },
    get ribbonStyles() {
      return agent.ribbonStyles
    },
    get getQueueItem() {
      return agent.getQueueItem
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
    get upsertStyleDef() {
      return agent.upsertStyleDef
    },
    get ribbonActions() {
      return ribbon.ribbonActions
    },
    get closeCommentsPanel() {
      return ribbon.closeCommentsPanel
    },
    get hasDoc() {
      return hasDoc
    },
    get histState() {
      return histState
    },
    get paperW() {
      return paperW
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
