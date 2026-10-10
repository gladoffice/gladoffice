// SPDX-License-Identifier: Apache-2.0
import { createAgentRpcClient } from '@gladoffice/platform'
import type { AgentHostPort, AgentLaunchRequest, AgentSurface } from '@gladoffice/platform'
import { getAgentAccess, onAgentAccessChange } from '@gladoffice/ai-web/settings'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import type { AgentAttachmentRegistry } from '@gladoffice/ai-web/agent-attachments'
import { normalizeLang, type Lang } from '@gladoffice/i18n'
import type { AgentWriterHost } from './agent-writer-host'
import { isWriterRequest, unavailableWriterEvent } from './agent-writer-rpc'
import { createAgentOutputHost, type AgentOutputHostOptions } from './agent-output-host'
import { createAgentHostServer } from './agent-host-rpc'
import type { EditorToShell, ShellToEditor } from './protocol'

export interface WorkspaceAgentMount {
  readonly sessionId: string
  readonly host: AgentHostPort
  readonly surface: AgentSurface
  readonly session: AgentSession | undefined
  /** The session's trusted registry for user-picked local files; closed with the session. */
  readonly attachments: AgentAttachmentRegistry | undefined
  receive(message: EditorToShell): boolean
  /** Hard-cancel an active Docs write (New chat or other shell-side invalidation). */
  abandonWriter(): void
  deactivate(): Promise<void>
  dispose(): Promise<void>
}
export function createWorkspaceAgentMount(
  options: Omit<AgentOutputHostOptions, 'surface' | 'access' | 'launch'> & {
    send(message: ShellToEditor): void
    changed(session: AgentSession | undefined): void
    launch(request: AgentLaunchRequest): void
    /** The shell's live language for the Docs writer; defaults to the page language. */
    getLang?(): Lang
  },
): WorkspaceAgentMount {
  let disposed = false,
    ready = false
  let session: AgentSession | undefined
  let attachments: AgentAttachmentRegistry | undefined
  let writer: AgentWriterHost | undefined
  const getLang =
    options.getLang ??
    (() => normalizeLang(typeof document === 'undefined' ? 'en' : document.documentElement.lang))
  let loading: Promise<void> | undefined
  let closing: Promise<void> | undefined
  const client = createAgentRpcClient({ sessionId: options.sessionId, send: options.send })
  const output = createAgentOutputHost({
    ...options,
    surface: client.surface,
    access: getAgentAccess,
  })
  const server = createAgentHostServer({
    sessionId: options.sessionId,
    host: output.host,
    send: options.send,
  })
  const syncAccess = () => {
    if (disposed || !ready) return
    void output.surface.setAccess(getAgentAccess()).catch(() => {})
  }
  const unsubscribe = onAgentAccessChange(syncAccess)
  function createSession() {
    if (loading || session || disposed || !ready) return
    // The attachment registry and the writer host (with the Docs writer helpers) load
    // lazily with the session.
    loading = Promise.all([
      import('@gladoffice/ai-web/agent-session'),
      import('@gladoffice/ai-web/agent-attachments'),
      import('./agent-writer-host'),
    ])
      .then(
        ([
          { createAgentSession },
          { createAgentAttachmentRegistry },
          { createAgentWriterHost },
        ]) => {
          if (disposed || !options.alive() || !ready) return
          attachments = createAgentAttachmentRegistry(options.sessionId)
          session = createAgentSession({
            sessionId: options.sessionId,
            surface: output.surface,
            attachments,
          })
          writer = createAgentWriterHost({
            sessionId: options.sessionId,
            send: options.send,
            session: () => session,
            getLang,
            // A streaming write keeps its own pending execute acknowledgement alive.
            onActivity: (runId) =>
              client.extend(
                (request) =>
                  request.method === 'execute' &&
                  request.args.runId === runId &&
                  request.args.call.name === 'write_document',
              ),
          })
          options.changed(session)
        },
      )
      .catch(() => {
        options.changed(undefined)
      })
      .finally(() => {
        loading = undefined
      })
  }
  return {
    sessionId: options.sessionId,
    host: output.host,
    surface: output.surface,
    get session() {
      return session
    },
    get attachments() {
      return attachments
    },
    receive(message) {
      if (client.receive(message) || server.receive(message)) return true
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
      if (ready) {
        syncAccess()
        createSession()
      }
      return true
    },
    abandonWriter() {
      writer?.abandon()
    },
    async deactivate() {
      writer?.abandon()
      output.invalidate()
      await session?.deactivate()
    },
    dispose() {
      if (closing) return closing
      disposed = true
      // Hard-cancel the writer before the session, RPC server and client retire.
      writer?.dispose()
      output.dispose()
      unsubscribe()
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
