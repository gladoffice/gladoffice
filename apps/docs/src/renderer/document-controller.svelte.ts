// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Lang } from '@gladoffice/i18n'
import type { DocsHost } from '../web/host'
import type { ExportSettings } from '@gladoffice/platform/export-settings'
import { TextSelection } from '@tiptap/pm/state'
import { type Block } from '@gladoffice/docx-engine'
import type { AiPageSetupAccess } from '@gladoffice/docs-core/ai/page-setup'
import { type MarginHandlers } from '@gladoffice/docs-core/editor/margin-annotations'
import { TRACK_IGNORE } from '@gladoffice/docs-core/editor/revisions'
import {
  exportFile as exportFileImpl,
  type DocsExportFormat,
  type ExportProgress,
} from './file-actions'
import { createDocumentState } from './document-state.svelte'
import { documentStateAccess, type DocumentStateAccess } from './document-state-access'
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
import { createDocumentEffects } from './document-effects.svelte'
import { createDocumentView, type DocumentView } from './document-view.svelte'
import type { MarkdownKeymap } from './markdown-keymap'
export const EMPTY_BLOCKS: Block[] = []
export interface DocumentControllerOptions {
  host: DocsHost
  lang: () => Lang
  root: () => HTMLElement | null
  aiAvailable?: () => boolean
  active?: () => boolean
  markdownKeymap?: typeof MarkdownKeymap | undefined
}
/** what a part made before the styles and agent part needs of it */
export interface StoreUndo {
  /** runs a change of the state outside the body as one undo step */
  withStoreUndo(change: () => void): void
  /** runs one that the next edit of the text belongs to, as part of that edit's undo step */
  withNextEdit<T>(change: () => T): T
  /** the sections as they are now: read it again for each change */
  pageSetup(): Omit<AiPageSetupAccess, 'list'>
}
/**
 * One open document's state and actions. The parts live in document-*.svelte.ts and are
 * created here in their original order (state, panels, editor, headers and footers, file,
 * sections, actions, layout, lifecycle, the window effects, events, styles and agent, ribbon
 * actions, the view: document-effects.svelte.ts and document-view.svelte.ts); a part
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

  const panels = createDocumentPanels(st, {
    get editor() {
      return editor
    },
    get caretSection() {
      return hf.caretSection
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

  // made last, and only called by the user's actions
  const late: StoreUndo = {
    withStoreUndo: (change) => agent.withStoreUndo(change),
    withNextEdit: (change) => agent.withNextEdit(change),
    pageSetup: () => agent.agentStores.read().pageSetup,
  }
  const ed = createDocumentEditor(options, panels, st, {
    ...late,
    get isProtected() {
      return file.isProtected
    },
  })
  const { editor, pickDocumentImage } = ed

  const hf = createDocumentHf(options, ed, st, panels, late)
  const { hfLinkedAt, hfImagesOf, commitHfAt, scrollPosRef } = hf

  const file = createDocumentFile(panels, ed, st, {
    get adoptOpenedBaseline() {
      return adoptOpenedBaseline
    },
  })
  const { fileCtxRef, save } = file

  const sect = createDocumentSections(st, ed, panels, file, late, hf)
  const { numberingCtxRef, setListDialog, pgNumTargetIsCurrent } = sect

  const actions = createDocumentActions(options, file, panels, st, ed, late)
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
  createDocumentEffects(st, panels, ed, file, sect, actions, life, {
    get agent() {
      return agent
    },
    get ribbonStylesRef() {
      return ribbonStylesRef
    },
  })

  const events = createDocumentEvents(
    options,
    st,
    panels,
    file,
    ed,
    hf,
    sect,
    actions,
    layout,
    late,
  )
  const { hfSectionLabel } = events

  const agent = createDocumentStylesAgent(options, st, panels, ed, file, actions)
  const { ribbonStylesRef, launchAgent } = agent

  const ribbon = createDocumentRibbonActions(
    sect,
    panels,
    ed,
    file,
    agent,
    st,
    actions,
    layout,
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

  const view = createDocumentView(st, panels, ed, hf, layout, agent, ribbon)
  const own = {
    serializeDocument,
    captureSaveReceipt,
    /** File › Export's file for the workspace control (docs/spec/agent-rpc.md). */
    exportFile: (format: DocsExportFormat, onPage?: ExportProgress, settings?: ExportSettings) =>
      exportFileImpl(fileCtxRef.current, format, onPage, settings),
    initializeDocument,
    pickDocumentImage,
    adoptSavedFile,
    /** Review › Compare, also with a version the shell hands over (version-history.md) */
    compareWithFile: actions.compareWithFile,

    get aiAvailable() {
      return !!options.aiAvailable?.()
    },
    get sections() {
      return hf.hfSections
    },
    get paginationContext() {
      return layout.paginationContext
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
    get docInfo() {
      return panels.docInfo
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
    get footnotesArea() {
      return panels.footnotesArea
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
    sectionEnds: hf.sectionEnds,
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
    hfImagesOf,
    commitHfAt,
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
    notesInOrder: layout.notesInOrder,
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
    get revisionsElsewhere() {
      return life.revisionsElsewhere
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
    onDocMouseDown: events.onDocMouseDown,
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
  }
  // both parts keep their live getters: copy their property descriptors, not their values
  return Object.defineProperties(own, {
    ...Object.getOwnPropertyDescriptors(documentStateAccess(st)),
    ...Object.getOwnPropertyDescriptors(view),
  }) as typeof own & DocumentStateAccess & DocumentView
}
export type DocumentController = ReturnType<typeof createDocumentController>
