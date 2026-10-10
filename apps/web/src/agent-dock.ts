// SPDX-License-Identifier: Apache-2.0
// Per-tab lifecycle of the shared agent panel in the shell dock
// (docs/spec/shell.md, Agent dock). It owns UI models and launchers only; each
// AgentSession belongs to its tab's editor mount (workspace-agent.ts).
import type {
  AgentEditQueuePort,
  AgentLaunchRequest,
  AgentTrackPort,
  Reply,
} from '@gladoffice/platform'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import type { AgentAttachmentRegistry } from '@gladoffice/ai-web/agent-attachments'
import type { AgentPanelModel, AgentPanelModelOptions } from '@gladoffice/ai-web/agent-panel'
import type {
  AgentPanelLauncher,
  AgentPanelLauncherOptions,
  AgentPanelLaunchOutcome,
  AgentPanelLaunchPreset,
} from '@gladoffice/ai-web/agent-panel-launch'

export interface AgentDockSource {
  /** The workspace tab id. */
  id: string
  kind: string
  /** The mount identity the editor's launch requests carry. */
  sessionId: string
  session: AgentSession | undefined
  /** The trusted local file registry the session was created with. */
  attachments?: AgentAttachmentRegistry
  /** The editor-owned batch edit queue (Docs), driven across the tab channel. */
  editQueue?: AgentEditQueuePort
  /** Tell the editor to drop a captured selection the dock no longer holds. */
  releaseSelection?(selectionId: string): void
  /** Hard-cancel the tab's Docs write (New chat). */
  abandonWriter?(): void
  /** The session's opt-in to on-device OCR for attachments. */
  setOcr?(enabled: boolean): void
  /** The editor's "Track AI edits as revisions" state (Docs). */
  track?: AgentTrackPort
  /** Follow a citation link from an answer in the tab's editor. */
  navigate?(href: string): void
}
export interface AgentDockDependencies {
  createModel(session: AgentSession, options: AgentPanelModelOptions): AgentPanelModel
  createLauncher(options: AgentPanelLauncherOptions): AgentPanelLauncher
  /** Trusted bundled presets only; document or model data never supplies one. */
  resolvePreset(kind: string, id: string): AgentPanelLaunchPreset | undefined
  /** Synchronous: show the dock for this tab and request composer focus. */
  open(tabId: string): void
  /** Ask before clearing an editor's batch edit queue; without it Clear is disabled. */
  confirmClear?(count: number): Promise<boolean>
}
interface Entry {
  tabId: string
  kind: string
  sessionId: string
  session: AgentSession
  model: AgentPanelModel
  source: AgentDockSource
  launcher?: AgentPanelLauncher
  generation?: number
  /** Serializes launcher (re)creation for this session. */
  ready: Promise<unknown>
}
type LaunchReply = Reply<AgentPanelLaunchOutcome>
const fail = (code: 'stale' | 'disposed' | 'aborted', message: string): LaunchReply => ({
  ok: false,
  code,
  message,
})

export function createAgentDockController(deps: AgentDockDependencies) {
  const entries = new Map<string, Entry>()
  let active: string | null = null
  let disposed = false

  function release(entry: Entry): void {
    entries.delete(entry.tabId)
    // The launcher deactivates the model; the model is then disposed. The
    // session itself is disposed by the editor mount that owns it.
    void entry.launcher?.dispose().catch(() => {})
    entry.model.dispose()
  }
  function create(source: AgentDockSource & { session: AgentSession }): Entry {
    const registry = source.attachments
    const release = source.releaseSelection
    const model = deps.createModel(source.session, {
      ...(release ? { releaseSelection: (id: string) => release(id) } : {}),
      ...(source.track ? { track: source.track } : {}),
      ...(registry && source.setOcr
        ? { ocr: { set: (enabled: boolean) => source.setOcr!(enabled) } }
        : {}),
      ...(source.editQueue
        ? {
            editQueue: {
              port: source.editQueue,
              ...(deps.confirmClear ? { confirmClear: deps.confirmClear } : {}),
            },
          }
        : {}),
      ...(registry
        ? {
            // Only files the user picked or pasted reach this port.
            prepareAttachments: async (files: readonly File[]) =>
              registry.register(files).map(({ id, name }) => ({ id, name })),
          }
        : {}),
    })
    return {
      tabId: source.id,
      kind: source.kind,
      sessionId: source.sessionId,
      session: source.session,
      model,
      source,
      ready: Promise.resolve(),
    }
  }
  /** Bind a launcher to the source generation a real inspection reports. */
  async function launcher(entry: Entry, reuse = true): Promise<AgentPanelLauncher | LaunchReply> {
    // The launcher inspects the exact selection itself; skip a second inspection
    // while the session's last context still names the bound source generation.
    if (
      reuse &&
      entry.launcher &&
      entry.session.snapshot.context?.stamp.sourceGeneration === entry.generation
    )
      return entry.launcher
    const reply = await entry.session.inspect()
    if (entries.get(entry.tabId) !== entry) return fail('stale', 'The tab session ended.')
    if (!reply.ok) return { ok: false, code: reply.code, message: 'The editor is not ready.' }
    const generation = reply.value.stamp.sourceGeneration
    if (entry.launcher && entry.generation === generation) return entry.launcher
    const previous = entry.launcher
    entry.launcher = undefined
    await previous?.dispose()
    if (entries.get(entry.tabId) !== entry) return fail('stale', 'The tab session ended.')
    entry.generation = generation
    entry.launcher = deps.createLauncher({
      sessionId: entry.sessionId,
      sourceGeneration: generation,
      session: entry.session,
      model: entry.model,
      resolvePreset: (id) => deps.resolvePreset(entry.kind, id),
      onOpen: () => {
        if (active === entry.tabId && entries.get(entry.tabId) === entry) deps.open(entry.tabId)
        else throw new Error('The tab is no longer active.')
      },
    })
    if (active !== entry.tabId) await entry.launcher.deactivate()
    return entry.launcher
  }

  async function route(
    entry: Entry,
    request: AgentLaunchRequest,
    reuse = true,
  ): Promise<LaunchReply> {
    if (active !== entry.tabId) return fail('stale', 'The tab is not active.')
    const ready = entry.ready.then(() => launcher(entry, reuse))
    entry.ready = ready.catch(() => {})
    let bound: AgentPanelLauncher | LaunchReply
    try {
      bound = await ready
    } catch {
      return fail('aborted', 'The editor action could not be prepared.')
    }
    if ('ok' in bound) return bound
    if (active !== entry.tabId) return fail('stale', 'The tab is not active.')
    bound.activate()
    const generation = entry.generation
    const reply = await bound.launch(request)
    // A reused launcher found a replaced source: bind a fresh one and try once more.
    if (
      reuse &&
      !reply.ok &&
      reply.code === 'stale' &&
      entries.get(entry.tabId) === entry &&
      entry.session.snapshot.context?.stamp.sourceGeneration !== generation
    )
      return route(entry, request, false)
    return reply
  }

  return {
    /** Reconcile with the workspace tabs; call whenever tabs, sessions or the active tab change. */
    sync(sources: readonly AgentDockSource[], activeId: string): void {
      if (disposed) return
      const seen = new Set<string>()
      for (const source of sources) {
        seen.add(source.id)
        const entry = entries.get(source.id)
        if (entry && entry.session === source.session) continue
        if (entry) release(entry)
        if (source.session) entries.set(source.id, create({ ...source, session: source.session }))
      }
      for (const entry of [...entries.values()]) if (!seen.has(entry.tabId)) release(entry)
      if (activeId === active) return
      const previous = active ? entries.get(active) : undefined
      active = activeId
      if (previous) {
        const deactivate = previous.launcher
          ? previous.launcher.deactivate()
          : previous.model.deactivate()
        void deactivate.catch(() => {})
      }
      entries.get(activeId)?.launcher?.activate()
    },
    model(tabId: string): AgentPanelModel | undefined {
      return entries.get(tabId)?.model
    },
    /** Route an explicit editor action; never sends unless it is an authorized send-preset. */
    async launch(tabId: string, request: AgentLaunchRequest): Promise<LaunchReply> {
      const entry = entries.get(tabId)
      if (disposed || !entry) return fail('disposed', 'The tab has no agent session.')
      const reply = await route(entry, request)
      // A failed launch leaves nothing in the composer: the editor drops its capture.
      if (!reply.ok && request.selectionId) {
        try {
          entry.source.releaseSelection?.(request.selectionId)
        } catch {
          /* The editor bounds its own capture map. */
        }
      }
      return reply
    },
    /** Follow a citation link in the tab's editor; only the active tab's answers offer one. */
    navigate(tabId: string, href: string): void {
      const entry = entries.get(tabId)
      if (disposed || !entry || active !== tabId) return
      try {
        entry.source.navigate?.(href)
      } catch {
        /* Navigation is best effort. */
      }
    },
    /** New chat for a tab: hard-cancel its Docs write, then reset its model and session. */
    async newChat(tabId: string): Promise<boolean> {
      const entry = entries.get(tabId)
      if (disposed || !entry) return false
      try {
        entry.source.abandonWriter?.()
      } catch {
        /* The writer host settles its own write. */
      }
      return entry.model.newChat()
    },
    dispose(): void {
      disposed = true
      for (const entry of [...entries.values()]) release(entry)
    },
  }
}
export type AgentDockController = ReturnType<typeof createAgentDockController>
