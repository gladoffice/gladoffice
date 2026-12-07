// SPDX-License-Identifier: Apache-2.0
/**
 * The shell conversation (docs/spec/shell.md, Agent dock › Everywhere): the assistant on Home
 * and on a tab whose editor has no agent surface. It is one session kept for the page, made
 * the way an editor tab's is (`createWorkspaceAgentMount`), over an in-page surface with no
 * editor tools: the model works through the workspace tools (find and show a control, new
 * documents, templates, recent files, tabs) and the assistant guide every dock session has.
 */
import { createAgentRpcServer } from '@gladoffice/platform/agent-rpc'
import type { AgentContext, AgentSurface } from '@gladoffice/platform'
import type { AgentSession, AgentSessionWorkspace } from '@gladoffice/ai-web/agent-session'
import { createWorkspaceAgentMount, type WorkspaceAgentMount } from './workspace-agent'
import type { EditorToShell } from './protocol'

interface ShellConversationOptions {
  /** What the user sees now, for the model's context: Home, or the tab's editor or viewer. */
  where(): string
  /** The workspace tools of a conversation with no tab. */
  workspace(): Promise<AgentSessionWorkspace>
  /** The session came or went; `failure` when it could not be created. */
  changed(session: AgentSession | undefined, failure?: unknown): void
}

/** The shell surface's own system prompt; the assistant guide follows it at every Send. */
export const SHELL_PROMPT =
  'You help the user inside GladOffice, an office suite in the browser. This conversation belongs to no document: answer questions about the app, find and show its controls, and use the workspace tools for documents, templates and tabs.'

const unsupported = (message: string) => ({
  ok: false as const,
  code: 'unsupported' as const,
  message,
})

/** The in-page surface: no document and no tools of its own; every call is a workspace tool. */
export function shellSurface(options: Pick<ShellConversationOptions, 'where'>): AgentSurface {
  return {
    async inspect() {
      const context: AgentContext = {
        manifest: { domain: 'shell', tools: [], readTools: [], systemPrompt: SHELL_PROMPT },
        document: options.where(),
        selection: null,
      }
      return { ok: true, value: context }
    },
    beginRun: async () => ({ ok: true, value: null }),
    execute: async () => unsupported('This page has no editor tools; use the workspace tools.'),
    endRun: async () => ({ ok: true, value: null }),
    undoRun: async () => ({ ok: true, value: 'gone' as const }),
  }
}

/** Creates the shell conversation's mount; its session loads like an editor tab's. */
function createShellConversation(options: ShellConversationOptions): WorkspaceAgentMount {
  const sessionId = `shell-${crypto.randomUUID()}`
  let disposed = false
  const surface = shellSurface(options)
  // the surface answers in this page: messages cross as they would cross a frame
  // (each side's messages cross in a microtask, after both exist)
  const server = createAgentRpcServer({
    sessionId,
    surface: () => (disposed ? undefined : surface),
    send: (message) => queueMicrotask(() => mount.receive(message as EditorToShell)),
  })
  const mount: WorkspaceAgentMount = createWorkspaceAgentMount({
    sessionId,
    send: (message) => queueMicrotask(() => server.receive(message)),
    alive: () => !disposed,
    changed: options.changed,
    // nothing in the shell conversation asks for a launch
    launch: () => {},
    kind: 'shell',
    workspace: options.workspace,
    // a copied prompt and a local agent hear where the user is, as API sessions do
    where: options.where,
  })
  const dispose = mount.dispose.bind(mount)
  mount.receive({ type: 'agent-ready', sessionId, available: true })
  return Object.assign(mount, {
    dispose() {
      disposed = true
      server.dispose()
      return dispose()
    },
  })
}

/** The dock's shell conversation; its workspace tools load at each Send, as an editor tab's do. */
export function loadShellConversation(
  options: Omit<ShellConversationOptions, 'workspace'>,
): WorkspaceAgentMount {
  return createShellConversation({
    ...options,
    workspace: () =>
      import('./lib/control-host.svelte').then((host) => host.dockWorkspace(undefined)),
  })
}
