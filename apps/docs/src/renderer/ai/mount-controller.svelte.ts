// SPDX-License-Identifier: Apache-2.0
import { untrack } from 'svelte'
import type { AgentSurface, EditorContext, Reply } from '@gladoffice/platform'
import { BLANK_BULLET_NUM_ID, BLANK_ORDERED_NUM_ID } from '@gladoffice/docx-engine'
import { findNumId } from '@gladoffice/docs-core/ai/protocol'
import { resolveQueue } from '@gladoffice/docs-core/ai/edit-queue'
import { t } from '@gladoffice/docs-core/i18n/locale'
import type { DocumentController } from '../document-controller.svelte'
import { currentDocGeneration } from '../file-actions'
import { createDocsAgentSurface } from './agent-surface'
import { createDocsAgentQueue } from './agent-queue'
import { createDocsAgentWriter } from './agent-writer.svelte'

/** Per-mount document authority. This does not mount or replace the AI panel. */
export function createDocsAgentMount(controller: DocumentController, context: EditorContext) {
  const sessionId = context.agentSessionId
  if (typeof sessionId !== 'string' || !sessionId.trim()) return undefined
  let disposed = false
  let revision = 0
  let previous = ''
  const policy = () => {
    const available = !!controller.doc && !controller.docLoading
    const editable =
      available && !controller.readMode && !controller.isProtected && controller.editor.isEditable
    const next = JSON.stringify([
      available,
      editable,
      controller.readMode,
      controller.protection,
      controller.writeProtection,
      controller.modifyUnlocked,
      controller.trackChangesForced,
      controller.trackChanges,
    ])
    if (next !== previous) {
      previous = next
      revision++
    }
    return { revision, editable }
  }
  const getNumIds = () => ({
    bullet:
      findNumId(controller.doc?.parsed.blocks ?? [], 'bullet') ??
      (controller.doc?.isBlank ? BLANK_BULLET_NUM_ID : null),
    ordered:
      findNumId(controller.doc?.parsed.blocks ?? [], 'ordered') ??
      (controller.doc?.isBlank ? BLANK_ORDERED_NUM_ID : null),
  })
  // Only a shell-supplied, credential-free port enables write_document.
  const writer = context.agentWriter
    ? createDocsAgentWriter({
        port: context.agentWriter,
        getEditor: () => controller.editor,
        getNumIds,
      })
    : undefined
  const adapter = createDocsAgentSurface({
    sessionId,
    getEditor: () => controller.editor,
    getSourceGeneration: () => currentDocGeneration(controller.editor),
    getPolicy: policy,
    stores: controller.agentStores,
    getExternalRevision: () => controller.agentStores.revision(),
    getNumIds,
    ...(writer
      ? {
          getWriter: (run: { runId: string; input: Record<string, unknown> }) => writer.forRun(run),
        }
      : {}),
    getTrack: () =>
      controller.trackChanges || controller.trackChangesForced
        ? { author: 'AI Assistant' }
        : undefined,
  })
  const queue = createDocsAgentQueue({
    editor: controller.editor,
    adapter,
    getItems: () => controller.editQueue,
    update: controller.queueUpdate,
    consume: controller.queueConsume,
    clear: controller.queueClear,
    heading: () =>
      t('aiQueueSubmitted', {
        count: resolveQueue(controller.editor, controller.editQueue).filter((item) => item.target)
          .length,
      }),
  })
  let writerPolicy = revision
  const releaseEffects = $effect.root(() => {
    $effect.pre(() => {
      // Permission or loading changes are terminal for an active write.
      if (policy().revision !== writerPolicy) {
        writerPolicy = revision
        untrack(() => writer?.cancel())
      }
      // Source replacement and queue edits can occur without an editor transaction.
      void controller.doc
      void controller.aiPanelKey
      void controller.editQueue
      untrack(() => {
        adapter.refresh()
        queue.refresh()
      })
    })
  })
  const unavailable = (): Reply<never> | null =>
    disposed
      ? { ok: false, code: 'disposed', message: 'The document was closed.' }
      : !controller.doc || controller.docLoading
        ? { ok: false, code: 'forbidden', message: 'The document is still opening.' }
        : null
  const surface: AgentSurface = {
    ...adapter.surface,
    async inspect(request) {
      return unavailable() ?? adapter.surface.inspect(request)
    },
  }
  return {
    surface,
    queue,
    /** Live draft progress and Stop/Keep/Discard controls; absent without a writer port. */
    writer,
    captureSelection() {
      return unavailable() ?? adapter.captureSelection()
    },
    /** Call only from an explicit editor UI action, before moving composer focus. */
    launch(intent: 'compose' | 'send-preset' = 'compose', presetId?: string): Reply<string> {
      const error = unavailable()
      if (error) return error
      if (!context.agentHost)
        return { ok: false, code: 'unsupported', message: 'The shared AI host is unavailable.' }
      if (intent === 'send-preset' && !presetId)
        return { ok: false, code: 'invalid', message: 'An explicit preset is required.' }
      const captured = adapter.captureSelection()
      if (!captured.ok) return captured
      const request = {
        requestId: crypto.randomUUID(),
        sessionId,
        selectionId: captured.value.id,
        intent,
        ...(presetId ? { presetId } : {}),
      }
      try {
        context.agentHost.requestAgent(request)
        return { ok: true, value: captured.value.id }
      } catch {
        adapter.releaseSelection(captured.value.id)
        return { ok: false, code: 'unsupported', message: 'The shared AI host is unavailable.' }
      }
    },
    releaseSelection: adapter.releaseSelection,
    dispose() {
      if (disposed) return
      disposed = true
      // Abort and close the mutation gate before any Svelte/controller teardown.
      writer?.dispose()
      adapter.dispose()
      releaseEffects()
      queue.dispose()
    },
  }
}
