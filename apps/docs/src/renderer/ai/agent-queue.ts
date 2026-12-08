// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import {
  EDIT_INSTRUCTION_MAX,
  EDIT_QUEUE_MAX,
  resolveQueue,
  selectionForAnchor,
  type DocsEditQueueItem,
} from '@gladoffice/docs-core/ai/edit-queue'
import type {
  AgentEditQueuePort as AgentPanelEditQueuePort,
  AgentEditQueueSnapshot as AgentPanelEditQueueSnapshot,
  AgentEditQueueBatch as AgentPanelPreparedBatch,
} from '@gladoffice/platform'
import type { createDocsAgentSurface } from './agent-surface'

type Adapter = ReturnType<typeof createDocsAgentSurface>
interface DocsAgentQueueOptions {
  editor: Editor
  /** The mount's adapter loads with its first use, so a capture can wait for it. */
  adapter: Pick<Adapter, 'releaseSelection'> & {
    captureQueue(
      ...args: Parameters<Adapter['captureQueue']>
    ): ReturnType<Adapter['captureQueue']> | Promise<ReturnType<Adapter['captureQueue']>>
  }
  getItems(): readonly DocsEditQueueItem[]
  /** Existing controller queueUpdate, queueConsume and queueClear callbacks. */
  update(id: string, instruction: string): void
  consume(ids: string[]): void
  clear(): void
  heading?(): string
}

/** The shell calls refresh when its live controller queue or locale changes. */
export function createDocsAgentQueue(options: DocsAgentQueueOptions): AgentPanelEditQueuePort & {
  refresh(): void
  dispose(): void
} {
  const listeners = new Set<(snapshot: AgentPanelEditQueueSnapshot) => void>()
  const batches = new Map<
    string,
    { batch: AgentPanelPreparedBatch; captured: DocsEditQueueItem[]; consumed: boolean }
  >()
  let disposed = false
  const snapshot = (): AgentPanelEditQueueSnapshot => ({
    items: resolveQueue(options.editor, [...options.getItems()]).map(({ item, target }) => ({
      id: item.qid,
      summary: target?.excerpt ?? item.capturedText,
      instruction: item.instruction,
      live: target !== null,
    })),
    maxItems: EDIT_QUEUE_MAX,
    maxInstructionLength: EDIT_INSTRUCTION_MAX,
  })
  const notify = () => {
    if (disposed) return
    const current = snapshot()
    for (const listener of listeners) {
      try {
        listener(structuredClone(current))
      } catch {
        /* Presentation cannot interrupt document commits. */
      }
    }
  }
  options.editor.on('transaction', notify)
  const release = (id: string) => {
    const entry = batches.get(id)
    if (!entry) return
    options.adapter.releaseSelection(entry.batch.selectionId)
    batches.delete(id)
  }
  return {
    get snapshot() {
      return snapshot()
    },
    subscribe(listener) {
      if (disposed) return () => {}
      listeners.add(listener)
      listener(snapshot())
      return () => {
        listeners.delete(listener)
      }
    },
    locate(id) {
      const { editor } = options
      const selection = disposed || editor.isDestroyed ? null : selectionForAnchor(editor, id)
      if (!selection) return
      editor.view.dispatch(editor.state.tr.setSelection(selection).setMeta('addToHistory', false))
      editor.view.focus()
    },
    editInstruction(id, instruction) {
      if (disposed || !instruction.trim() || instruction.length > EDIT_INSTRUCTION_MAX) return
      if (!options.getItems().some((item) => item.qid === id)) return
      options.update(id, instruction.trim())
      notify()
    },
    remove(id) {
      if (!disposed) {
        options.consume([id])
        notify()
      }
    },
    clear() {
      if (!disposed) {
        options.clear()
        notify()
      }
    },
    async prepareBatch() {
      if (disposed) return null
      const captured = options.getItems().map((item) => ({ ...item }))
      const result = await options.adapter.captureQueue(captured, options.heading?.())
      if (!result.ok) return null
      const value = result.value
      const batch: AgentPanelPreparedBatch = {
        id: value.selectionId,
        selectionId: value.selectionId,
        instruction: value.instruction,
        displayText: value.summary,
        itemIds: value.consumeQids,
      }
      batches.set(batch.id, { batch, captured, consumed: false })
      return structuredClone(batch)
    },
    consume(id) {
      const entry = batches.get(id)
      if (disposed || !entry || entry.consumed) return
      const unchanged = entry.captured
        .filter((captured) =>
          options
            .getItems()
            .some(
              (item) =>
                item.qid === captured.qid &&
                item.instruction === captured.instruction &&
                item.capturedText === captured.capturedText,
            ),
        )
        .map((item) => item.qid)
      entry.consumed = true
      options.consume(unchanged)
      notify()
    },
    releaseBatch: release,
    refresh: notify,
    dispose() {
      if (disposed) return
      disposed = true
      options.editor.off('transaction', notify)
      listeners.clear()
      for (const id of batches.keys()) release(id)
    },
  }
}
