// SPDX-License-Identifier: Apache-2.0
// Agent host messages: a page starts the user's own ACP agent through its agent host
// (docs/spec/ai-acp.md, Agent host messages). The page names an agent of the list by its
// id; the extension (or the desktop app) fills its program from the user's settings. The
// host only finds, starts and stops programs and moves JSON-RPC lines, pinning the agent's
// MCP servers and folder in a page's lines (`pinAgentLine`); the page speaks ACP.
import { isLocalAgentId, type LocalAgentId } from './local-agents'

/**
 * `hello.client.name` of the MCP server an agent host gives an agent
 * (`GLADOFFICE_LIVE_CLIENT`); the page welcomes it without asking only with the token of a
 * live AI panel run (`GLADOFFICE_LIVE_TOKEN`; docs/spec/ai-acp.md, The approval prompt).
 */
export const AGENT_PANEL_CLIENT = 'GladOffice AI panel'
/** Longest JSON-RPC line between a page and its agent. */
export const MAX_AGENT_LINE = 16 * 1024 * 1024
/** Input a host holds for an agent that has not read it yet; past it the agent stops (`too-large`). */
export const MAX_AGENT_PENDING = 32 * 1024 * 1024
/** Agents one probe may look up. */
export const MAX_AGENT_PROBE = 16
/** Arguments one agent may be started with. */
export const MAX_AGENT_ARGS = 64
/** Agents one page, and one host, may run at once. */
export const MAX_AGENTS_PER_PAGE = 4
export const MAX_AGENTS_PER_HOST = 16
/** How an agent ended. */
/** `refused`: local agents are off, the agent is not ticked, or the message was not resolved. */
export const AGENT_EXIT_REASONS = [
  'exited',
  'not-found',
  'failed',
  'stopped',
  'too-large',
  'refused',
] as const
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
/** A ticked agent's program, as the extension resolved it from its settings. */
export interface AgentRun {
  entry: LocalAgentId
  /** A program name or an absolute path. */
  command: string
  args: string[]
}
export interface AgentProbeMessage extends AgentEnvelope {
  type: 'agent_probe'
  id: string
  /** Added by the extension: the ticked agents' programs (a page never sends it). */
  runs?: AgentRun[]
}
export interface AgentFoundMessage extends AgentEnvelope {
  type: 'agent_found'
  id: string
  /** Whether the user turned local agents on. */
  enabled: boolean
  /** The ticked agents, each with its program's absolute path or null. */
  found: { entry: LocalAgentId; path: string | null }[]
  /** Whether the host can give an agent GladOffice's MCP server. */
  mcp: boolean
}
export interface AgentStartMessage extends AgentEnvelope {
  type: 'agent_start'
  agent: string
  entry: LocalAgentId
  /** Added by the extension: the agent's program from its settings (a page never sends it). */
  run?: Omit<AgentRun, 'entry'>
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
/** Page → extension: open the extension's options page (never sent on to the host). */
export interface AgentOptionsMessage extends AgentEnvelope {
  type: 'agent_options'
}
export type AgentMessage =
  | AgentOptionsMessage
  | AgentProbeMessage
  | AgentFoundMessage
  | AgentStartMessage
  | AgentStartedMessage
  | AgentLineMessage
  | AgentStopMessage
  | AgentExitMessage
export type AgentMessageType = AgentMessage['type']
export const AGENT_MESSAGE_TYPES: readonly AgentMessageType[] = [
  'agent_options',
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
  'agent_options',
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

const isArgs = (value: unknown) => isList(value, MAX_AGENT_ARGS, (arg) => isText(arg, 0, MAX_ARG))
const isProgram = (value: unknown): value is Record<string, unknown> =>
  isObject(value) && isText(value.command, 1, MAX_COMMAND) && isArgs(value.args)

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
    case 'agent_options':
      return undefined
    case 'agent_probe':
      if (!isId(m.id)) return 'agent_probe needs an id.'
      return m.runs === undefined ||
        isList(m.runs, MAX_AGENT_PROBE, (r) => isProgram(r) && isLocalAgentId(r.entry))
        ? undefined
        : `agent_probe runs are at most ${MAX_AGENT_PROBE} agents of the list with their programs.`
    case 'agent_found':
      if (!isId(m.id)) return 'agent_found needs an id.'
      if (typeof m.enabled !== 'boolean') return 'agent_found needs enabled.'
      if (typeof m.mcp !== 'boolean') return 'agent_found needs mcp.'
      return isList(
        m.found,
        MAX_AGENT_PROBE,
        (f) =>
          isObject(f) &&
          isLocalAgentId(f.entry) &&
          (f.path === null || isText(f.path, 1, MAX_PATH)),
      )
        ? undefined
        : 'Each found entry needs an agent of the list and a path.'
    case 'agent_start':
      if (!isId(m.agent)) return 'agent_start needs an agent id.'
      if (!isLocalAgentId(m.entry)) return 'agent_start needs an agent of the list.'
      return m.run === undefined || isProgram(m.run)
        ? undefined
        : `agent_start run is a command with at most ${MAX_AGENT_ARGS} args.`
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

/** What a host pins in a page's agent lines: its own MCP entry for the agent, and its folder. */
export interface AgentLinePin {
  mcp: AgentMcpServer | null
  cwd: string
}

/**
 * A page → agent line as the agent may read it (docs/spec/ai-acp.md, Pinned lines): `params`'
 * `mcpServers` becomes `[pin.mcp]` (or `[]`), its `cwd` the host's folder, its `_meta` (some
 * agents start programs named there) and `additionalDirectories` go, and the object is
 * serialized again. Null for a line that is not a JSON object (the host drops it).
 */
export function pinAgentLine(line: string, pin: AgentLinePin): string | null {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return null
  }
  if (!isObject(value)) return null
  const params = value.params
  if (isObject(params)) {
    if (Object.hasOwn(params, 'mcpServers')) params.mcpServers = pin.mcp ? [pin.mcp] : []
    if (Object.hasOwn(params, 'cwd')) params.cwd = pin.cwd
    delete params._meta
    delete params.additionalDirectories
  }
  return JSON.stringify(value)
}
