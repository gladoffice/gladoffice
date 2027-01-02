// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { untrack } from 'svelte'
import { documentTextForWordCount } from '@gladoffice/docs-core/word-count'
import { asianCharCount, countWords, nonAsianWordCount } from '@gladoffice/tools-core/word-count'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import { AI_REWRITE_ACK_KEY } from '../web-svelte/review-props'
import {
  type DocumentSaveSnapshot,
  type DocumentSaveReceipt,
  type DocumentDraftSnapshot,
  captureDocumentSaveSnapshot,
  documentSaveSnapshotsEqual,
} from './document-save-snapshot'
import { type FileActionContext, loadFile as loadFileImpl } from './file-actions'
import { closeHistory } from '@tiptap/pm/history'
import { isDocDirty } from './doc-dirty'
import { hasOpenText } from '@gladoffice/docs-core/editor/active-editor'
import { isContentHeld, waitForFullContent } from '@gladoffice/docs-core/phased-content'
import { cachedByDoc } from './doc-cache'
import { revisionCount } from '@gladoffice/docs-core/editor/revisions'
import { changesElsewhere } from '@gladoffice/docs-core/editor/changes-elsewhere'
import { platform, type OfficeFile } from '@gladoffice/platform'
import type { ParsedDocFull } from '@gladoffice/docx-engine'
import type { JSONContent } from '@tiptap/core'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentState } from './document-state.svelte'
import { saveError } from './save-error'
import { finishLayoutForSave } from './pagination-schedule'
import { startRecoveryBuild } from './recovery-stop'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentFile } from './document-file.svelte'
import type { DocumentStylesAgent } from './document-styles-agent.svelte'
import type { DocumentControllerOptions } from './document-controller.svelte'

/** what this part reads from parts of the controller created after it, read on use */
interface DocumentLifecycleLate {
  readonly launchAgent: DocumentStylesAgent['launchAgent']
}

const WORD_COUNT_THROTTLE_MS = 400
const wordCountOfDoc = cachedByDoc((d) => countWords(documentTextForWordCount(d)))
const revisionCountOfDoc = cachedByDoc(revisionCount)

/**
 * Word and revision counts, statistics and proofreading, the saved baseline, save receipts,
 * opening, serialising and adopting a saved file (document-controller.svelte.ts).
 */
export function createDocumentLifecycle(
  options: DocumentControllerOptions,
  ed: DocumentEditor,
  st: DocumentState,
  panels: DocumentPanels,
  file: DocumentFile,
  late: DocumentLifecycleLate,
) {
  const { editor } = ed
  const { t, host, bootHandledRef, protectionActions, setDoc } = st
  const { setStats, dirtyRef, forceRender } = panels
  const { fileCtxRef } = file
  let wordCount = $state.raw(0)
  const setWordCount = (
    value: typeof wordCount | ((previous: typeof wordCount) => typeof wordCount),
  ): void => {
    wordCount =
      typeof value === 'function'
        ? (value as (previous: typeof wordCount) => typeof wordCount)(wordCount)
        : value
  }

  const parsed = $derived(st.doc?.parsed)
  const revisionsElsewhere = $derived(parsed ? changesElsewhere(parsed) : [])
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
    void [editor, st.doc, st.docLoading]
    return untrack(() => {
      if (!editor) return
      let timer = 0
      const refresh = () => {
        timer = 0
        setWordCount(wordCountOfDoc(editor.state.doc))
        setRevisionCount(st.doc ? revisionCountOfDoc(editor.state.doc) : 0)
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
    void [editor, st.zoom, st.pageInfo.total]
    return () => {
      if (!editor) return
      const text = documentTextForWordCount(editor.state.doc)
      const pm = options.root()?.querySelector('.ProseMirror')
      const zoomFactor = st.zoom / 100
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
        pages: st.pageInfo.total,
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
    return async () => {
      if (
        st.disposed ||
        options.active?.() === false ||
        !st.doc ||
        st.readMode ||
        file.isProtected ||
        !editor.isEditable ||
        !options.aiAvailable?.()
      )
        return
      if (
        readLocalPref(AI_REWRITE_ACK_KEY) !== '1' &&
        !(await platform.dialogs.confirm(t('ribbonAiRewriteConfirm')))
      )
        return
      writeLocalPref(AI_REWRITE_ACK_KEY, '1')
      late.launchAgent('send-preset', { presetId: 'docs.proofread' })
    }
  })

  let acknowledgedSave = $state.raw<DocumentSaveSnapshot | null>(null)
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
    const sub = panels.activeDraft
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
    if (st.disposed || editor.isDestroyed || !st.doc) return null
    editor.view.dispatch(closeHistory(editor.state.tr))
    return issueSaveReceipt(snapshotFor(fileCtxRef.current))
  }
  const hasUnsavedChanges = $derived.by(() => {
    void panels.editorEpoch
    if (isContentHeld(editor.view) || hasOpenText()) return true
    const context = fileCtxRef.current
    return acknowledgedSave && acknowledgedSave.owner === context.doc?.parsed
      ? !documentSaveSnapshotsEqual(acknowledgedSave, snapshotFor(context))
      : isDocDirty(context)
  })
  /** The opened document is the clean baseline: undoing back to it is clean again. */
  function adoptCleanBaseline() {
    dirtyRef.current = false
    acknowledgedSave = snapshotFor(fileCtxRef.current)
    forceRender()
    host.onDirty(false)
  }
  async function adoptOpenedBaseline() {
    const opened = st.doc?.parsed
    await waitForFullContent(editor.view)
    if (
      !st.disposed &&
      !editor.isDestroyed &&
      opened &&
      st.doc?.parsed === opened &&
      !isDocDirty(fileCtxRef.current)
    )
      adoptCleanBaseline()
  }
  async function initializeDocument(input: {
    file: Pick<OfficeFile, 'id' | 'name'>
    docxBytes: Uint8Array
    parsed: ParsedDocFull
    document?: JSONContent
    isCurrent?: () => boolean
  }): Promise<boolean> {
    const isCurrent = () => !st.disposed && !editor.isDestroyed && input.isCurrent?.() !== false
    if (!isCurrent()) return false
    bootHandledRef.current = true
    const generation = ++st.preparedGeneration
    st.preparedLoading = true
    editor.setEditable(false)
    try {
      protectionActions.invalidate()
      const outcome = await loadFileImpl(
        fileCtxRef.current,
        {
          path: input.file.id,
          name: input.file.name,
          hash: input.file.id,
          bytes: input.docxBytes,
        },
        { parsed: input.parsed, isCurrent },
      )
      if (outcome !== 'ok' || !isCurrent() || st.doc?.parsed !== input.parsed) return false
      await waitForFullContent(editor.view)
      if (!isCurrent() || st.doc?.parsed !== input.parsed) return false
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
      adoptCleanBaseline()
      return true
    } finally {
      if (generation === st.preparedGeneration) {
        st.preparedLoading = false
        if (!st.disposed && !editor.isDestroyed)
          editor.setEditable(!st.readMode && !file.isProtected)
      }
    }
  }
  /**
   * `embedFonts: false`: the bytes before the fonts are embedded (the font list's input);
   * `recovery`: the recovery copy, which the field guard never refuses;
   * `dropControls`: nor a cell that loses its content control, only for a copy kept as recovery
   */
  async function serializeDocument(options?: {
    embedFonts?: boolean
    left?: string[]
    recovery?: boolean
    dropControls?: boolean
    /** called in the same step as the document is read, for the shell's revision */
    onSnapshot?: () => void
  }) {
    if (st.disposed || editor.isDestroyed) throw new Error(t('appDocsClosed'))
    const signal = options?.recovery ? startRecoveryBuild() : undefined
    const saving = import('./doc-bytes')
    await waitForFullContent(editor.view)
    window.dispatchEvent(new Event('ai-docs-commit-tables'))
    const current = fileCtxRef.current
    if (current.settleFontSettings) await current.settleFontSettings()
    // awaited before the snapshot, which must be taken in the step that reads the document
    const { buildDocBytes } = await saving
    const pending = finishLayoutForSave(editor, options?.recovery)
    if (pending) await pending
    const context = fileCtxRef.current
    if (st.disposed || editor.isDestroyed || !context.doc) throw new Error(t('appDocsClosed'))
    // typing in a text box during those waits is committed in the step that reads the
    // document: otherwise the snapshot holds it and the bytes do not (shell.md, Save state)
    window.dispatchEvent(new Event('ai-docs-commit-tables'))
    editor.view.dispatch(closeHistory(editor.state.tr))
    const snapshot = snapshotFor(context)
    options?.onSnapshot?.()
    // a save that would lose a field says why, translated
    const bytes = await buildDocBytes(
      { ...context, settleFontSettings: undefined },
      { ...options, signal },
    ).catch((error: unknown) => {
      throw saveError(error)
    })
    if (st.disposed || editor.isDestroyed || st.doc?.parsed !== snapshot.owner)
      throw new Error(t('appDocsChangedWhileSaving'))
    if (!bytes) throw new Error(t('appDocsSaveNotReady'))
    return { bytes, name: context.doc.fileName, receipt: issueSaveReceipt(snapshot) }
  }
  function adoptSavedFile(
    file: Pick<OfficeFile, 'id' | 'name' | 'bytes'>,
    result: { clean?: boolean; receipt: DocumentSaveReceipt },
  ): boolean {
    if (st.disposed || editor.isDestroyed || !st.doc) return false
    const record = receipts.get(result.receipt)
    if (
      !record ||
      record.snapshot.owner !== st.doc.parsed ||
      record.sequence <= acknowledgedSequence
    )
      return false
    const { snapshot, sequence } = record
    acknowledgedSequence = sequence
    receipts.delete(result.receipt)
    // Acknowledgment never replaces the editor content or its undo history.
    // Accumulated patches still apply to the original parsed archive on the next save.
    acknowledgedSave = snapshot
    if (st.doc.fileName !== file.name || st.doc.filePath !== file.id || st.doc.hash !== file.id)
      setDoc({ ...st.doc, fileName: file.name, filePath: file.id, hash: file.id })
    if (
      result.clean !== false &&
      documentSaveSnapshotsEqual(snapshot, snapshotFor(fileCtxRef.current))
    )
      dirtyRef.current = false
    forceRender()
    host.onDirty(hasUnsavedChanges)
    return true
  }

  $effect(() => host.onDirty(hasUnsavedChanges))

  return {
    get wordCount() {
      return wordCount
    },
    get revisionCount() {
      return revisionCount
    },
    get revisionsElsewhere() {
      return revisionsElsewhere
    },
    get openStats() {
      return openStats
    },
    get runAiProofread() {
      return runAiProofread
    },
    captureSaveReceipt,
    get hasUnsavedChanges() {
      return hasUnsavedChanges
    },
    adoptOpenedBaseline,
    initializeDocument,
    serializeDocument,
    adoptSavedFile,
  }
}
