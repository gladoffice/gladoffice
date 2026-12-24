// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type {
  CustomNumberingLevel,
  SectionSettings,
  ThemeFonts,
  ThemeColors,
  SourceInfo,
  HeaderFooter,
} from '@gladoffice/docx-engine'
import { addReferenceSource } from '@gladoffice/docs-core/editor/references'
import type { ListDialogKind } from './list-dialog-model'
import type { TableDialogKind, TablePropertiesTab } from './table-dialog-values'
import { editableOrToast, ensureCaretInTable } from '@gladoffice/docs-core/editor/table-ops'
import type { HfAction } from './header-footer-ui'
import {
  deleteCommentAtCaret as deleteCommentAtCaretImpl,
  deleteAllComments as deleteAllCommentsImpl,
  gotoComment as gotoCommentImpl,
} from './review-actions'
import {
  type RevisionDisplayMode,
  revisionHiddenIn,
} from '@gladoffice/docs-core/editor/revision-view'
import { nextRevision, selectRevision } from '@gladoffice/docs-core/editor/revisions'
import type { DocumentSections } from './document-sections.svelte'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentFile } from './document-file.svelte'
import type { DocumentStylesAgent } from './document-styles-agent.svelte'
import type { DocumentState } from './document-state.svelte'
import type { DocumentActions } from './document-actions.svelte'
import type { DocumentLayout } from './document-layout.svelte'
import type { DocumentHf } from './document-hf.svelte'
import type { DocumentEvents } from './document-events.svelte'

/**
 * The ribbon's actions and closing the comments panel (document-controller.svelte.ts).
 */
export function createDocumentRibbonActions(
  sect: DocumentSections,
  panels: DocumentPanels,
  ed: DocumentEditor,
  file: DocumentFile,
  agent: DocumentStylesAgent,
  st: DocumentState,
  actions: DocumentActions,
  layout: DocumentLayout,
  hf: DocumentHf,
  events: DocumentEvents,
) {
  const { setListRecentsEpoch, setListDialog } = sect
  const {
    setShowParaDialog,
    setShowAutoCorrect,
    setTableDialog,
    setWatermark,
    setWatermarkDirty,
    setWatermarkStyle,
    setWatermarkPicture,
    setThemeFonts,
    setThemeFontsDirty,
    setThemeColors,
    setThemeColorsDirty,
    setInkTool,
    setInkPen,
    setInkHighlighter,
    setShowZoomDialog,
    setShowComments,
    setTrackChanges,
    markupPickedRef,
    setRevisionDisplay,
    revisionDisplayRef,
  } = panels
  const { editor } = ed
  const { openFile, save } = file
  const { launchAgent, withStoreUndo, ribbonStylesRef } = agent
  const {
    setSections,
    setSection,
    setSectionDirty,
    setSectionsDirty,
    setStatus,
    t,
    setMirrorMargins,
    setMirrorMarginsDirty,
    setPageColor,
    setPageColorDirty,
    setZoom,
    setShowMarks,
    setShowRuler,
    setShowNav,
    setLargeDocSpellOff,
    setSpellcheck,
    protectionActions,
    setShowProtectDialog,
    setViewMode,
    setShowGrid,
    setSplitView,
    setShowPagePreview,
  } = st
  const {
    clearInks,
    startNewComment,
    reviewCtxRef,
    handleRevision,
    compareWithFile,
    cancelNewComment,
  } = actions
  const { commitHfAt } = hf
  const { onHfAction, openHfEditor } = events
  const ribbonActions = $derived({
    allocateNumId: (kind: 'bullet' | 'ordered') => sect.allocateListNumId(kind),
    createListDef: (levels: CustomNumberingLevel[]) => {
      setListRecentsEpoch((n) => n + 1)
      return sect.createCustomListDef(levels)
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
        panels.tableDialogOptions = { initialTab, returnFocus }
        setTableDialog(kind)
      }
    },
    onToggleTableGridlines: panels.toggleTableGridlines,
    onOpen: () => void openFile(),
    onSave: () => void save(false),
    onSaveAs: () => void save(true),
    onSection: (next: SectionSettings) =>
      withStoreUndo(() => {
        // layout applies to the cursor's section; the final section's sectPr goes through SaveOptions.section (also drives canvas geometry)
        setSections((prev) =>
          prev.map((s, i) => (i === st.activeSection ? { ...s, settings: next } : s)),
        )
        if (st.sections.length <= 1 || st.activeSection === st.sections.length - 1) {
          setSection(next)
          setSectionDirty(true)
        } else {
          setSectionsDirty((d) => (d.includes(st.activeSection) ? d : [...d, st.activeSection]))
          setStatus(t('appSectionSettingsApplied', { n: st.activeSection + 1 }))
        }
      }),
    onPaperSizeAll: (
      portraitW: number,
      portraitH: number,
      orientation: SectionSettings['orientation'],
    ) => {
      const sized = (s: SectionSettings): SectionSettings =>
        orientation === 'landscape'
          ? { ...s, orientation, pageWidth: portraitH, pageHeight: portraitW }
          : { ...s, orientation, pageWidth: portraitW, pageHeight: portraitH }
      withStoreUndo(() => {
        setSections((prev) => prev.map((s) => ({ ...s, settings: sized(s.settings) })))
        if (st.section) {
          setSection(sized(st.section))
          setSectionDirty(true)
        }
        const earlier = st.sections.slice(0, -1).map((_, i) => i)
        if (earlier.length > 0) setSectionsDirty((d) => [...new Set([...d, ...earlier])])
      })
    },
    onMirrorMargins: (on: boolean) => {
      if (on === st.mirrorMargins) return
      withStoreUndo(() => {
        setMirrorMargins(on)
        setMirrorMarginsDirty(true)
      })
    },
    onInsertSectionBreak: (type: 'nextPage' | 'continuous' | 'evenPage' | 'oddPage') =>
      withStoreUndo(() => sect.insertSectionBreak(type)),
    onPageColor: (next: string | null) =>
      withStoreUndo(() => {
        setPageColor(next)
        setPageColorDirty(true)
      }),
    onWatermark: (next: string | null) => {
      withStoreUndo(() => {
        setWatermark(next)
        setWatermarkDirty(true)
        setWatermarkStyle(null)
        setWatermarkPicture(null)
      })
      setStatus(next ? t('appWatermarkSet', { text: next }) : t('appWatermarkRemoved'))
    },
    onThemeFonts: (fonts: ThemeFonts) => {
      withStoreUndo(() => {
        setThemeFonts(fonts)
        setThemeFontsDirty(true)
      })
      setStatus(t('appThemeFontsChanged'))
    },
    onThemeColors: (colors: ThemeColors) => {
      withStoreUndo(() => {
        setThemeColors(colors)
        setThemeColorsDirty(true)
      })
      setStatus(t('appThemeColorsApplied', { name: colors.name ?? '' }))
    },
    onTheme: (fonts: ThemeFonts, colors: ThemeColors) => {
      withStoreUndo(() => {
        setThemeFonts(fonts)
        setThemeFontsDirty(true)
        setThemeColors(colors)
        setThemeColorsDirty(true)
      })
      setStatus(t('appThemeColorsApplied', { name: colors.name ?? '' }))
    },
    // Themes › Import DESIGN.md… (docs/spec/stylepick.md 8.1): colours, fonts and heading
    // sizes as one undo step, saved in the theme part like a built-in theme
    onImportDesignMd: (markdown: string) => {
      void (async () => {
        const { designMdDocTheme, noTokens } = await import('./designmd-theme')
        let theme: Awaited<ReturnType<typeof designMdDocTheme>>
        try {
          theme = await designMdDocTheme(markdown, panels.themeFonts, ribbonStylesRef.current)
        } catch (error) {
          setStatus(noTokens(error) ? t('designMdNoTokens') : String(error))
          return
        }
        withStoreUndo(() => {
          setThemeFonts(theme.fonts)
          setThemeFontsDirty(true)
          setThemeColors(theme.colors)
          setThemeColorsDirty(true)
          for (const up of theme.styles) agent.upsertStyleDef(up)
        })
        const missing = theme.missing.map((m) =>
          t('designMdFontMissing', { family: m.family, current: m.kept }),
        )
        setStatus([t('designMdApplied', { name: theme.name }), ...missing].join(' · '))
      })()
    },
    onInkTool: setInkTool,
    onInkPen: setInkPen,
    onInkHighlighter: setInkHighlighter,
    onInkClearAll: clearInks,
    onInsertNote: actions.insertNote,
    onAlert: (message: string) => setStatus(message),
    onAddSource: (source: SourceInfo) => {
      withStoreUndo(() => addReferenceSource(file.fileCtxRef.current, source))
      setStatus(t('appSourceAdded', { title: source.title }))
    },
    headingPages: layout.headingPages,
    onZoom: setZoom,
    onZoomFit: layout.zoomFit,
    onZoomDialog: () => setShowZoomDialog(true),
    onDarkPage: st.updateDarkPage,
    // Word's Editor / Translate start working as soon as they're clicked
    onAiPreset: (presetId: string) => {
      launchAgent('send-preset', { presetId })
    },
    onHeader: (next: HeaderFooter) => commitHfAt(0, 'header', st.headerAreaView, next),
    onPageNumFormat: sect.openPgNumModal,
    onInsertField: sect.insertField,
    onFooter: (next: HeaderFooter) =>
      commitHfAt(hf.lastSectionIdx, 'footer', st.footerAreaView, next),
    onHfAction: (action: HfAction) => onHfAction(action),
    onHfEdit: (kind: 'header' | 'footer') => openHfEditor(kind),
    onShowMarks: setShowMarks,
    onShowRuler: setShowRuler,
    onShowNav: setShowNav,
    onShowComments: () => setShowComments(true),
    onNewComment: startNewComment,
    onDeleteComment: () => withStoreUndo(() => deleteCommentAtCaretImpl(reviewCtxRef.current)),
    onDeleteAllComments: (resolvedOnly: boolean) =>
      withStoreUndo(() => deleteAllCommentsImpl(reviewCtxRef.current, resolvedOnly)),
    onGotoComment: (dir: 1 | -1) => gotoCommentImpl(reviewCtxRef.current, dir),
    onTrackChanges: setTrackChanges,
    onSpellcheck: (on: boolean) => {
      if (st.largeDocSpellOff) setLargeDocSpellOff(false)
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
    onReadMode: st.setReadMode,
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

  return {
    get ribbonActions() {
      return ribbonActions
    },
    get closeCommentsPanel() {
      return closeCommentsPanel
    },
  }
}
