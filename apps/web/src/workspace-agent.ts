// SPDX-License-Identifier: Apache-2.0
import { createAgentRpcClient } from '@gladoffice/platform/agent-rpc'
import type {
  AgentHostPort,
  AgentLaunchRequest,
  AgentSurface,
  EditorControlPort,
} from '@gladoffice/platform'
import type { AgentSession, AgentSessionWorkspace } from '@gladoffice/ai-web/agent-session'
import type { AgentAttachmentRegistry } from '@gladoffice/ai-web/agent-attachments'
import { normalizeLang, type Lang } from '@gladoffice/i18n'
import type { AgentWriterHost } from './agent-writer-host'
import { isWriterRequest, unavailableWriterEvent } from './agent-writer-rpc'
import { createRemoteEditQueue, type RemoteEditQueue } from './agent-queue-rpc'
import type { AgentEditQueuePort, AgentTrackPort } from '@gladoffice/platform'
import { createRemoteTrack, isAgentTrackEvent } from './agent-view-rpc'
import { createAgentHostServer } from './agent-host-rpc'
import type { EditorToShell, ShellToEditor } from './protocol'
import { version } from './brand'

// AI settings load after first paint (main.ts) and never with the shell's initial JavaScript
// (docs/spec/quality.md, Budgets): until they are in, no provider is configured here.
type AiSettings = typeof import('@gladoffice/ai-web/settings')
let aiSettings: AiSettings | undefined
const loadAiSettings = (): Promise<AiSettings> =>
  import('@gladoffice/ai-web/settings').then((module) => (aiSettings = module))

export interface WorkspaceAgentMount {
  readonly sessionId: string
  readonly host: AgentHostPort
  readonly surface: AgentSurface
  /** The editor's history, navigation and exports (docs/spec/agent-rpc.md, Workspace control). */
  readonly control: EditorControlPort
  /** Whether the editor announced an agent surface; undefined until it said. */
  readonly available: boolean | undefined
  readonly session: AgentSession | undefined
  /** The session's lazy load while it is in flight: from the editor's agent-ready until
   * the session exists (or failed to load). */
  readonly loading: Promise<void> | undefined
  /** The session's trusted registry for user-picked local files; closed with the session. */
  readonly attachments: AgentAttachmentRegistry | undefined
  /** The editor's batch edit queue, when it announced one (Docs). */
  readonly editQueue: AgentEditQueuePort | undefined
  /** The editor's "Track AI edits as revisions" state, when it reports one (Docs). */
  readonly track: AgentTrackPort | undefined
  /** Follow a citation link from an answer in the editor (fire-and-forget). */
  navigate(href: string): void
  receive(message: EditorToShell): boolean
  /** Tell the editor to drop a captured selection the shell no longer holds. */
  releaseSelection(selectionId: string): void
  /** The session's explicit opt-in to on-device OCR for attachments (off at first). */
  setOcr(enabled: boolean): void
  /** Hard-cancel an active Docs write (New chat or other shell-side invalidation). */
  abandonWriter(): void
  /** Stop an active Docs write for the user's Keep or Discard; false without one. */
  stopWriter(): boolean
  deactivate(): Promise<void>
  dispose(): Promise<void>
}
export function createWorkspaceAgentMount(options: {
  sessionId: string
  send(message: ShellToEditor): void
  /** False once the tab closed or its mount was replaced. */
  alive(): boolean
  changed(session: AgentSession | undefined, failure?: unknown): void
  launch(request: AgentLaunchRequest): void
  /** The shell's live language for the Docs writer; defaults to the page language. */
  getLang?(): Lang
  /** The dock's workspace tools, loaded at the first Send (docs/spec/agent-rpc.md). */
  workspace?(): Promise<AgentSessionWorkspace>
  /** The tab's editor, whose instructions from AI settings each Send carries. */
  kind?: string
  /** The tab, named in a local agent's first prompt and in a copied prompt (ai-acp.md, ai-copy-prompt.md). */
  tab?(): { id: string; title: string; kind: string }
  /** The shell conversation: where the user is, in place of a tab in those prompts. */
  where?(): string
}): WorkspaceAgentMount {
  let disposed = false,
    ready = false
  let announced: boolean | undefined
  let session: AgentSession | undefined
  let attachments: AgentAttachmentRegistry | undefined
  let writer: AgentWriterHost | undefined
  let queue: RemoteEditQueue | undefined
  let track: ReturnType<typeof createRemoteTrack> | undefined
  let ocr = false
  const getLang =
    options.getLang ??
    (() => normalizeLang(typeof document === 'undefined' ? 'en' : document.documentElement.lang))
  // one workspace control per mount, so its runs in other tabs outlive a single Send
  let workspaceLoad: Promise<AgentSessionWorkspace | undefined> | undefined
  const load = options.workspace
  const workspace =
    load &&
    (() =>
      (workspaceLoad ??= load().catch(() => {
        workspaceLoad = undefined
        return undefined
      })))
  let loading: Promise<void> | undefined
  let closing: Promise<void> | undefined
  const client = createAgentRpcClient({ sessionId: options.sessionId, send: options.send })
  const release = (selectionId: string) => {
    if (disposed || typeof selectionId !== 'string' || !selectionId) return
    try {
      options.send({ type: 'agent-selection-release', sessionId: options.sessionId, selectionId })
    } catch {
      /* The editor bounds its own capture map. */
    }
  }
  const host: AgentHostPort = {
    requestAgent(request) {
      // Without a configured provider there is no dock to open: drop the capture.
      if (
        disposed ||
        !options.alive() ||
        request.sessionId !== options.sessionId ||
        !aiSettings?.getAgentAccess().available
      ) {
        if (request.selectionId) release(request.selectionId)
        return
      }
      options.launch(request)
    },
    // Run attachments come from this mount's own session, never another tab's.
    readAttachment: ({ runId, attachmentId, accept }) =>
      session && !disposed
        ? session.readAttachmentFile(runId, attachmentId, accept)
        : Promise.resolve({ ok: false, code: 'stale', message: 'The agent session is not ready.' }),
  }
  const server = createAgentHostServer({ sessionId: options.sessionId, host, send: options.send })
  /**
   * The kind of session the provider needs: the user's local agent (docs/spec/ai-acp.md),
   * copy prompt (docs/spec/ai-copy-prompt.md) or a provider endpoint.
   */
  type Kind = 'acp' | 'prompt' | 'api'
  let kind: Kind = 'api'
  const instructions = (editor: string) =>
    loadAiSettings().then((settings) => settings.instructionsPrompt(editor))
  const wantedKind = (): Promise<Kind> =>
    loadAiSettings()
      .then((settings) => settings.getConfiguration())
      .then(
        (configuration) =>
          configuration?.provider === 'acp' || configuration?.provider === 'prompt'
            ? configuration.provider
            : 'api',
        () => 'api' as const,
      )
  /** Copy prompt's session: Send copies a prompt; no attachments and no Docs writer. */
  function createPromptSession(): Promise<void> {
    return import('@gladoffice/ai-web').then(({ createPromptSession }) => {
      if (disposed || !options.alive() || !ready) return
      kind = 'prompt'
      session = createPromptSession({
        surface: client.surface,
        ...(options.tab ? { tab: options.tab } : {}),
        ...(options.where ? { where: options.where } : {}),
        ...(options.kind ? { instructions: () => instructions(options.kind!) } : {}),
      })
      options.changed(session)
    })
  }
  /** A local agent's session: no attachments (the composer hides them) and no Docs writer. */
  function createLocalSession(): Promise<void> {
    return Promise.all([
      import('@gladoffice/ai-web'),
      import('./page-bridge').then((bridge) => bridge.panelAgentHost),
    ]).then(([{ createAcpSession }, panelAgentHost]) => {
      if (disposed || !options.alive() || !ready) return
      kind = 'acp'
      session = createAcpSession({
        sessionId: options.sessionId,
        surface: client.surface,
        // the desktop app's host, else the browser extension's
        host: () => panelAgentHost(),
        version: version.slice(0, 64),
        ...(options.tab ? { tab: options.tab } : {}),
        ...(options.where ? { where: options.where } : {}),
        ...(options.kind ? { instructions: () => instructions(options.kind!) } : {}),
      })
      options.changed(session)
    })
  }
  // another kind of provider needs the other kind of session
  let stopWatching = () => {}
  const watch = () => {
    void wantedKind().then(async (wanted) => {
      if (disposed || loading || !session || wanted === kind) return
      const old = session
      session = undefined
      writer?.dispose()
      writer = undefined
      attachments = undefined
      options.changed(undefined)
      await old.dispose()
      createSession()
    })
  }
  void loadAiSettings().then(
    (settings) => {
      if (!disposed) stopWatching = settings.onConfigurationChange(watch)
    },
    () => {},
  )
  function createSession() {
    if (loading || session || disposed || !ready) return
    loading = wantedKind()
      .then((wanted) =>
        wanted === 'acp'
          ? createLocalSession()
          : wanted === 'prompt'
            ? createPromptSession()
            : createApiSession(),
      )
      .catch((failure: unknown) => {
        options.changed(undefined, failure)
      })
      .finally(() => {
        loading = undefined
      })
  }
  function createApiSession(): Promise<void> {
    // The attachment registry, the OCR language map and the writer host (with the Docs
    // writer helpers) load lazily with the session.
    return Promise.all([
      import('@gladoffice/ai-web/agent-session'),
      import('@gladoffice/ai-web/agent-attachments'),
      import('./agent-writer-host'),
      import('@gladoffice/i18n/ocr-languages'),
      import('./assistant-guide'),
    ]).then(
      ([
        { createAgentSession },
        { createAgentAttachmentRegistry },
        { createAgentWriterHost },
        { ocrLanguagesFor },
        { ASSISTANT_GUIDE },
      ]) => {
        if (disposed || !options.alive() || !ready) return
        kind = 'api'
        // Sampled at registration (images) and at Send; languages follow the shell.
        attachments = createAgentAttachmentRegistry(options.sessionId, {
          ocr: () => (ocr ? { languages: ocrLanguagesFor(getLang()) } : null),
        })
        session = createAgentSession({
          sessionId: options.sessionId,
          surface: client.surface,
          attachments,
          ...(workspace ? { workspace } : {}),
          ...(options.kind ? { instructions: () => instructions(options.kind!) } : {}),
          // every dock conversation can find and show a control (docs/spec/shell.md, Agent dock)
          systemSuffix: () => `\n\n${ASSISTANT_GUIDE}`,
        })
        writer = createAgentWriterHost({
          sessionId: options.sessionId,
          send: options.send,
          session: () => session,
          getLang,
        })
        options.changed(session)
      },
    )
  }
  return {
    sessionId: options.sessionId,
    host,
    surface: client.surface,
    control: client.control,
    get available() {
      return announced
    },
    get session() {
      return session
    },
    get loading() {
      return loading
    },
    get attachments() {
      return attachments
    },
    get editQueue() {
      return queue?.port
    },
    get track() {
      return track?.port
    },
    navigate(href) {
      if (disposed || typeof href !== 'string' || !href || href.length > 512) return
      try {
        // Hand focus over before navigation invokes the editor's guarded focus call.
        options.send({ type: 'focus' })
        options.send({ type: 'agent-navigate', sessionId: options.sessionId, href })
      } catch {
        /* Navigation is best effort. */
      }
    },
    receive(message) {
      if (client.receive(message) || server.receive(message)) return true
      if (message.type === 'agent-queue-event') {
        queue?.receive(message)
        return true
      }
      if (message.type === 'agent-track') {
        // Announced on agent-ready; an editor that did not announce it still gets one.
        if (!disposed && isAgentTrackEvent(message) && message.sessionId === options.sessionId) {
          track ??= createRemoteTrack({ sessionId: options.sessionId, send: options.send })
          track.receive(message)
        }
        return true
      }
      if (message.type === 'agent-writer-request') {
        if (writer) writer.receive(message)
        else if (
          !disposed &&
          isWriterRequest(message) &&
          message.sessionId === options.sessionId &&
          message.action === 'write'
        )
          options.send(unavailableWriterEvent(message))
        return true
      }
      if (message.type !== 'agent-ready') return false
      if (
        disposed ||
        message.sessionId !== options.sessionId ||
        typeof message.available !== 'boolean'
      )
        return true
      ready = message.available
      announced = message.available
      // Created before the session, so the dock's model is created with it.
      if (ready && message.queue === true && !queue)
        queue = createRemoteEditQueue({ sessionId: options.sessionId, send: options.send })
      if (ready && message.track === true)
        track ??= createRemoteTrack({ sessionId: options.sessionId, send: options.send })
      if (ready) createSession()
      return true
    },
    releaseSelection: release,
    setOcr(enabled) {
      ocr = enabled === true
    },
    abandonWriter() {
      writer?.abandon()
    },
    stopWriter: () => writer?.stop() ?? false,
    async deactivate() {
      writer?.abandon()
      await session?.deactivate()
    },
    dispose() {
      if (closing) return closing
      disposed = true
      stopWatching()
      // Hard-cancel the writer before the session, RPC server and client retire.
      writer?.dispose()
      queue?.dispose()
      track?.dispose()
      closing = (async () => {
        await session?.dispose()
        server.dispose()
        client.dispose()
        options.changed(undefined)
      })()
      return closing
    },
  }
}
