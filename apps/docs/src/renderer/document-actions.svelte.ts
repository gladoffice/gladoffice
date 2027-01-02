// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  exportHtml as exportHtmlImpl,
  runUserExport,
  exportEpub as exportEpubImpl,
  printDoc as printDocImpl,
  exportPdf as exportPdfImpl,
} from './file-actions'
import { createDocumentCommands } from './document-commands'
import { documentProperties } from './document-properties.svelte'
import { mailMergeDialog } from './mail-merge-dialog.svelte'
import { htmlExportDialog } from './html-export-dialog.svelte'
import { confirmReplacedFonts } from '../web/font-embedding'
import type { FontEmbedScope } from '@gladoffice/platform/font-embed'
import { stepDocsZoom } from './wheel-zoom'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { stepHangingIndent } from '@gladoffice/docs-core/editor/indent'
import { untrack } from 'svelte'
import {
  type NotePrompt,
  type ReviewContext,
  submitNote as submitNoteImpl,
  deleteNote as deleteNoteImpl,
  cancelNewComment as cancelNewCommentImpl,
  startNewComment as startNewCommentImpl,
  submitNewComment as submitNewCommentImpl,
  replyToComment as replyToCommentImpl,
  editComment as editCommentImpl,
  resolveComment as resolveCommentImpl,
  deleteComment as deleteCommentImpl,
  addInk as addInkImpl,
  removeInks as removeInksImpl,
  clearInks as clearInksImpl,
  compareWithFile as compareWithFileImpl,
} from './review-actions'
import { resolvedCommentsPluginKey } from '@gladoffice/docs-core/editor/extensions'
import type { InkAnnotation } from '@gladoffice/docs-core/editor/ink'
import type { DocumentFile } from './document-file.svelte'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentState } from './document-state.svelte'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentControllerOptions, StoreUndo } from './document-controller.svelte'

/**
 * Export, print, notes, comments, ink and compare actions over the file and review contexts
 * (document-controller.svelte.ts).
 */
export function createDocumentActions(
  options: DocumentControllerOptions,
  file: DocumentFile,
  panels: DocumentPanels,
  st: DocumentState,
  ed: DocumentEditor,
  late: StoreUndo,
) {
  const { fileCtxRef, pendingMixedExportRef, setShowPrintDialog, printAutoOpenedPreviewRef } = file
  const {
    setShowPreferences,
    setShowShortcuts,
    dirtyRef,
    setFootnotes,
    setEndnotes,
    setNotesDirty,
    commentsLiveRef,
    setCommentsDirty,
    setCommentComposing,
    setShowComments,
    setCommentFocus,
    setInkAnnotations,
    setInksDirty,
    setCompareResult,
  } = panels
  const { setZoom, ownsKeyboardEvent, setStatus, t, setShowPagePreview, host } = st
  const { editor } = ed
  const exportHtml = (format: 'single' | 'folder' = 'single', fontScope?: FontEmbedScope) =>
    exportHtmlImpl(fileCtxRef.current, undefined, format, fontScope)
  /** the user's exports name the fonts that will be replaced first (font-embedding.md, 10) */
  const fontsAgreed = (format: string) => confirmReplacedFonts(t, format)
  /** File › Export › HTML asks How much of each font first (font-embedding.md, 7) */
  const askHtmlExport = async (format: 'single' | 'folder') => {
    if (!(await fontsAgreed('html'))) return
    htmlExportDialog.request = { run: (scope) => void exportHtml(format, scope) }
  }

  /** the user's PDF and page-image exports: busy at once, a second request joins */
  const exportPdfForUser = async () =>
    (await fontsAgreed('pdf')) && runUserExport(fileCtxRef.current, 'pdf')
  const exportImages = async () =>
    (await fontsAgreed('images')) && runUserExport(fileCtxRef.current, 'images')

  const exportEpub = async () => (await fontsAgreed('epub')) && exportEpubImpl(fileCtxRef.current)

  const printDoc = () => printDocImpl(fileCtxRef.current)

  const documentCommands = $derived.by(() => {
    void [exportHtml, printDoc, exportPdfForUser, exportImages, exportEpub]
    return (() =>
      createDocumentCommands({
        hasDocument: () => !!fileCtxRef.current.doc,
        print: printDoc,
        exportPdf: exportPdfForUser,
        exportImages,
        exportHtml: async (format) => askHtmlExport(format ?? 'single'),
        exportEpub: () => exportEpub(),
        mailMerge: () => (mailMergeDialog.open = true),
        documentProperties: () => (documentProperties.open = true),
        preferences: () => setShowPreferences(true),
        shortcuts: () => setShowShortcuts(true),
        zoom: (direction) =>
          setZoom((value) => (direction === 0 ? 100 : stepDocsZoom(value, direction))),
        canIndent: () => !!fileCtxRef.current.editor?.isEditable && !getActiveSubEditor(),
        hangingIndent: (direction) => {
          const target = fileCtxRef.current.editor
          if (target) return stepHangingIndent(target, direction)
        },
        insertEquation: () => panels.setShowEquationModal(true),
        canInsertEquation: () => !!fileCtxRef.current.editor?.isEditable,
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
    void [st.showPagePreview, file.pendingExportTick]
    return untrack(() => {
      const pending = pendingMixedExportRef.current
      if (pending === false) return
      if (!st.showPagePreview) {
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
        // Polled often: a fixed 1.2 s wait was a tenth of a long document's export.
        // The preview loads on first use (editors.md, Docs, First open): only a preview
        // that was there and has gone means the user closed it.
        let previewSeen = false
        for (let i = 0; i < 400 && !options.root()?.querySelector('.pv-page'); i++) {
          await new Promise((r) => window.setTimeout(r, 50))
          if (pendingMixedExportRef.current !== pending) return
          if (options.root()?.querySelector('.pagination-preview')) previewSeen = true
          else if (previewSeen) {
            if (!claim()) return
            pending.resolve(false)
            setStatus(t('appExportPdfCanceled'))
            return
          }
        }
        if (!claim()) return
        if (!options.root()?.querySelector('.pv-page')) {
          pending.resolve(false)
          setStatus(t('appExportPdfFailed', { error: t('appExportNoPages') }))
          return
        }
        void exportPdfImpl(
          fileCtxRef.current,
          pending.take,
          pending.onPage,
          pending.kind,
          pending.bookmarks,
        ).then(pending.resolve, () => pending.resolve(false))
      }, 0)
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
        pickComparisonFile: () => host.pickComparisonFile(),
        editor,
        // read when asked for: Accept All replaces it
        get doc() {
          return st.doc
        },
        settledElsewhere: async (mode) => {
          const { asOneStep, settleElsewhere } = await import('./settle-elsewhere')
          return asOneStep(
            () => fileCtxRef.current,
            (draft) => settleElsewhere(draft, mode),
          )
        },
        dirtyRef,
        setStatus,
        notePrompt,
        setNotePrompt,
        footnotes: panels.footnotes,
        endnotes: panels.endnotes,
        setFootnotes,
        setEndnotes,
        setNotesDirty,
        // a getter into the live mirror, not a render-time reference: AI tool
        // calls run several review actions between renders, and each one must
        // see the previous write (setComments replaces the array)
        get comments() {
          return commentsLiveRef.current
        },
        setComments: panels.setComments,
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

  // the body of a note or comment comes and goes in the undo step of its mark
  const submitNote = (text: string) =>
    late.withStoreUndo(() => submitNoteImpl(reviewCtxRef.current, text))

  const deleteNote = (kind: 'footnote' | 'endnote', id: string) =>
    late.withStoreUndo(() => deleteNoteImpl(reviewCtxRef.current, kind, id))

  $effect(() => {
    void [editor, panels.comments]
    return untrack(() => {
      if (!editor) return
      const done = new Set(panels.comments.filter((c) => c.done).map((c) => c.id))
      editor.view.dispatch(editor.state.tr.setMeta(resolvedCommentsPluginKey, done))
    })
  })

  const cancelNewComment = () => cancelNewCommentImpl(reviewCtxRef.current)

  const startNewComment = () => startNewCommentImpl(reviewCtxRef.current)

  const submitNewComment = (text: string) =>
    late.withStoreUndo(() => submitNewCommentImpl(reviewCtxRef.current, text))

  const replyToComment = (parentId: string, text: string) =>
    late.withStoreUndo(() => replyToCommentImpl(reviewCtxRef.current, parentId, text))

  const editComment = (id: string, text: string) =>
    late.withStoreUndo(() => editCommentImpl(reviewCtxRef.current, id, text))

  const resolveComment = (id: string, done: boolean) =>
    late.withStoreUndo(() => resolveCommentImpl(reviewCtxRef.current, id, done))

  const deleteComment = (id: string) =>
    late.withStoreUndo(() => deleteCommentImpl(reviewCtxRef.current, id))

  const addInk = (annotation: InkAnnotation) =>
    late.withStoreUndo(() => addInkImpl(reviewCtxRef.current, annotation))

  const removeInks = (ids: string[]) =>
    late.withStoreUndo(() => removeInksImpl(reviewCtxRef.current, ids))

  const clearInks = () => late.withStoreUndo(() => clearInksImpl(reviewCtxRef.current))

  const compareWithFile = () => compareWithFileImpl(reviewCtxRef.current)

  return {
    exportHtml,
    exportPdfForUser,
    get documentCommands() {
      return documentCommands
    },
    get closePrintDialog() {
      return closePrintDialog
    },
    get notePrompt() {
      return notePrompt
    },
    setNotePrompt,
    reviewCtxRef,
    get insertNote() {
      return insertNote
    },
    get editNote() {
      return editNote
    },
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
    clearInks,
    compareWithFile,
  }
}

export type DocumentActions = ReturnType<typeof createDocumentActions>
