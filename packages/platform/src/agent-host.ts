// SPDX-License-Identifier: Apache-2.0
// The host of the user's own agent programs, as the page sees it (docs/spec/ai-acp.md);
// `types.ts` re-exports it.

/** ACP's stdio MCP server entry, as an agent host gives it (docs/spec/ai-acp.md). */
export interface AgentHostMcp {
  name: string
  command: string
  args: string[]
  env: { name: string; value: string }[]
}
/**
 * What an agent host says about a running agent (`agent_line`, `agent_exit`); `answered`: the
 * host's own dialog answered the agent's permission question `id` (`asksPermissions`).
 */
export type AgentHostEvent =
  | { type: 'line'; line: string }
  | {
      type: 'exit'
      code: number | null
      reason: 'exited' | 'not-found' | 'failed' | 'stopped' | 'too-large' | 'refused'
    }
  | { type: 'answered'; id: unknown }
/**
 * The local agents the user turned on outside the page (`LocalAgentSettings` of
 * @gladoffice/bridge-protocol; docs/spec/ai-acp.md, Turning local agents on).
 */
export interface AgentHostSettings {
  enabled: boolean
  /** Ids of the agent list (`codex`, …, `custom`). */
  agents: string[]
  /** The custom agent's command line. */
  custom: string
}
/** A probe's answer: the switch, the ticked agents with their programs' paths, the MCP server. */
export interface AgentHostFound {
  enabled: boolean
  found: { entry: string; path: string | null }[]
  /** Whether agents get our MCP server. */
  mcp: boolean
}
/**
 * Finds, starts and stops the user's own agent programs and moves their JSON-RPC lines
 * (docs/spec/ai-acp.md, Agent host messages); it reads a line only to pin the agent's MCP
 * servers and folder (Pinned lines). The page names an agent of the list; the host takes
 * its program from the user's settings.
 */
export interface AgentHost {
  probe(): Promise<AgentHostFound>
  /**
   * Start a ticked agent without a shell. Resolves once it runs (`cwd`, `mcp` for
   * `session/new`); an agent that cannot start rejects with an Error whose message is the
   * exit reason (`refused`: off or not ticked; `not-found`, `failed`), and no event follows.
   */
  start(
    entry: string,
    onEvent: (event: AgentHostEvent) => void,
  ): Promise<{ cwd: string; mcp: AgentHostMcp | null; send(line: string): void; stop(): void }>
  /** The browser extension's: open its options page, where the user turns agents on. */
  openSettings?(): void
  /**
   * The desktop app's: it asks each permission question in its own dialog and answers the
   * agent itself; the page's answers never reach the agent (docs/spec/ai-acp.md).
   */
  asksPermissions?: boolean
  /**
   * The desktop app's: its settings, changed only on the user's click in the AI settings.
   * A change that widens what can be started is saved only after the user allows it in the
   * app's native dialog, worded in `language` (an @gladoffice/i18n code); `save` rejects with
   * an Error whose message is `cancelled` when the user cancels it, else `failed`.
   */
  settings?: {
    read(): Promise<AgentHostSettings>
    save(settings: AgentHostSettings, language?: string): Promise<AgentHostSettings>
  }
}
