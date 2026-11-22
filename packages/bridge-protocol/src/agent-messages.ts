// SPDX-License-Identifier: Apache-2.0
// Agent host messages: a page starts the user's own ACP agent through its agent host
// (docs/spec/ai-acp.md, Agent host messages). The host only finds, starts and stops
// programs and moves JSON-RPC lines; the page speaks ACP.

/**
 * `hello.client.name` of the MCP server an agent host gives an agent
 * (`GLADOFFICE_LIVE_CLIENT`); the page welcomes it without asking while an AI panel
 * session runs its agent (docs/spec/ai-acp.md, The approval prompt).
 */
export const AGENT_PANEL_CLIENT = 'GladOffice AI panel'
/** Longest JSON-RPC line between a page and its agent. */
export const MAX_AGENT_LINE = 16 * 1024 * 1024
/** Programs one probe may look up. */
export const MAX_AGENT_PROBE = 16
/** Arguments one agent may be started with. */
export const MAX_AGENT_ARGS = 64
/** Agents one page, and one host, may run at once. */
export const MAX_AGENTS_PER_PAGE = 4
export const MAX_AGENTS_PER_HOST = 16
/** How an agent ended. */
export const AGENT_EXIT_REASONS = ['exited', 'not-found', 'failed', 'stopped', 'too-large'] as const
export type AgentExitReason = (typeof AGENT_EXIT_REASONS)[number]

/** ACP's stdio MCP server entry (`session/new` `mcpServers`). */
export interface AgentMcpServer {
  name: string
  /** Absolute. */
  command: string
  args: string[]
  env: { name: string; value: string }[]
}

interface AgentEnvelope {
  v: 1
  session?: string
  /** Stamped by the extension: the tab the agent belongs to. */
  pageId?: string
}
export interface AgentProbeMessage extends AgentEnvelope {
  type: 'agent_probe'
  id: string
  /** Program names or absolute paths. */
  commands: string[]
}
export interface AgentFoundMessage extends AgentEnvelope {
  type: 'agent_found'
  id: string
  found: { command: string; path: string | null }[]
  /** Whether the host can give an agent GladOffice's MCP server. */
  mcp: boolean
}
export interface AgentStartMessage extends AgentEnvelope {
  type: 'agent_start'
  agent: string
  command: string
  args: string[]
}
export interface AgentStartedMessage extends AgentEnvelope {
  type: 'agent_started'
  agent: string
  /** The folder the agent runs in, for `session/new`. */
  cwd: string
  mcp: AgentMcpServer | null
}
export interface AgentLineMessage extends AgentEnvelope {
  type: 'agent_line'
  agent: string
  /** One JSON-RPC message's JSON text, without its newline. */
  line: string
}
export interface AgentStopMessage extends AgentEnvelope {
  type: 'agent_stop'
  /** Without it, every agent of the page. */
  agent?: string
}
export interface AgentExitMessage extends AgentEnvelope {
  type: 'agent_exit'
  agent: string
  /** The exit code for `exited`; null otherwise or when a signal ended it. */
  code: number | null
  reason: AgentExitReason
}
export type AgentMessage =
  | AgentProbeMessage
  | AgentFoundMessage
  | AgentStartMessage
  | AgentStartedMessage
  | AgentLineMessage
  | AgentStopMessage
  | AgentExitMessage
export type AgentMessageType = AgentMessage['type']
export const AGENT_MESSAGE_TYPES: readonly AgentMessageType[] = [
  'agent_probe',
  'agent_found',
  'agent_start',
  'agent_started',
  'agent_line',
  'agent_stop',
  'agent_exit',
]
/** Sent by a page; the rest by a host. */
export const AGENT_PAGE_TYPES: readonly AgentMessageType[] = [
  'agent_probe',
  'agent_start',
  'agent_line',
  'agent_stop',
]
export const isAgentMessageType = (type: string): type is AgentMessageType =>
  (AGENT_MESSAGE_TYPES as readonly string[]).includes(type)

const MAX_ID = 128
const MAX_COMMAND = 1024
const MAX_ARG = 4096
const MAX_PATH = 4096

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const isText = (value: unknown, min: number, max: number): value is string =>
  typeof value === 'string' && value.length >= min && value.length <= max
const isId = (value: unknown): value is string => isText(value, 1, MAX_ID)
const isList = (value: unknown, max: number, each: (item: unknown) => boolean) =>
  Array.isArray(value) && value.length <= max && value.every(each)

function isMcp(value: unknown): boolean {
  if (value === null) return true
  return (
    isObject(value) &&
    isText(value.name, 1, MAX_ID) &&
    isText(value.command, 1, MAX_PATH) &&
    isList(value.args, MAX_AGENT_ARGS, (arg) => isText(arg, 0, MAX_ARG)) &&
    isList(
      value.env,
      MAX_AGENT_ARGS,
      (e) => isObject(e) && isText(e.name, 1, MAX_ID) && isText(e.value, 0, MAX_ARG),
    )
  )
}

/** The first problem with an agent host message, or undefined. */
export function agentMessageProblem(
  type: AgentMessageType,
  m: Record<string, unknown>,
): string | undefined {
  switch (type) {
    case 'agent_probe':
      if (!isId(m.id)) return 'agent_probe needs an id.'
      return Array.isArray(m.commands) &&
        m.commands.length >= 1 &&
        isList(m.commands, MAX_AGENT_PROBE, (c) => isText(c, 1, MAX_COMMAND))
        ? undefined
        : `agent_probe needs 1 to ${MAX_AGENT_PROBE} commands.`
    case 'agent_found':
      if (!isId(m.id)) return 'agent_found needs an id.'
      if (typeof m.mcp !== 'boolean') return 'agent_found needs mcp.'
      return isList(
        m.found,
        MAX_AGENT_PROBE,
        (f) =>
          isObject(f) &&
          isText(f.command, 1, MAX_COMMAND) &&
          (f.path === null || isText(f.path, 1, MAX_PATH)),
      )
        ? undefined
        : 'Each found entry needs command and path.'
    case 'agent_start':
      if (!isId(m.agent)) return 'agent_start needs an agent id.'
      if (!isText(m.command, 1, MAX_COMMAND)) return 'agent_start needs a command.'
      return isList(m.args, MAX_AGENT_ARGS, (arg) => isText(arg, 0, MAX_ARG))
        ? undefined
        : `agent_start args are at most ${MAX_AGENT_ARGS} strings.`
    case 'agent_started':
      if (!isId(m.agent)) return 'agent_started needs an agent id.'
      if (!isText(m.cwd, 1, MAX_PATH)) return 'agent_started needs a cwd.'
      return isMcp(m.mcp) ? undefined : 'agent_started mcp is an MCP stdio entry or null.'
    case 'agent_line':
      if (!isId(m.agent)) return 'agent_line needs an agent id.'
      return isText(m.line, 0, MAX_AGENT_LINE) ? undefined : 'agent_line needs a line.'
    case 'agent_stop':
      return m.agent === undefined || isId(m.agent) ? undefined : 'agent must be a short string.'
    case 'agent_exit':
      if (!isId(m.agent)) return 'agent_exit needs an agent id.'
      if (!(m.code === null || Number.isSafeInteger(m.code)))
        return 'agent_exit code is an integer or null.'
      return AGENT_EXIT_REASONS.includes(m.reason as AgentExitReason)
        ? undefined
        : 'agent_exit needs a reason.'
  }
}
