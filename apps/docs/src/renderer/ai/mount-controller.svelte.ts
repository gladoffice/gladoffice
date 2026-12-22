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
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import type { createDocsAgentSurface } from './agent-surface'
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
  // The tools, guide and catalogue load with the first agent call or AI press, out of Docs'
  // first open (docs-shared-agent.md, Browser adapter mount). Before that nothing is captured
  // or run, so there is nothing to follow; the store history is the editor's own.
  let adapter: ReturnType<typeof createDocsAgentSurface> | undefined
  const lazy = lazyAgentSurface(() =>
    import('./agent-surface').then(({ createDocsAgentSurface, hostAttachmentResolver }) => {
      const made = createDocsAgentSurface({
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
      adapter = made
      return { ...made.surface, dispose: made.dispose, adapter: made }
    }),
  )
  const loaded = () => lazy.ready().then((surface) => surface.adapter)
  const queue = createDocsAgentQueue({
    editor: controller.editor,
    adapter: {
      captureQueue: (...args) =>
        loaded().then(
          (made) => made.captureQueue(...args),
          () =>
            ({ ok: false, code: 'unsupported', message: 'The AI tools could not load.' }) as const,
        ),
      releaseSelection: (id) => adapter?.releaseSelection(id),
    },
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
  let warmed = false
  // a message sent while the document opens waits for it (docs-shared-agent.md, Browser adapter
  // mount); 20 s, as the shell gives up on an unanswered call after 30 (agent-rpc.ts)
  const waiting = new Set<() => void>()
  const opened = () =>
    new Promise<void>((resolve) => {
      if (disposed) return resolve()
      const done = () => {
        clearTimeout(timer)
        waiting.delete(done)
        resolve()
      }
      const timer = setTimeout(done, 20_000)
      waiting.add(done)
    })
  const releaseEffects = $effect.root(() => {
    $effect.pre(() => {
      if (controller.doc && !controller.docLoading) for (const done of [...waiting]) done()
    })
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
        adapter?.refresh()
        queue.refresh()
      })
    })
    $effect.pre(() => {
      // with a provider configured the surface loads while idle, so a first use finds it in
      // and nothing happens in a load window (docs-shared-agent.md, Browser adapter mount)
      if (warmed || !controller.aiAvailable || !controller.doc || controller.docLoading) return
      warmed = true
      const warm = () => void lazy.ready().catch(() => {})
      if (typeof requestIdleCallback === 'function') requestIdleCallback(warm, { timeout: 3000 })
      else setTimeout(warm, 200)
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
    inspect: async (request) => {
      if (unavailable()) await opened()
      if (unavailable()) return unavailable()!
      // another document may have started opening while the surface loaded
      await lazy.ready()
      return unavailable() ?? lazy.inspect(request)
    },
    beginRun: (request) => lazy.beginRun(request),
    execute: (request, options) => lazy.execute(request, options),
    endRun: (request) => lazy.endRun(request),
    undoRun: (request) => lazy.undoRun(request),
    // the dock asks before a destructive call (docs/spec/ai.md) and checks claims
    assess: (request) => lazy.assess!(request),
    verifyResponse: (request) => lazy.verifyResponse!(request),
  }
  const mount = {
    surface,
    queue,
    /** Live draft progress and Stop/Keep/Discard controls; absent without a writer port. */
    writer,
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
      const unsupported = {
        ok: false,
        code: 'unsupported',
        message: 'The shared AI host is unavailable.',
      } as const
      if (!context.agentHost) return unsupported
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
      const send = (made = adapter): Reply<string | undefined> => {
        if (!context.agentHost) return unsupported
        let selectionId: string | undefined
        if (made && !controller.editor.state.selection.empty) {
          const captured = made.captureSelection()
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
          if (selectionId) made!.releaseSelection(selectionId)
          return unsupported
        }
      }
      if (adapter || controller.editor.state.selection.empty) return send()
      // A press over a selection before the agent has loaded launches once it is in, only
      // over the same selection of the same document: one changed meanwhile, or a failed load,
      // drops the press (a preset needs its selection), and the next press tries again.
      const { doc, selection } = controller.editor.state
      const same = () =>
        controller.editor.state.doc === doc && controller.editor.state.selection.eq(selection)
      loaded().then(
        (made) => void (unavailable() ?? (same() ? send(made) : null)),
        () => {},
      )
      return { ok: true, value: undefined }
    },
    releaseSelection: (id: string) => adapter?.releaseSelection(id),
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
      for (const done of [...waiting]) done()
      // Abort and close the mutation gate before any Svelte/controller teardown.
      writer?.dispose()
      lazy.dispose()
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
