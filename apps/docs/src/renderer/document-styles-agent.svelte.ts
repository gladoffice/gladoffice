// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { ParsedDocFull, StyleInfo, StyleUpsert } from '@gladoffice/docx-engine'
import { untrack } from 'svelte'
import { docStyleCss } from './doc-style-css'
import { computeFormatState } from './components/ribbon-format-state'
import { EDIT_QUEUE_MAX } from '@gladoffice/docs-core/ai/edit-queue'
import { loadUntilThere } from '@gladoffice/docs-core/editor/load-until-there'
import {
  addQueueAnchor,
  removeQueueAnchors,
  clearQueueAnchors,
} from '@gladoffice/docs-core/editor/ai-queue-anchors'
import { createDocsAgentStores } from './ai/store-access'
import {
  storesChanged,
  installDocsStoreHistory,
  DocsStoreStep,
  type DocsStoreSnapshot,
} from './ai/document-stores'
import { closeHistory } from '@tiptap/pm/history'
import type { Transaction } from '@tiptap/pm/state'
import { currentDocGeneration } from './file-actions'
import { TRACK_IGNORE } from '@gladoffice/docs-core/editor/revisions'
import type { DocumentState } from './document-state.svelte'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentFile } from './document-file.svelte'
import type { DocumentActions } from './document-actions.svelte'
import type { DocumentControllerOptions } from './document-controller.svelte'

/**
 * Live styles for the ribbon and style definitions, the format state, the AI edit queue, agent
 * launching and the agent's stores (document-controller.svelte.ts).
 */
export function createDocumentStylesAgent(
  options: DocumentControllerOptions,
  st: DocumentState,
  panels: DocumentPanels,
  ed: DocumentEditor,
  file: DocumentFile,
  actions: DocumentActions,
) {
  const { setDocCss, editQueueRef, queueSeqRef, setEditQueue } = panels
  const { editor } = ed
  const { fileCtxRef } = file
  const { reviewCtxRef } = actions
  let liveStyles = $state.raw<{
    parsed: ParsedDocFull
    styles: Map<string, StyleInfo>
  } | null>(null)
  const setLiveStyles = (
    value:
      | {
          parsed: ParsedDocFull
          styles: Map<string, StyleInfo>
        }
      | null
      | ((
          previous: {
            parsed: ParsedDocFull
            styles: Map<string, StyleInfo>
          } | null,
        ) => {
          parsed: ParsedDocFull
          styles: Map<string, StyleInfo>
        } | null),
  ): void => {
    liveStyles =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                parsed: ParsedDocFull
                styles: Map<string, StyleInfo>
              } | null,
            ) => {
              parsed: ParsedDocFull
              styles: Map<string, StyleInfo>
            } | null
          )(liveStyles)
        : value
  }

  $effect(() => {
    void [st.doc, panels.styleUpserts, panels.defaultFonts, editor]
    return untrack(() => {
      const parsed = st.doc?.parsed
      const upserts = Object.values(panels.styleUpserts)
      if (!parsed || upserts.length === 0) {
        setLiveStyles(null)
        return
      }
      let cancelled = false
      loadUntilThere(
        () => import('./engine-on-use'),
        () => !cancelled,
      )
        .then((engine) => engine?.previewFontSettings(parsed, upserts, panels.defaultFonts))
        .then((r) => {
          // a document switch or a save re-parse while resolving: their open path already set fresh styles
          if (!r || cancelled || fileCtxRef.current.doc?.parsed !== parsed) return
          setLiveStyles({ parsed, styles: r.styles })
          editor.storage.listNumbering.styles = r.styles
          setDocCss(docStyleCss({ ...parsed, styles: r.styles }))
        })
        .catch(() => {})
      return () => {
        cancelled = true
      }
    })
  })

  const formatState = $derived.by(() => {
    void panels.editorEpoch
    return computeFormatState(
      editor,
      liveStyles?.parsed === st.doc?.parsed ? liveStyles?.styles : st.doc?.parsed.styles,
      st.doc?.parsed.docDefaults,
    )
  })

  const ribbonStyles = $derived.by(() => {
    void [st.doc, liveStyles]
    return (() =>
      st.doc
        ? liveStyles?.parsed === st.doc.parsed
          ? liveStyles.styles
          : new Map(st.doc.parsed.styles)
        : undefined)()
  })

  const ribbonStylesRef = {
    get current() {
      return ribbonStyles
    },
  }

  const getQueueItem = $derived.by(() => {
    void []
    return (qid: string) => editQueueRef.current.find((item) => item.qid === qid)
  })

  const queueAdd = (instruction: string): void => {
    const { from, to, empty } = editor.state.selection
    if (empty || editQueueRef.current.length >= EDIT_QUEUE_MAX) return
    const qid = `q${++queueSeqRef.current}`
    addQueueAnchor(editor, qid, from, to)
    const capturedText = editor.state.doc
      .textBetween(from, to, ' ', ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80)
    setEditQueue((queue) => [...queue, { qid, instruction, capturedText }])
  }

  const queueUpdate = (qid: string, instruction: string): void =>
    setEditQueue((queue) => queue.map((i) => (i.qid === qid ? { ...i, instruction } : i)))

  const queueRemove = (qid: string): void => {
    removeQueueAnchors(editor, [qid])
    setEditQueue((queue) => queue.filter((i) => i.qid !== qid))
  }

  const queueClear = (): void => {
    clearQueueAnchors(editor)
    setEditQueue([])
  }

  const queueConsume = (qids: string[]): void => {
    removeQueueAnchors(editor, qids)
    setEditQueue((queue) => queue.filter((i) => !qids.includes(i.qid)))
  }

  // The shell agent dock's launcher, registered by the mount (ai/mount-controller).
  type AgentLaunchIntent = 'compose' | 'send-preset' | 'send'
  type AgentLauncher = (
    intent: AgentLaunchIntent,
    extra?: { presetId?: string; instruction?: string },
  ) => boolean
  let agentLauncher: AgentLauncher | null = null
  const setAgentLauncher = (launcher: AgentLauncher | null): void => {
    agentLauncher = launcher
  }
  /** Explicit AI actions open the shell dock; nothing launches without a provider. */
  const launchAgent: AgentLauncher = (intent, extra) =>
    !!options.aiAvailable?.() && !!agentLauncher && agentLauncher(intent, extra)

  const askSendNow = (text: string): void => {
    launchAgent('send', { instruction: text })
  }

  const agentStores = createDocsAgentStores(
    () => fileCtxRef.current,
    () => reviewCtxRef.current,
    () => panels.delSectBreaks,
    () => ({ on: panels.trackChanges, forced: file.trackChangesForced }),
  )

  // The Styles dialog's definition upserts (Docs.svelte onUpsert).
  const styleUpsertsRef = {
    get current() {
      return panels.styleUpserts
    },
  }

  const upsertStyleDef = $derived.by(() => {
    void []
    return (up: StyleUpsert): string | null => {
      const ctx = fileCtxRef.current
      if (!ctx.doc) return 'no document is open'
      const prev = styleUpsertsRef.current[up.styleId]
      // a definition added on a style's first use is part of applying it, not a step of its own
      const known = prev || ribbonStylesRef.current?.has(up.styleId)
      const next = {
        ...styleUpsertsRef.current,
        [up.styleId]: prev
          ? {
              ...prev,
              ...up,
              pPr: up.pPr || prev.pPr ? { ...prev.pPr, ...up.pPr } : undefined,
              rPr: up.rPr || prev.rPr ? { ...prev.rPr, ...up.rPr } : undefined,
            }
          : up,
      }
      const change = () => ctx.setStyleUpserts(next)
      if (known) withStoreUndo(change)
      else change()
      return null
    }
  })

  // page layout and design are controller state: each change is also one undoable
  // editor step, the same store step AI edits use
  let recording = false
  /** the stores before a change that waits for its edit, and the document they are of */
  let waiting: { stores: DocsStoreSnapshot; of: number } | null = null
  const storesBefore = () => {
    const stores = waiting?.of === currentDocGeneration(editor) ? waiting.stores : null
    waiting = null
    return stores ?? agentStores.capture()
  }
  const record = (before: DocsStoreSnapshot, edit: Transaction | null) => {
    const patch = { before, after: agentStores.capture() }
    if (!storesChanged(patch)) return
    installDocsStoreHistory(editor, agentStores)
    const tr = editor.state.tr.step(new DocsStoreStep(patch)).setMeta(TRACK_IGNORE, true)
    // prosemirror-history puts an appended transaction in the event before it: a change
    // that also edited the body (a section break) is one undo step
    editor.view.dispatch(edit ? tr.setMeta('appendedTransaction', edit) : closeHistory(tr))
  }
  const withStoreUndo = (change: () => void) => {
    // inside another change: part of its step
    if (recording) return change()
    const before = storesBefore()
    const body = editor.state.doc
    // what the change writes in the text is one step with it, never with the typing before
    editor.view.dispatch(closeHistory(editor.state.tr))
    recording = true
    try {
      change()
    } finally {
      recording = false
    }
    if (!editor.isDestroyed) record(before, editor.state.doc === body ? null : editor.state.tr)
  }
  const withNextEdit = <T>(change: () => T): T => {
    if (!recording) waiting = { stores: storesBefore(), of: currentDocGeneration(editor) }
    return change()
  }
  editor.on('update', ({ transaction }) => {
    if (waiting && !recording) record(storesBefore(), transaction)
  })

  return {
    get formatState() {
      return formatState
    },
    get ribbonStyles() {
      return ribbonStyles
    },
    ribbonStylesRef,
    get getQueueItem() {
      return getQueueItem
    },
    queueAdd,
    queueUpdate,
    queueRemove,
    queueClear,
    queueConsume,
    setAgentLauncher,
    launchAgent,
    askSendNow,
    agentStores,
    get upsertStyleDef() {
      return upsertStyleDef
    },
    withStoreUndo,
    withNextEdit,
  }
}

export type DocumentStylesAgent = ReturnType<typeof createDocumentStylesAgent>
