// SPDX-License-Identifier: Apache-2.0
import { untrack } from 'svelte'
import type {
  AgentSurface,
  AgentTrackPort,
  AgentTrackState,
  EditorContext,
  Reply,
} from '@gladoffice/platform'
import { navigateToBlock, parseDocNavHref } from '@gladoffice/docs-core/ai/doc-nav'
import { BLANK_BULLET_NUM_ID, BLANK_ORDERED_NUM_ID } from '@gladoffice/docx-engine'
import { findNumId } from '@gladoffice/docs-core/ai/protocol'
import { resolveQueue } from '@gladoffice/docs-core/ai/edit-queue'
import { t } from '@gladoffice/docs-core/i18n/locale'
import type { DocumentController } from '../document-controller.svelte'
import { currentDocGeneration } from '../file-actions'
import { createDocsAgentSurface, hostAttachmentResolver } from './agent-surface'
import { createDocsAgentQueue } from './agent-queue'
import { createDocsAgentWriter, type WriterRun } from './agent-writer.svelte'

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
  // "Track AI edits as revisions": the document's mode unless the dock overrides it for
  // this mount; a document that forces tracking keeps it on.
  let trackOverride = $state<boolean | null>(null)
  const trackState = (): AgentTrackState => {
    const forced = controller.trackChangesForced
    return {
      track: forced || (trackOverride ?? controller.trackChanges),
      forced,
    }
  }
  const trackListeners = new Set<(state: AgentTrackState) => void>()
  let trackShown = ''
  const track: AgentTrackPort = {
    get snapshot() {
      return trackState()
    },
    subscribe(listener) {
      trackListeners.add(listener)
      listener(trackState())
      return () => {
        trackListeners.delete(listener)
      }
    },
    set(value) {
      if (!disposed && (value === null || typeof value === 'boolean')) trackOverride = value
    },
  }
  // Only a shell-supplied, credential-free port enables write_document.
  const writer = context.agentWriter
    ? createDocsAgentWriter({
        port: context.agentWriter,
        getEditor: () => controller.editor,
        getNumIds,
      })
    : undefined
  const adapter = createDocsAgentSurface({
    getEditor: () => controller.editor,
    getSourceGeneration: () => currentDocGeneration(controller.editor),
    editable: () => policy().editable,
    stores: controller.agentStores,
    headingPages: () => controller.ribbonActions.headingPages(),
    getNumIds,
    ...(writer
      ? {
          getWriter: (run: WriterRun) => writer.forRun(run),
        }
      : {}),
    getTrack: () => (trackState().track ? { author: 'AI Assistant' } : undefined),
    // pictures the user attached to the run, read through the shell host
    ...(context.agentHost?.readAttachment
      ? {
          resolveAttachment: hostAttachmentResolver(
            context.agentHost.readAttachment.bind(context.agentHost),
          ),
        }
      : {}),
    pagePreview: {
      get shown() {
        return controller.showPagePreview
      },
      show: (shown: boolean) => controller.setShowPagePreview(shown),
    },
    // create_document opens its output as a new unsaved tab (docs/spec/docs-shared-agent.md)
    ...(context.openNew
      ? {
          openNew: (...args: Parameters<NonNullable<EditorContext['openNew']>>) =>
            context.openNew!(...args),
        }
      : {}),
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
    $effect.pre(() => {
      const state = trackState()
      const key = JSON.stringify(state)
      if (key === trackShown) return
      trackShown = key
      untrack(() => {
        for (const listener of [...trackListeners]) listener(state)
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
    inspect: async (request) => unavailable() ?? adapter.surface.inspect(request),
    beginRun: (request) => adapter.surface.beginRun(request),
    execute: (request) => adapter.surface.execute(request),
    endRun: (request) => adapter.surface.endRun(request),
    undoRun: (request) => adapter.surface.undoRun(request),
    // the dock asks before a destructive call (docs/spec/ai.md) and checks claims
    assess: (request) => adapter.surface.assess!(request),
    verifyResponse: (request) => adapter.surface.verifyResponse!(request),
  }
  const mount = {
    surface,
    queue,
    /** Live draft progress and Stop/Keep/Discard controls; absent without a writer port. */
    writer,
    captureSelection() {
      return unavailable() ?? adapter.captureSelection()
    },
    /**
     * Call only from an explicit editor UI action, before moving composer focus.
     * A range selection is captured and attached; whole-document actions carry none.
     */
    launch(
      intent: 'compose' | 'send-preset' | 'send' = 'compose',
      extra: { presetId?: string; instruction?: string } = {},
    ): Reply<string | undefined> {
      const error = unavailable()
      if (error) return error
      if (!context.agentHost)
        return { ok: false, code: 'unsupported', message: 'The shared AI host is unavailable.' }
      const instruction = extra.instruction?.trim()
      if (
        (intent === 'send-preset' && !extra.presetId) ||
        (intent === 'send' && !instruction) ||
        (extra.presetId && instruction !== undefined)
      )
        return {
          ok: false,
          code: 'invalid',
          message: 'An explicit preset or instruction is required.',
        }
      let selectionId: string | undefined
      if (!controller.editor.state.selection.empty) {
        const captured = adapter.captureSelection()
        if (!captured.ok) return captured
        selectionId = captured.value.id
      }
      const request = {
        requestId: crypto.randomUUID(),
        sessionId,
        intent,
        ...(selectionId ? { selectionId } : {}),
        ...(extra.presetId ? { presetId: extra.presetId } : {}),
        ...(instruction ? { instruction } : {}),
      }
      try {
        context.agentHost.requestAgent(request)
        return { ok: true, value: selectionId }
      } catch {
        if (selectionId) adapter.releaseSelection(selectionId)
        return { ok: false, code: 'unsupported', message: 'The shared AI host is unavailable.' }
      }
    },
    releaseSelection: adapter.releaseSelection,
    track,
    /** Follow a `docnav://block/N` citation from an answer; anything else is ignored. */
    navigate(href: string) {
      if (disposed || controller.editor.isDestroyed || typeof href !== 'string') return
      const index = parseDocNavHref(href)
      if (index !== null) navigateToBlock(controller.editor, index)
    },
    dispose() {
      if (disposed) return
      disposed = true
      // Abort and close the mutation gate before any Svelte/controller teardown.
      writer?.dispose()
      adapter.dispose()
      releaseEffects()
      queue.dispose()
      trackListeners.clear()
      controller.setAgentLauncher(null)
    },
  }
  // The editor's AI buttons, Ask popover and shortcuts launch through this mount.
  controller.setAgentLauncher((intent, extra) => mount.launch(intent, extra).ok)
  return mount
}
