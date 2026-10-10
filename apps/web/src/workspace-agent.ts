// SPDX-License-Identifier: Apache-2.0
import { createAgentRpcClient } from '@gladoffice/platform'
import type { AgentHostPort, AgentLaunchRequest, AgentSurface } from '@gladoffice/platform'
import { getAgentAccess, onAgentAccessChange } from '@gladoffice/ai-web/settings'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import type { AgentAttachmentRegistry } from '@gladoffice/ai-web/agent-attachments'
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
  deactivate(): Promise<void>
  dispose(): Promise<void>
}
export function createWorkspaceAgentMount(
  options: Omit<AgentOutputHostOptions, 'surface' | 'access' | 'launch'> & {
    send(message: ShellToEditor): void
    changed(session: AgentSession | undefined): void
    launch(request: AgentLaunchRequest): void
  },
): WorkspaceAgentMount {
  let disposed = false,
    ready = false
  let session: AgentSession | undefined
  let attachments: AgentAttachmentRegistry | undefined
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
    loading = Promise.all([
      import('@gladoffice/ai-web/agent-session'),
      import('@gladoffice/ai-web/agent-attachments'),
    ])
      .then(([{ createAgentSession }, { createAgentAttachmentRegistry }]) => {
        if (disposed || !options.alive() || !ready) return
        attachments = createAgentAttachmentRegistry(options.sessionId)
        session = createAgentSession({
          sessionId: options.sessionId,
          surface: output.surface,
          attachments,
        })
        options.changed(session)
      })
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
    async deactivate() {
      output.invalidate()
      await session?.deactivate()
    },
    dispose() {
      if (closing) return closing
      disposed = true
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
