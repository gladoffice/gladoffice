// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { untrack } from 'svelte'
import type { TrackChangesStorage } from '@gladoffice/docs-core/editor/revisions'
import { forgetCopy } from '@gladoffice/docs-core/editor/math-clipboard'
import { textHasCjk } from '@gladoffice/docs-core/line-metrics'
import { scriptFontHtml } from '@gladoffice/docs-core/editor/script-fonts'
import {
  type PendingPdfExport,
  type FileActionContext,
  loadFile as loadFileImpl,
  newFile as newFileImpl,
} from './file-actions'
import { showSource } from './file-load'
import { initialMarkupMode } from '@gladoffice/docs-core/editor/revision-view'
import type { DocsOpenFile } from '../web/host'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentState } from './document-state.svelte'

/** what this part reads from parts of the controller created after it, read on use */
interface DocumentFileLate {
  readonly adoptOpenedBaseline: () => Promise<void>
}

/**
 * Protection, the file action context the file, export and print actions read, loading and
 * resetting a file (document-controller.svelte.ts).
 */
export function createDocumentFile(
  panels: DocumentPanels,
  ed: DocumentEditor,
  st: DocumentState,
  late: DocumentFileLate,
) {
  const {
    setTrackChanges,
    setLiveDocCjk,
    dirtyRef,
    setDocCss,
    setStyleUpserts,
    setDefaultFonts,
    fontSettingsVersionRef,
    fontSettingsPendingRef,
    setCommentsDirty,
    deletedComments,
    deletedNotes,
    setShowComments,
    setCommentComposing,
    setWatermark,
    setWatermarkDirty,
    setWatermarkStyle,
    setWatermarkPicture,
    setInkAnnotations,
    setInksDirty,
    setInkTool,
    setFootnotes,
    setEndnotes,
    setNotesDirty,
    setSources,
    setSourcesDirty,
    setThemeFonts,
    setThemeFontsDirty,
    setThemeColors,
    setThemeColorsDirty,
    setProtection,
    setProtectionDirty,
    setWriteProtection,
    setWriteProtectionDirty,
    setRemovePersonalInfo,
    setRemovePersonalInfoDirty,
    setModifyUnlocked,
    setRevisionDisplay,
    markupPickedRef,
    setCompareResult,
  } = panels
  const { editor } = ed
  const {
    ownsKeyboardEvent,
    host,
    protectionActions,
    setSplitHtml,
    setStatus,
    setExportBusy,
    setDoc,
    setAiPanelKey,
    setDocLoading,
    setLargeDocSpellOff,
    setShowPagePreview,
    setSection,
    setSections,
    setSectionDirty,
    setSectionsDirty,
    setTrailingStartType,
    setPageColor,
    setPageColorDirty,
    setHeader,
    setHeaderDirty,
    setFooter,
    setFooterDirty,
    setHfVariants,
    setHfVariantsDirty,
    setSectionHfEdits,
    setHfLinks,
    setTitlePg,
    setTitlePgDirty,
    setEvenOddHf,
    setEvenOddHfDirty,
    setMirrorMargins,
    setMirrorMarginsDirty,
    setPgNumEdit,
    setPgNumDirtySections,
    setPendingNumbering,
    setModifyPwdPrompt,
    bootHandledRef,
    t,
  } = st
  const editRestriction = $derived(panels.protection?.enforced ? panels.protection.edit : null)

  const writeLocked = $derived(!!panels.writeProtection?.hash && !panels.modifyUnlocked)

  const isProtected = $derived(
    writeLocked ||
      editRestriction === 'readOnly' ||
      editRestriction === 'forms' ||
      editRestriction === 'comments',
  )

  const commentsAllowed = $derived(!writeLocked && editRestriction === 'comments')

  const trackChangesForced = $derived(!writeLocked && editRestriction === 'trackedChanges')

  $effect(() => {
    void [trackChangesForced, panels.trackChanges]
    return untrack(() => {
      if (trackChangesForced && !panels.trackChanges) setTrackChanges(true)
    })
  })

  $effect(() => {
    void [editor, st.readMode, isProtected, st.setReadMode, st.preparedLoading]
    return untrack(() => {
      if (!editor) return
      editor.setEditable(!st.readMode && !isProtected && !st.preparedLoading)
      if (!st.readMode) return
      const onKey = (e: KeyboardEvent) => {
        if (!ownsKeyboardEvent(e)) return
        if (e.key === 'Escape') st.setReadMode(false)
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    })
  })

  $effect(() => {
    void [editor, panels.trackChanges]
    return untrack(() => {
      if (!editor) return
      const storage = editor.storage.trackChanges as TrackChangesStorage
      storage.enabled = panels.trackChanges
    })
  })

  $effect(() => {
    void [editor, writeLocked, editRestriction, st.readMode, st.docLoading]
    return untrack(() => {
      if (!editor) return
      editor.storage.checkboxToggle.formsFill =
        !writeLocked && editRestriction === 'forms' && !st.readMode && !st.docLoading
    })
  })

  $effect(() => {
    void [st.doc]
    return untrack(() => {
      if (st.doc) host.onTitle(st.doc.fileName)
    })
  })

  $effect(() => {
    void [protectionActions]
    return untrack(() => () => protectionActions.dispose())
  })

  $effect(() => {
    void [st.doc]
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
    void [st.splitView, editor]
    return untrack(() => {
      if (!st.splitView || !editor) return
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
        host,
        editor,
        doc: st.doc,
        dirtyRef,
        pendingMixedExportRef,
        bumpPendingExportTick: () => setPendingExportTick((n) => n + 1),
        printAutoOpenedPreviewRef,
        setShowPrintDialog,
        setStatus,
        setExportBusy,
        setDoc,
        source: st.doc?.sources?.indexOf(st.doc.parsed) ?? 0,
        setSource: (index) => showSource(fileCtxRef.current, index),
        setAiPanelKey,
        setDocCss,
        setDocLoading,
        setReadMode: st.setReadMode,
        setLargeDocSpellOff,
        setShowPagePreview,
        revisionDisplay: panels.revisionDisplay,
        setRevisionDisplay,
        section: st.section,
        sectionDirty: st.sectionDirty,
        sections: st.sections,
        sectionsDirty: st.sectionsDirty,
        trailingStartType: st.trailingStartType,
        setSection,
        setSections,
        setSectionDirty,
        setSectionsDirty,
        setTrailingStartType,
        pageColor: st.pageColor,
        pageColorDirty: st.pageColorDirty,
        setPageColor,
        setPageColorDirty,
        header: st.header,
        headerDirty: st.headerDirty,
        footer: st.footer,
        footerDirty: st.footerDirty,
        setHeader,
        setHeaderDirty,
        setFooter,
        setFooterDirty,
        hfVariants: st.hfVariants,
        hfVariantsDirty: st.hfVariantsDirty,
        setHfVariants,
        setHfVariantsDirty,
        sectionHfEdits: st.sectionHfEdits,
        setSectionHfEdits,
        hfLinks: st.hfLinks,
        setHfLinks,
        titlePg: st.titlePg,
        titlePgDirty: st.titlePgDirty,
        evenOddHf: st.evenOddHf,
        evenOddHfDirty: st.evenOddHfDirty,
        setTitlePg,
        setTitlePgDirty,
        setEvenOddHf,
        setEvenOddHfDirty,
        mirrorMargins: st.mirrorMargins,
        mirrorMarginsDirty: st.mirrorMarginsDirty,
        setMirrorMargins,
        setMirrorMarginsDirty,
        pgNumEdit: st.pgNumEdit,
        pgNumDirtySections: st.pgNumDirtySections,
        setPgNumEdit,
        setPgNumDirtySections,
        pendingNumbering: st.pendingNumbering,
        numberingDirty: st.numberingDirty,
        setPendingNumbering,
        styleUpserts: panels.styleUpserts,
        setStyleUpserts,
        defaultFonts: panels.defaultFonts,
        setDefaultFonts,
        fontSettingsVersionRef,
        settleFontSettings: async () => {
          await fontSettingsPendingRef.current?.catch(() => {})
          return fileCtxRef.current
        },
        comments: panels.comments,
        commentsDirty: panels.commentsDirty,
        setComments: panels.setComments,
        setCommentsDirty,
        forgetDeleted: () => {
          deletedComments.clear()
          deletedNotes.footnote.clear()
          deletedNotes.endnote.clear()
          forgetCopy(editor.view)
        },
        setShowComments,
        setCommentComposing,
        watermark: panels.watermark,
        watermarkDirty: panels.watermarkDirty,
        setWatermark,
        setWatermarkDirty,
        watermarkStyle: panels.watermarkStyle,
        setWatermarkStyle,
        watermarkPicture: panels.watermarkPicture,
        setWatermarkPicture,
        inkAnnotations: panels.inkAnnotations,
        inksDirty: panels.inksDirty,
        setInkAnnotations,
        setInksDirty,
        setInkTool,
        footnotes: panels.footnotes,
        endnotes: panels.endnotes,
        notesDirty: panels.notesDirty,
        setFootnotes,
        setEndnotes,
        setNotesDirty,
        sources: panels.sources,
        sourcesDirty: panels.sourcesDirty,
        setSources,
        setSourcesDirty,
        themeFonts: panels.themeFonts,
        themeFontsDirty: panels.themeFontsDirty,
        themeColors: panels.themeColors,
        themeColorsDirty: panels.themeColorsDirty,
        setThemeFonts,
        setThemeFontsDirty,
        setThemeColors,
        setThemeColorsDirty,
        setTrackChanges,
        protection: panels.protection,
        protectionDirty: panels.protectionDirty,
        setProtection,
        setProtectionDirty,
        writeProtection: panels.writeProtection,
        writeProtectionDirty: panels.writeProtectionDirty,
        setWriteProtection,
        setWriteProtectionDirty,
        removePersonalInfo: panels.removePersonalInfo,
        removePersonalInfoDirty: panels.removePersonalInfoDirty,
        setRemovePersonalInfo,
        setRemovePersonalInfoDirty,
        fontEmbedding: panels.fontEmbedding,
        setFontEmbedding: panels.setFontEmbedding,
        docInfo: panels.docInfo,
        setDocInfo: panels.setDocInfo,
        onWriteProtectionLoaded: (wp) => {
          protectionActions.invalidate()
          setModifyUnlocked(!wp?.hash)
          setModifyPwdPrompt(wp?.hash ? { requestKey: {}, value: '', errorKey: '' } : null)
        },
        onRevisionsLoaded: (has) =>
          setRevisionDisplay((prev) => initialMarkupMode(prev, markupPickedRef.current, has)),
        setCompareResult,
      }
    },
  }

  const loadFile = $derived.by(() => {
    void [protectionActions]
    return async (result: DocsOpenFile) => {
      bootHandledRef.current = true
      protectionActions.invalidate()
      // A host that takes the open's outcome shows a failure as a failed open: a blank
      // document in its place would be bound to the file and could save over it.
      const report = host.initialOpened?.bind(host)
      let failure: string | null = null
      let outcome: Awaited<ReturnType<typeof loadFileImpl>> = 'failed'
      try {
        outcome = await loadFileImpl(
          fileCtxRef.current,
          result,
          report
            ? {
                onFailed: (message) => {
                  failure = message
                },
              }
            : undefined,
        )
      } finally {
        if (report) {
          const failed = outcome === 'failed' || outcome === 'canceled'
          report(failed ? (failure ?? t('appDocsInvalidPackage')) : null)
        }
      }
      if (outcome === 'ok') await late.adoptOpenedBaseline()
      // without such a host, a failed open with no document yet (boot, or the open that
      // superseded the boot open) must land on blank instead of the "Opening…" screen
      if (!report && outcome === 'failed' && !fileCtxRef.current.doc)
        await newFileImpl(fileCtxRef.current)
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

  $effect(() => {
    void [editor]
    return untrack(() => {
      if (!editor) return
      // Settled after the current task: a prepared import (initializeDocument) that
      // started meanwhile wins over the initial or blank document.
      void Promise.resolve(host.initialFile)
        .then(async (initial) => {
          if (st.disposed || editor.isDestroyed || bootHandledRef.current) return
          bootHandledRef.current = true
          // A failed open (corrupt file etc.) is reported to the host, which fails the
          // tab's open; a host that does not take it gets a blank document — otherwise
          // the tab shows "Opening…" forever with only a status-bar line explaining why
          // (a GenOffice issue).
          const outcome = initial ? await loadFile(initial) : 'canceled'
          if (outcome === 'canceled' && !(initial && host.initialOpened)) await resetFile()
        })
        // Open failures also land on a blank document, or the tab stays at "Opening…" forever
        .catch(() => {
          if (st.disposed || editor.isDestroyed || bootHandledRef.current) return
          bootHandledRef.current = true
          void resetFile().catch(() => {})
        })
    })
  })

  /** The shell opens files in their own tabs. */
  const openFile = () => host.requestOpen()

  /** The shell saves by capturing the document through `serializeDocument`. */
  const save = (saveAs: boolean) => host.requestSave(saveAs)

  return {
    get isProtected() {
      return isProtected
    },
    get commentsAllowed() {
      return commentsAllowed
    },
    get trackChangesForced() {
      return trackChangesForced
    },
    pendingMixedExportRef,
    get pendingExportTick() {
      return pendingExportTick
    },
    get showPrintDialog() {
      return showPrintDialog
    },
    setShowPrintDialog,
    printAutoOpenedPreviewRef,
    fileCtxRef,
    get resetFile() {
      return resetFile
    },
    openFile,
    save,
  }
}

export type DocumentFile = ReturnType<typeof createDocumentFile>
